import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  API_ACCOUNT_STATUSES,
  apiDisableUser,
  apiEnableUser,
  apiListUsers,
} from "@/lib/api/contracts";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";

const read = (path: string) => readFileSync(path, "utf8");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("disable account and account status (#61/#62)", () => {
  it("has exactly four clear account statuses", () => {
    expect([...API_ACCOUNT_STATUSES]).toEqual([
      "active",
      "disabled",
      "must_change_password",
      "unverified",
    ]);
  });

  it("disables and re-enables only with the reauth grant header", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) =>
      String(input).includes("/disable")
        ? Response.json({
            ok: true,
            id: "u61",
            accountStatus: "disabled",
            changed: true,
            revokedSessions: 2,
          })
        : Response.json({
            ok: true,
            id: "u61",
            accountStatus: "active",
            changed: true,
            revokedSessions: 0,
          }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiDisableUser("u61", "grant-disable")).resolves.toMatchObject({
      accountStatus: "disabled",
      revokedSessions: 2,
    });
    await expect(apiEnableUser("u61", "grant-enable")).resolves.toMatchObject({
      accountStatus: "active",
    });
    const calls = fetchMock.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0]?.[0]).toBe("/api/admin/users/u61/disable");
    expect(new Headers(calls[0]?.[1].headers).get("x-reauth-grant")).toBe("grant-disable");
    expect(calls[1]?.[0]).toBe("/api/admin/users/u61/enable");
    expect(new Headers(calls[1]?.[1].headers).get("x-reauth-grant")).toBe("grant-enable");
  });

  it("lists users filtered by status and parses the status column", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        items: [
          {
            id: "u62",
            name: "Disabled Guest",
            email: "guest@example.test",
            email_verified: true,
            account_status: "disabled",
            disabled_at: "2026-12-19T00:00:00.000Z",
            roles: [],
            providers: ["credential"],
          },
        ],
        limit: 100,
        offset: 0,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const users = await apiListUsers("disabled");
    expect(users[0]?.accountStatus).toBe("disabled");
    expect(users[0]?.disabledAt).toBe("2026-12-19T00:00:00.000Z");
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain("/api/admin/users?status=disabled&limit=");
  });

  it("proxies exactly the disable and enable routes", () => {
    expect(isAllowedApiRoute("POST", "/api/admin/users/u61/disable")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/admin/users/u61/enable")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/admin/users/u61/disable")).toBe(false);
    expect(isAllowedApiRoute("DELETE", "/api/admin/users/u61/enable")).toBe(false);
  });

  it("users page shows a status column, a four-value filter and disable actions", () => {
    const page = read("src/routes/_authenticated/admin.users.tsx");
    expect(page).toContain('id="account-status-filter"');
    for (const value of ["active", "disabled", "must_change_password", "unverified"]) {
      expect(page).toContain(`<option value="${value}">`);
    }
    expect(page).toContain('dc("accountStatus")');
    expect(page).toContain("statusBadge(p.accountStatus)");
    expect(page).toContain("statusBadge(profile.accountStatus)");
    expect(page).toContain("apiDisableUser(");
    expect(page).toContain("apiEnableUser(");
    expect(page).toContain('"disableAccount"');
    expect(page).toContain('"enableAccount"');
    // Disable/enable confirm with the admin Siwa password grant,
    // bound to the exact action and target, with no provider trip.
    expect(page).toContain('pendingStatusChange.disabled ? "disable_user" : "enable_user"');
    expect(page).not.toContain("startGoogleReauth");
  });

  it("Arabic copy names the action تعطيل الحساب and the four statuses", () => {
    const ar = read("src/lib/tuple-copy/ar.ts");
    expect(ar).toContain('disableAccount: "تعطيل الحساب"');
    expect(ar).toContain('accountStatusActive: "نشط"');
    expect(ar).toContain('accountStatusDisabled: "معطل"');
    expect(ar).toContain('accountStatusMustChangePassword: "تغيير كلمة المرور معلق"');
    expect(ar).toContain('accountStatusUnverified: "الإيميل غير مؤكد"');
  });

  it("sign-in surfaces the disabled state instead of a generic failure", () => {
    const form = read("src/components/AuthForm.tsx");
    expect(form).toContain("ACCOUNT_DISABLED");
    expect(form).toContain('ac("accountDisabled")');
    const callback = read("src/routes/auth.callback.tsx");
    expect(callback).toContain('"accountDisabled"');
  });
});
