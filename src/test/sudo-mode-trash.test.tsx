import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import {
  apiCloseSudoMode,
  apiGetSudoMode,
  apiListTrashUsers,
  apiOpenSudoModeWithPassword,
  apiPermanentDeleteUser,
  apiRestoreTrashUser,
  apiStartPermanentDeleteGoogleReauth,
  apiStartSudoModeGoogleReauth,
  formatSudoCountdown,
  parseSudoModeStatus,
  parseTrashUsers,
  sudoRemainingMs,
  trashDaysRemaining,
} from "@/lib/api/user-management";
import {
  SudoModeBanner,
  TrashUsersSection,
  UserManagementSudoProvider,
} from "@/components/admin/UserManagementSudoTrash";
import { dashboardData as arDashboard } from "@/lib/tuple-copy/ar";
import { dashboardData as enDashboard } from "@/lib/tuple-copy/en-dashboard";

const usersPage = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");
const component = readFileSync("src/components/admin/UserManagementSudoTrash.tsx", "utf8");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const ACTIVE = {
  active: true,
  expiresAt: "2026-12-20T10:05:00.000Z",
  scope: "user-management",
  methods: { google: true, password: true, passkey: false },
};

describe("sudo mode status and countdown", () => {
  it("parses the contract status and wrapped variants", () => {
    expect(parseSudoModeStatus(ACTIVE)).toEqual(ACTIVE);
    expect(parseSudoModeStatus({ sudo: ACTIVE })).toEqual(ACTIVE);
    expect(
      parseSudoModeStatus({
        active: false,
        expiresAt: null,
        scope: "user-management",
        methods: { google: false, password: true, passkey: true },
      }),
    ).toEqual({
      active: false,
      expiresAt: null,
      scope: "user-management",
      methods: { google: false, password: true, passkey: true },
    });
  });

  it("refuses an active window without a countable expiry or wrong scope", () => {
    expect(() => parseSudoModeStatus({ ...ACTIVE, expiresAt: null })).toThrow();
    expect(() => parseSudoModeStatus({ ...ACTIVE, scope: "billing" })).toThrow();
    expect(() => parseSudoModeStatus({ active: "yes" })).toThrow();
  });

  it("formats mm:ss and clamps expired windows to zero", () => {
    expect(formatSudoCountdown(0)).toBe("00:00");
    expect(formatSudoCountdown(59_000)).toBe("00:59");
    expect(formatSudoCountdown(307_000)).toBe("05:07");
    expect(formatSudoCountdown(75 * 60_000)).toBe("75:00");
    const now = Date.parse("2026-12-20T10:00:00.000Z");
    expect(sudoRemainingMs(ACTIVE, now)).toBe(300_000);
    expect(sudoRemainingMs(ACTIVE, now + 600_000)).toBe(0);
    expect(sudoRemainingMs({ active: false, expiresAt: null }, now)).toBe(0);
  });
});

describe("trash parsing and days remaining", () => {
  it("parses trashed users with optional fields", () => {
    expect(
      parseTrashUsers({
        users: [
          {
            id: "u1",
            name: "Mona",
            email: "mona@example.com",
            username: "mona",
            role: "staff",
            deletedAt: "2026-12-08T10:00:00.000Z",
            purgeAfter: "2027-01-07T10:00:00.000Z",
            deletedByName: "Admin One",
          },
          {
            id: "u2",
            name: "",
            email: "guest@example.com",
            username: null,
            role: null,
            deletedAt: "2026-12-19T10:00:00.000Z",
            purgeAfter: "2027-01-18T10:00:00.000Z",
          },
        ],
      }),
    ).toHaveLength(2);
    expect(() => parseTrashUsers({ users: [{ id: "u3" }] })).toThrow();
    expect(() => parseTrashUsers({})).toThrow();
  });

  it("counts partial days as a day left and past purge as zero", () => {
    const now = Date.parse("2026-12-20T10:00:00.000Z");
    expect(trashDaysRemaining("2027-01-19T10:00:00.000Z", now)).toBe(30);
    expect(trashDaysRemaining("2026-12-21T09:00:00.000Z", now)).toBe(1);
    expect(trashDaysRemaining("2026-12-20T09:00:00.000Z", now)).toBe(0);
  });
});

describe("sudo/trash API adapter", () => {
  it("calls the contract endpoints with the documented payloads", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(ACTIVE))
      .mockResolvedValueOnce(jsonResponse({ ...ACTIVE, active: false, expiresAt: null }))
      .mockResolvedValueOnce(jsonResponse(ACTIVE))
      .mockResolvedValueOnce(jsonResponse({ challenge: "challenge-sudo" }))
      .mockResolvedValueOnce(jsonResponse({ users: [] }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }))
      .mockResolvedValueOnce(jsonResponse({ challenge: "challenge-permanent" }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiGetSudoMode()).resolves.toEqual(ACTIVE);
    await apiCloseSudoMode();
    await expect(apiOpenSudoModeWithPassword("correct horse")).resolves.toEqual(ACTIVE);
    await expect(apiStartSudoModeGoogleReauth()).resolves.toBe("challenge-sudo");
    await expect(apiListTrashUsers()).resolves.toEqual([]);
    await apiRestoreTrashUser("user 1");
    await expect(apiStartPermanentDeleteGoogleReauth("user-9")).resolves.toBe(
      "challenge-permanent",
    );
    await apiPermanentDeleteUser("user-9", "mona@example.com", "grant-1");

    const calls = fetchMock.mock.calls.map(([url, init]) => ({
      url: String(url),
      method: (init as RequestInit)?.method ?? "GET",
      body: (init as RequestInit)?.body
        ? JSON.parse(String((init as RequestInit).body))
        : undefined,
      headers: new Headers((init as RequestInit)?.headers),
    }));
    expect(calls[0]).toMatchObject({ url: "/api/admin/users/sudo-mode", method: "GET" });
    expect(calls[1]).toMatchObject({ url: "/api/admin/users/sudo-mode/close", method: "POST" });
    expect(calls[2]?.url).toBe("/api/reauth");
    expect(calls[2]?.body).toEqual({
      password: "correct horse",
      purpose: "admin",
      action: "sudo_user_management",
      scope: "user-management",
    });
    expect(calls[3]?.url).toBe("/api/reauth/google/start");
    expect(calls[3]?.body).toEqual({
      purpose: "admin",
      action: "sudo_user_management",
      scope: "user-management",
    });
    expect(calls[4]).toMatchObject({ url: "/api/admin/users/trash", method: "GET" });
    expect(calls[5]).toMatchObject({
      url: "/api/admin/users/user%201/restore",
      method: "POST",
    });
    expect(calls[6]?.body).toEqual({
      purpose: "admin",
      action: "permanent_delete_user",
      subjectId: "user-9",
    });
    expect(calls[7]).toMatchObject({
      url: "/api/admin/users/user-9/permanent",
      method: "DELETE",
      body: { confirmation: "mona@example.com" },
    });
    expect(calls[7]?.headers.get("x-reauth-grant")).toBe("grant-1");
  });

  it("allowlists exactly the new routes through the proxy", () => {
    expect(isAllowedApiRoute("GET", "/api/admin/users/sudo-mode")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/users/sudo-mode/close")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/users/trash")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/users/user-1/restore")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/users/user-1/permanent")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/users/sudo-mode")).toBe(false);
    expect(isAllowedApiRoute("DELETE", "/api/admin/users/trash")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin/users/user-1/restore")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/admin/users/user-1/permanent")).toBe(false);
    expect(isAllowedApiRoute("DELETE", "/api/admin/users/user-1/permanent/extra")).toBe(false);
  });
});

describe("sudo banner and trash rendering", () => {
  it("shows the active countdown, close action and trash days remaining", async () => {
    const expiresAt = new Date(Date.now() + 307_000).toISOString();
    const purgeAfter = new Date(Date.now() + 12 * 86_400_000).toISOString();
    const deletedAt = new Date(Date.now() - 18 * 86_400_000).toISOString();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).endsWith("/sudo-mode")) {
          return jsonResponse({ ...ACTIVE, expiresAt });
        }
        if (String(url).endsWith("/trash")) {
          return jsonResponse({
            users: [
              {
                id: "u1",
                name: "Mona Staff",
                email: "mona@example.com",
                username: "mona",
                role: "staff",
                deletedAt,
                purgeAfter,
                deletedByName: "Admin One",
              },
            ],
          });
        }
        return jsonResponse({ ok: true });
      }),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <UserManagementSudoProvider enabled showReauthPassword googleKind="sudo">
            <SudoModeBanner />
          </UserManagementSudoProvider>
          <UserManagementSudoProvider enabled showReauthPassword googleKind="permanent">
            <TrashUsersSection />
          </UserManagementSudoProvider>
        </I18nProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(enDashboard.sudoActive)).toBeTruthy();
    expect(screen.getByRole("timer").textContent).toMatch(/^05:0[67]$/);
    expect(screen.getByRole("button", { name: new RegExp(enDashboard.sudoCloseNow) })).toBeTruthy();
    expect(await screen.findByText("Mona Staff")).toBeTruthy();
    expect(screen.getByText(enDashboard.trashDaysLeftMany.replace("{days}", "12"))).toBeTruthy();
    expect(screen.getByText(new RegExp("Admin One"))).toBeTruthy();

    fireEvent.click(
      screen.getByRole("button", { name: new RegExp(enDashboard.trashPermanentDelete) }),
    );
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText(enDashboard.trashPermanentWarning)).toBeTruthy();
    expect(screen.getByLabelText(enDashboard.deleteUserTypeEmail)).toBeTruthy();
    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: new RegExp(`^${enDashboard.trashPermanentDelete}$`),
        }),
      ).toHaveProperty("disabled", true);
    });
  });

  it("locks trash actions while sudo is closed and offers opening", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).endsWith("/sudo-mode")) {
          return jsonResponse({
            active: false,
            expiresAt: null,
            scope: "user-management",
            methods: { google: true, password: false, passkey: true },
          });
        }
        return jsonResponse({
          users: [
            {
              id: "u1",
              name: "Guest One",
              email: "guest@example.com",
              username: null,
              role: "guest",
              deletedAt: new Date().toISOString(),
              purgeAfter: new Date(Date.now() + 30 * 86_400_000).toISOString(),
            },
          ],
        });
      }),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <UserManagementSudoProvider enabled showReauthPassword={false} googleKind="sudo">
            <SudoModeBanner />
          </UserManagementSudoProvider>
          <UserManagementSudoProvider enabled showReauthPassword={false} googleKind="permanent">
            <TrashUsersSection />
          </UserManagementSudoProvider>
        </I18nProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(enDashboard.sudoClosedState)).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: new RegExp(enDashboard.sudoOpen) }),
    ).toBeTruthy();
    expect(screen.getByText(enDashboard.sudoPasskeyHint)).toBeTruthy();
    expect(await screen.findByText("Guest One")).toBeTruthy();
    expect(screen.getByText(enDashboard.trashLockedHint)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: new RegExp(enDashboard.trashRestore) }),
    ).toHaveProperty("disabled", true);
  });
});

describe("delete dialog copy", () => {
  it("says move to trash for 30 days in English and Arabic", () => {
    expect(enDashboard.deleteUserWarning).toContain("Trash");
    expect(enDashboard.deleteUserWarning).toContain("30 days");
    expect(enDashboard.deleteUserWarning).not.toContain("Permanently delete");
    expect(arDashboard.deleteUserWarning).toContain("المهملات");
    expect(arDashboard.deleteUserWarning).toContain("30 يوم");
    expect(arDashboard.sudoOpen).toContain("إدارة المستخدمين");
    expect(arDashboard.trashPermanentWarning).toContain("نهائيا");
  });

  it("wires the banner, trash section and separate delete confirmation into the page", () => {
    expect(usersPage).toContain("<SudoModeBanner />");
    expect(usersPage).toContain("<TrashUsersSection />");
    expect(usersPage).toContain('dc("moveUserToTrash")');
    expect(usersPage).toContain('dc("sudoDeleteSeparate")');
    expect(usersPage).toContain('dc("userMovedToTrash")');
    expect(component).toContain('role="timer"');
    expect(component).toContain('role="alertdialog"');
    expect(component).toContain("shadow-none");
    expect(component).not.toContain("shadow-[");
  });
});
