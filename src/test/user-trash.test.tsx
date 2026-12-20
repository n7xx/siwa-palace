import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "@/lib/i18n";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import {
  apiListTrashUsers,
  apiMintPermanentDeleteGrant,
  apiMintRestoreGrant,
  apiPermanentDeleteUser,
  apiRestoreTrashUser,
  parseTrashUsers,
  trashDaysRemaining,
  TRASH_RETENTION_DAYS,
} from "@/lib/api/user-management";
import { TrashUsersSection } from "@/components/admin/UserTrashSection";
import { dashboardData as en } from "@/lib/tuple-copy/en-dashboard";

const component = readFileSync("src/components/admin/UserTrashSection.tsx", "utf8");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

const trashItem = {
  id: "u1",
  name: "Mona Adel",
  email: "mona@example.com",
  username: "mona",
  roles: ["staff"],
  deleted_at: "2026-12-08T10:00:00.000Z",
  purge_after: "2027-01-07T10:00:00.000Z",
  deleted_by_name: "Admin One",
  confirmation_identifier: "mona",
};

describe("trash parsing and days remaining", () => {
  it("parses trashed users and keeps the 30 day retention", () => {
    expect(TRASH_RETENTION_DAYS).toBe(30);
    const parsed = parseTrashUsers({ items: [trashItem], total: 1, retentionDays: 30 });
    expect(parsed[0]).toMatchObject({
      role: "staff",
      deletedByName: "Admin One",
      confirmationIdentifier: "mona",
    });
    expect(() => parseTrashUsers({ items: [{ id: "u4" }] })).toThrow();
    expect(() => parseTrashUsers({})).toThrow();
  });

  it("counts partial days as a day left and past purge as zero", () => {
    const now = Date.parse("2026-12-20T10:00:00.000Z");
    expect(trashDaysRemaining("2027-01-19T10:00:00.000Z", now)).toBe(30);
    expect(trashDaysRemaining("2026-12-21T09:00:00.000Z", now)).toBe(1);
    expect(trashDaysRemaining("2026-12-20T09:00:00.000Z", now)).toBe(0);
  });
});

describe("trash API adapter", () => {
  it("mints bound password grants and spends them immediately", async () => {
    const calls: Array<{ url: string; method: string; body: unknown; grant: string | null }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
        const url = String(input);
        calls.push({
          url,
          method: init.method ?? "GET",
          body: init.body ? JSON.parse(String(init.body)) : null,
          grant: new Headers(init.headers).get("x-reauth-grant"),
        });
        if (url.endsWith("/admin/users/trash")) return jsonResponse({ items: [trashItem] });
        if (url.endsWith("/reauth")) {
          const body = JSON.parse(String(init.body)) as { action: string; subjectId: string };
          return jsonResponse({
            grant: `grant-${body.action}`,
            action: body.action,
            subjectId: body.subjectId,
          });
        }
        return jsonResponse({ ok: true });
      }),
    );
    await expect(apiListTrashUsers()).resolves.toHaveLength(1);
    const restoreGrant = await apiMintRestoreGrant("own-password-123", "u1");
    await apiRestoreTrashUser("u1", restoreGrant);
    const permanentGrant = await apiMintPermanentDeleteGrant("own-password-123", "u1");
    await apiPermanentDeleteUser("u1", "mona", permanentGrant);
    expect(calls[1]?.body).toEqual({
      password: "own-password-123",
      purpose: "admin",
      action: "restore_user",
      subjectId: "u1",
    });
    expect(calls[2]).toMatchObject({ method: "POST", grant: "grant-restore_user" });
    expect(calls[2]?.url).toContain("/admin/users/u1/restore");
    expect(calls[3]?.body).toMatchObject({ action: "permanent_delete_user", subjectId: "u1" });
    expect(calls[4]).toMatchObject({
      method: "DELETE",
      body: { confirmation: "mona" },
      grant: "grant-permanent_delete_user",
    });
    expect(calls[4]?.url).toContain("/admin/users/u1/permanent");
  });

  it("allowlists only the trash routes, never the retired elevation routes", () => {
    expect(isAllowedApiRoute("GET", "/api/admin/users/trash")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/users/u1/restore")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/users/u1/permanent")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/sudo/status")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/admin/sudo/open")).toBe(false);
  });
});

function renderTrash() {
  const calls: Array<{ url: string; body: unknown; grant: string | null }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
      const url = String(input);
      calls.push({
        url,
        body: init.body ? JSON.parse(String(init.body)) : null,
        grant: new Headers(init.headers).get("x-reauth-grant"),
      });
      if (url.endsWith("/admin/users/trash")) return jsonResponse({ items: [trashItem] });
      if (url.endsWith("/reauth")) {
        const body = JSON.parse(String(init.body)) as { action: string; subjectId: string };
        return jsonResponse({ grant: `grant-${body.action}`, ...body });
      }
      return jsonResponse({ ok: true });
    }),
  );
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <TrashUsersSection />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return calls;
}

describe("trash section rendering", () => {
  it("restores only after the admin Siwa password, with no elevation lock", async () => {
    const calls = renderTrash();
    expect(await screen.findByText("Mona Adel")).toBeTruthy();
    expect(screen.queryByText(/sudo/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(en.trashRestore) }));
    const password = await screen.findByLabelText(en.passwordConfirm);
    const submit = screen.getAllByRole("button", { name: new RegExp(en.trashRestore) }).at(-1)!;
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(password, { target: { value: "own-password-123" } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(calls.some((call) => call.url.includes("/admin/users/u1/restore"))).toBe(true),
    );
    const reauth = calls.find((call) => call.url.endsWith("/reauth"));
    expect(reauth?.body).toMatchObject({ action: "restore_user", subjectId: "u1" });
    expect(calls.find((call) => call.url.includes("/restore"))?.grant).toBe("grant-restore_user");
    await waitFor(() => expect(screen.queryByLabelText(en.passwordConfirm)).toBeNull());
  });

  it("permanently deletes only with the typed identifier plus password", async () => {
    const calls = renderTrash();
    expect(await screen.findByText("Mona Adel")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: new RegExp(en.trashPermanentDelete) }));
    const confirm = await screen.findByLabelText(en.deleteUserTypeEmail);
    const password = screen.getByLabelText(en.passwordConfirm);
    const submit = screen
      .getAllByRole("button", { name: new RegExp(en.trashPermanentDelete) })
      .at(-1)!;
    fireEvent.change(password, { target: { value: "own-password-123" } });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(confirm, { target: { value: "mona" } });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(submit);
    await waitFor(() =>
      expect(calls.some((call) => call.url.includes("/admin/users/u1/permanent"))).toBe(true),
    );
    expect(calls.find((call) => call.url.endsWith("/reauth"))?.body).toMatchObject({
      action: "permanent_delete_user",
      subjectId: "u1",
    });
    expect(calls.find((call) => call.url.includes("/permanent"))).toMatchObject({
      body: { confirmation: "mona" },
      grant: "grant-permanent_delete_user",
    });
  });

  it("has no provider confirmation or held grant in the component", () => {
    for (const retired of ["sudo", "passkey", "google", "sessionStorage", "countdown"]) {
      expect(component.toLowerCase(), retired).not.toContain(retired);
    }
    expect(component).toContain('setRestorePassword("")');
    expect(component).toContain('setPermanentPassword("")');
  });
});
