import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import {
  apiCloseSudoMode,
  apiCompleteSudoModeGoogleReauth,
  apiGetSudoMode,
  apiListTrashUsers,
  apiOpenSudoModeWithPassword,
  apiPermanentDeleteUser,
  apiRestoreTrashUser,
  apiStartPermanentDeleteGoogleReauth,
  apiStartRestoreGoogleReauth,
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
  it("parses the contract status", () => {
    expect(parseSudoModeStatus(ACTIVE)).toEqual(ACTIVE);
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
  it("parses trashed users from the backend items shape", () => {
    const parsed = parseTrashUsers({
      items: [
        {
          id: "u1",
          name: "Mona",
          email: "",
          username: "mona",
          roles: ["staff"],
          deleted_at: "2026-12-08T10:00:00.000Z",
          purge_after: "2027-01-07T10:00:00.000Z",
          deleted_by_name: "Admin One",
          confirmation_identifier: "mona",
        },
        {
          id: "u2",
          name: "",
          email: "guest@example.com",
          username: null,
          roles: [],
          deleted_at: "2026-12-19T10:00:00.000Z",
          purge_after: "2027-01-18T10:00:00.000Z",
          deleted_by_name: null,
          confirmation_identifier: "guest@example.com",
        },
        {
          id: "u3",
          name: "Admin Two",
          email: "admin2@example.com",
          username: null,
          roles: ["admin", "staff"],
          deleted_at: "2026-12-19T10:00:00.000Z",
          purge_after: "2027-01-18T10:00:00.000Z",
          confirmation_identifier: "admin2@example.com",
        },
      ],
      total: 3,
      retentionDays: 30,
    });
    expect(parsed).toHaveLength(3);
    expect(parsed[0]).toMatchObject({
      role: "staff",
      roles: ["staff"],
      deletedByName: "Admin One",
      confirmationIdentifier: "mona",
    });
    expect(parsed[1]?.role).toBeNull();
    expect(parsed[2]?.role).toBe("admin");
    expect(() => parseTrashUsers({ items: [{ id: "u4" }] })).toThrow();
    expect(() => parseTrashUsers({ users: [] })).toThrow();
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
    const closed = { ...ACTIVE, active: false, expiresAt: null };
    const grantBody = (action: string, subjectId: string | null = null) => ({
      grant: `grant-${action}`,
      purpose: "admin",
      action,
      subjectId,
    });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(ACTIVE)) // GET status
      .mockResolvedValueOnce(jsonResponse(closed)) // POST close
      .mockResolvedValueOnce(jsonResponse(grantBody("open_sudo"))) // password reauth
      .mockResolvedValueOnce(jsonResponse(ACTIVE)) // POST open (password grant)
      .mockResolvedValueOnce(jsonResponse({ challenge: "challenge-sudo" })) // google start
      .mockResolvedValueOnce(jsonResponse(grantBody("open_sudo"))) // google complete
      .mockResolvedValueOnce(jsonResponse(ACTIVE)) // POST open (google grant)
      .mockResolvedValueOnce(jsonResponse({ items: [] })) // trash list
      .mockResolvedValueOnce(jsonResponse({ ok: true })) // restore via sudo
      .mockResolvedValueOnce(jsonResponse({ ok: true })) // restore with grant
      .mockResolvedValueOnce(jsonResponse({ challenge: "challenge-restore" }))
      .mockResolvedValueOnce(jsonResponse({ challenge: "challenge-permanent" }))
      .mockResolvedValueOnce(jsonResponse({ ok: true })); // permanent delete
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiGetSudoMode()).resolves.toEqual(ACTIVE);
    await apiCloseSudoMode();
    await expect(apiOpenSudoModeWithPassword("correct horse")).resolves.toEqual(ACTIVE);
    await expect(apiStartSudoModeGoogleReauth()).resolves.toBe("challenge-sudo");
    await expect(apiCompleteSudoModeGoogleReauth("challenge-sudo")).resolves.toEqual(ACTIVE);
    await expect(apiListTrashUsers()).resolves.toEqual([]);
    await apiRestoreTrashUser("user 1");
    await apiRestoreTrashUser("user-2", "grant-restore_user");
    await expect(apiStartRestoreGoogleReauth("user-2")).resolves.toBe("challenge-restore");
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
    expect(calls[0]).toMatchObject({ url: "/api/admin/sudo/status", method: "GET" });
    expect(calls[1]).toMatchObject({
      url: "/api/admin/sudo/close",
      method: "POST",
      body: { scope: "user-management" },
    });
    expect(calls[2]?.url).toBe("/api/reauth");
    expect(calls[2]?.body).toEqual({
      password: "correct horse",
      purpose: "admin",
      action: "open_sudo",
    });
    expect(calls[3]).toMatchObject({
      url: "/api/admin/sudo/open",
      method: "POST",
      body: { scope: "user-management" },
    });
    expect(calls[3]?.headers.get("x-reauth-grant")).toBe("grant-open_sudo");
    expect(calls[4]?.url).toBe("/api/reauth/google/start");
    expect(calls[4]?.body).toEqual({ purpose: "admin", action: "open_sudo" });
    expect(calls[5]?.url).toBe("/api/reauth/google/complete");
    expect(calls[6]).toMatchObject({ url: "/api/admin/sudo/open", method: "POST" });
    expect(calls[6]?.headers.get("x-reauth-grant")).toBe("grant-open_sudo");
    expect(calls[7]).toMatchObject({ url: "/api/admin/users/trash", method: "GET" });
    expect(calls[8]).toMatchObject({
      url: "/api/admin/users/user%201/restore",
      method: "POST",
    });
    expect(calls[8]?.headers.get("x-reauth-grant")).toBeNull();
    expect(calls[9]?.headers.get("x-reauth-grant")).toBe("grant-restore_user");
    expect(calls[10]?.body).toEqual({
      purpose: "admin",
      action: "restore_user",
      subjectId: "user-2",
    });
    expect(calls[11]?.body).toEqual({
      purpose: "admin",
      action: "permanent_delete_user",
      subjectId: "user-9",
    });
    expect(calls[12]).toMatchObject({
      url: "/api/admin/users/user-9/permanent",
      method: "DELETE",
      body: { confirmation: "mona@example.com" },
    });
    expect(calls[12]?.headers.get("x-reauth-grant")).toBe("grant-1");
  });

  it("allowlists exactly the new routes through the proxy", () => {
    expect(isAllowedApiRoute("GET", "/api/admin/sudo/status")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/admin/sudo/open")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/admin/sudo/close")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin/users/sudo-mode")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/admin/users/sudo-mode/close")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin/sudo/open")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/admin/users/trash")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/users/user-1/restore")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/users/user-1/permanent")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/sudo/status")).toBe(false);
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
        if (String(url).endsWith("/sudo/status")) {
          return jsonResponse({ ...ACTIVE, expiresAt });
        }
        if (String(url).endsWith("/trash")) {
          return jsonResponse({
            items: [
              {
                id: "u1",
                name: "Mona Staff",
                email: "",
                username: "mona",
                roles: ["staff"],
                deleted_at: deletedAt,
                purge_after: purgeAfter,
                deleted_by_name: "Admin One",
                confirmation_identifier: "mona",
              },
            ],
            total: 1,
            retentionDays: 30,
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
          <UserManagementSudoProvider enabled showReauthPassword googleKind="trash">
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

  it("offers passkey opening while closed and fresh-confirmation trash actions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).endsWith("/sudo/status")) {
          return jsonResponse({
            active: false,
            expiresAt: null,
            scope: "user-management",
            methods: { google: true, password: false, passkey: true },
          });
        }
        return jsonResponse({
          items: [
            {
              id: "u1",
              name: "Guest One",
              email: "guest@example.com",
              username: null,
              roles: [],
              deleted_at: new Date().toISOString(),
              purge_after: new Date(Date.now() + 30 * 86_400_000).toISOString(),
              deleted_by_name: null,
              confirmation_identifier: "guest@example.com",
            },
          ],
          total: 1,
          retentionDays: 30,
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
          <UserManagementSudoProvider enabled showReauthPassword={false} googleKind="trash">
            <TrashUsersSection />
          </UserManagementSudoProvider>
        </I18nProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(enDashboard.sudoClosedState)).toBeTruthy();
    expect(await screen.findByText(enDashboard.sudoChooseMethod)).toBeTruthy();
    expect(
      await screen.findByRole("button", { name: new RegExp(enDashboard.sudoOpenGoogle) }),
    ).toBeTruthy();
    expect(screen.getByText(enDashboard.sudoGoogleNoPasswordHint)).toBeTruthy();
    expect(screen.queryByLabelText(enDashboard.passwordConfirm)).toBeNull();
    expect(
      screen.queryByRole("button", { name: new RegExp(enDashboard.sudoOpenPassword) }),
    ).toBeNull();
    // The passkey button actually opens sudo; it is not a hint only.
    expect(
      screen.getByRole("button", { name: new RegExp(enDashboard.sudoOpenPasskey) }),
    ).toBeTruthy();
    expect(await screen.findByText("Guest One")).toBeTruthy();
    expect(screen.getByText(enDashboard.trashLockedHint)).toBeTruthy();
    // Outside sudo the restore action opens the fresh-confirmation
    // dialog instead of being locked out.
    const restoreButton = screen.getByRole("button", {
      name: new RegExp(enDashboard.trashRestore),
    });
    expect(restoreButton).toHaveProperty("disabled", false);
    fireEvent.click(restoreButton);
    expect(await screen.findByRole("alertdialog")).toBeTruthy();
  });

  it("keeps local password optional and collapsed when Google is available", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          active: false,
          expiresAt: null,
          scope: "user-management",
          methods: { google: true, password: true, passkey: true },
        }),
      ),
    );
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <UserManagementSudoProvider enabled showReauthPassword={false} googleKind="sudo">
            <SudoModeBanner />
          </UserManagementSudoProvider>
        </I18nProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole("button", { name: new RegExp(enDashboard.sudoOpenGoogle) }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: new RegExp(enDashboard.sudoOpenPasskey) }),
    ).toBeTruthy();
    expect(screen.getByText(enDashboard.sudoPasswordOptionalHint)).toBeTruthy();
    const details = container.querySelector("details");
    expect(details).toBeTruthy();
    expect(details?.hasAttribute("open")).toBe(false);
    expect(details?.textContent).toContain(enDashboard.sudoOpenPassword);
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
    expect(usersPage).toContain('"delete_admin_user"');
    expect(usersPage).toContain("deleteCoveredBySudo");
    expect(component).toContain("apiOpenSudoModeWithPasskey");
    expect(component).toContain('action: "restore_user"');
    expect(component).toContain('action: "permanent_delete_user"');
    expect(component).toContain('role="timer"');
    expect(component).toContain('role="alertdialog"');
    expect(component).toContain("shadow-none");
    expect(component).not.toContain("shadow-[");
  });
});
