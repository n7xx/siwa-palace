import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  apiCompleteChangeEmailGoogleReauth,
  apiMintChangeEmailGrant,
  apiRequestEmailChange,
  apiStartChangeEmailGoogleReauth,
  compareUsersForSort,
  parseChangeEmailGrant,
  profileFormIsDirty,
  userMatchesSearch,
  type UsersSearchSortRecord,
} from "@/routes/_authenticated/admin.users";
import { dashboardCopyFor, type DashboardKey } from "@/lib/dashboard-copy";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

const source = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
const usersPage = source("src/routes/_authenticated/admin.users.tsx");

beforeAll(async () => {
  await loadAllTupleCopy();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const team: UsersSearchSortRecord[] = [
  {
    fullName: "Mona Adel",
    email: "mona@example.com",
    username: "mona.desk",
    phone: "+20 100 123 4567",
    jobTitle: "Receptionist",
    department: "Front desk",
    accountStatus: "active",
    roles: ["staff"],
    createdAt: "2026-01-03T00:00:00.000Z",
  },
  {
    fullName: "Karim Samy",
    email: "karim@example.com",
    username: null,
    phone: "+20 122 987 6543",
    jobTitle: "Manager",
    department: "Operations",
    accountStatus: "disabled",
    roles: ["admin"],
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  {
    fullName: "سارة خالد",
    email: "sara@example.com",
    username: "sara.k",
    phone: "",
    jobTitle: "Housekeeping lead",
    department: "Housekeeping",
    accountStatus: "unverified",
    roles: ["viewer"],
    createdAt: "",
  },
];

const sortedNames = (
  rows: UsersSearchSortRecord[],
  field: Parameters<typeof compareUsersForSort>[2],
  direction: Parameters<typeof compareUsersForSort>[3],
) =>
  [...rows]
    .sort((a, b) => compareUsersForSort(a, b, field, direction, "en"))
    .map((row) => row.fullName);

describe("Instinct 69 users search", () => {
  it("matches name, email, username, phone, job and department", () => {
    const mona = team[0]!;
    for (const query of [
      "mona",
      "MONA@EXAMPLE",
      "mona.desk",
      "100123",
      "+20 100 123",
      "receptionist",
      "front desk",
      "mona front",
    ]) {
      expect(userMatchesSearch(mona, query), query).toBe(true);
    }
    expect(userMatchesSearch(mona, "karim")).toBe(false);
    expect(userMatchesSearch(mona, "mona operations")).toBe(false);
    expect(userMatchesSearch(mona, "")).toBe(true);
    expect(userMatchesSearch(mona, "   ")).toBe(true);
  });

  it("matches Arabic names without vowel marks and pending invite emails", () => {
    expect(userMatchesSearch(team[2]!, "سارة")).toBe(true);
    expect(userMatchesSearch(team[2]!, "سَارَة")).toBe(true);
    const invite = { email: "new.hire@example.com", role: "staff", created_at: "2026-01-02" };
    expect(userMatchesSearch(invite, "new.hire")).toBe(true);
    expect(userMatchesSearch(invite, "receptionist")).toBe(false);
  });
});

describe("Instinct 69 users sort", () => {
  it("sorts by name and email in both directions", () => {
    expect(sortedNames(team, "name", "asc")).toEqual(["Karim Samy", "Mona Adel", "سارة خالد"]);
    expect(sortedNames(team, "name", "desc")).toEqual(["سارة خالد", "Mona Adel", "Karim Samy"]);
    expect(sortedNames(team, "email", "asc")).toEqual(["Karim Samy", "Mona Adel", "سارة خالد"]);
    expect(sortedNames(team, "email", "desc")).toEqual(["سارة خالد", "Mona Adel", "Karim Samy"]);
  });

  it("sorts by status and role rank, with missing values last", () => {
    expect(sortedNames(team, "status", "asc")).toEqual(["Mona Adel", "سارة خالد", "Karim Samy"]);
    expect(sortedNames(team, "status", "desc")).toEqual(["Karim Samy", "سارة خالد", "Mona Adel"]);
    expect(sortedNames(team, "role", "asc")).toEqual(["Karim Samy", "Mona Adel", "سارة خالد"]);
    const guest: UsersSearchSortRecord = { fullName: "Guest One", email: "g@example.com" };
    expect(sortedNames([...team, guest], "role", "asc").at(-1)).toBe("Guest One");
    expect(sortedNames([...team, guest], "role", "desc").at(-1)).toBe("Guest One");
    expect(sortedNames([...team, guest], "status", "desc").at(-1)).toBe("Guest One");
  });

  it("sorts by created date and keeps undated records last", () => {
    expect(sortedNames(team, "created", "asc")).toEqual(["Karim Samy", "Mona Adel", "سارة خالد"]);
    expect(sortedNames(team, "created", "desc")).toEqual(["Mona Adel", "Karim Samy", "سارة خالد"]);
    const invite = { email: "i@example.com", role: "viewer", created_at: "2026-01-02T00:00:00Z" };
    const rows = [...team, invite].sort((a, b) =>
      compareUsersForSort(a, b, "created", "asc", "en"),
    );
    expect(rows.map((row) => row.email)).toEqual([
      "karim@example.com",
      "i@example.com",
      "mona@example.com",
      "sara@example.com",
    ]);
  });

  it("wires search and sort controls with accessible labels beside the status filter", () => {
    for (const id of [
      "users-search",
      "users-sort",
      "users-sort-direction",
      "account-status-filter",
    ]) {
      expect(usersPage).toContain(`id="${id}"`);
    }
    for (const key of [
      "usersSearch",
      "usersSearchPlaceholder",
      "usersSort",
      "usersSortName",
      "usersSortEmail",
      "usersSortStatus",
      "usersSortRole",
      "usersSortCreated",
      "usersSortDirection",
      "usersSortAscending",
      "usersSortDescending",
    ]) {
      expect(usersPage).toContain(`dc("${key}")`);
    }
    // One pipeline for team, guests and pending invites.
    expect(usersPage).toContain("userMatchesSearch(profile, searchQuery)");
    expect(usersPage).toContain("userMatchesSearch({ ...p, fullName: p.full_name }, searchQuery)");
    expect(usersPage).toContain("pendingAll.filter((i) => userMatchesSearch(i, searchQuery))");
  });
});

describe("Instinct 90 edit-profile Save stays disabled until an actual change", () => {
  const initial = {
    fullName: "Mona Adel",
    phone: "+20 100",
    country: "Egypt",
    avatarUrl: "storage://old",
    jobTitle: "Receptionist",
    department: "Front desk",
    bio: "Hello",
  };

  it("is clean when unchanged, whitespace-only, or reverted", () => {
    expect(profileFormIsDirty(initial, { ...initial })).toBe(false);
    expect(profileFormIsDirty(initial, { ...initial, fullName: "  Mona Adel  " })).toBe(false);
    expect(profileFormIsDirty(initial, { ...initial, bio: "Hello " })).toBe(false);
  });

  it("is dirty on a field or avatar change", () => {
    expect(profileFormIsDirty(initial, { ...initial, phone: "+20 101" })).toBe(true);
    expect(profileFormIsDirty(initial, { ...initial, avatarUrl: "storage://new" })).toBe(true);
    expect(profileFormIsDirty(initial, { ...initial, avatarUrl: "" })).toBe(true);
  });

  it("snapshots on open, disables Save while clean, and resets after save", () => {
    expect(usersPage).toContain("setInitialProfileForm(snapshot)");
    expect(usersPage).toContain("disabled={busy || !profileDirty}");
    expect(usersPage).toContain("if (!editingProfile || busyRef.current || !profileDirty) return;");
    expect(usersPage).toContain("setInitialProfileForm(profileForm)");
  });
});

describe("Instinct 68 email change in edit profile", () => {
  it("posts the backend contract with the reauth grant header", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({
        ok: true,
        status: "pending_verification",
        email: "new@example.com",
        expiresAt: "2026-12-20T00:00:00.000Z",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiRequestEmailChange("u 1", "new@example.com", "grant-1")).resolves.toEqual({
      pendingEmail: "new@example.com",
      expiresAt: "2026-12-20T00:00:00.000Z",
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/admin/users/u%201/email-change");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ email: "new@example.com" });
    expect(new Headers(init.headers).get("x-reauth-grant")).toBe("grant-1");
  });

  it("rejects a malformed email-change response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ ok: true, pendingEmail: "new@example.com" })),
    );
    await expect(apiRequestEmailChange("u1", "new@example.com", "grant-1")).rejects.toThrow(
      "invalid_response",
    );
  });

  it("mints password and Google grants bound to change_email and the subject", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/reauth/google/start")) return Response.json({ challenge: "ch-1" });
      return Response.json({ grant: "grant-2", action: "change_email", subjectId: "u1" });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiMintChangeEmailGrant("secret-password", "u1")).resolves.toBe("grant-2");
    await expect(apiStartChangeEmailGoogleReauth("u1")).resolves.toBe("ch-1");
    await expect(apiCompleteChangeEmailGoogleReauth("ch-1", "u1")).resolves.toBe("grant-2");
    const bodies = (fetchMock.mock.calls as unknown as Array<[string, RequestInit]>).map(
      ([url, init]) => [url, JSON.parse(String(init.body))],
    );
    expect(bodies).toEqual([
      [
        "/api/reauth",
        { password: "secret-password", purpose: "admin", action: "change_email", subjectId: "u1" },
      ],
      ["/api/reauth/google/start", { purpose: "admin", action: "change_email", subjectId: "u1" }],
      ["/api/reauth/google/complete", { challenge: "ch-1" }],
    ]);
  });

  it("refuses a grant bound to another action or subject", () => {
    expect(() =>
      parseChangeEmailGrant({ grant: "g", action: "delete_user", subjectId: "u1" }, "u1"),
    ).toThrow("invalid_response");
    expect(() =>
      parseChangeEmailGrant({ grant: "g", action: "change_email", subjectId: "u2" }, "u1"),
    ).toThrow("invalid_response");
    expect(parseChangeEmailGrant({ grant: "g" }, "u1")).toBe("g");
  });

  it("shows the new-email field with verification and reauth explanation", () => {
    expect(usersPage).toContain('id="profile-new-email"');
    expect(usersPage).toContain('dc("newEmailHint")');
    expect(usersPage).toContain('dc("requestEmailChange")');
    expect(usersPage).toContain('boundGoogleGrant("change_email", editingProfile.id)');
    expect(usersPage).toContain('kind: "email_change"');
  });
});

describe("users search, sort and email-change copy", () => {
  const keys: DashboardKey[] = [
    "usersSearch",
    "usersSearchPlaceholder",
    "usersSearchClear",
    "usersSort",
    "usersSortName",
    "usersSortEmail",
    "usersSortStatus",
    "usersSortRole",
    "usersSortCreated",
    "usersSortDirection",
    "usersSortAscending",
    "usersSortDescending",
    "usersResultsLabel",
    "usersSearchNoResults",
    "profileNoChanges",
    "emailChangeTitle",
    "currentEmail",
    "newEmail",
    "newEmailHint",
    "requestEmailChange",
    "emailChangeSent",
    "emailChangePending",
    "emailChangeExpires",
    "emailChangeSame",
    "emailChangeInvalid",
    "googleReauthExpiredGeneric",
  ];

  it("has Arabic and English labels, with English fallback for other tuple locales", () => {
    for (const key of keys) {
      const en = dashboardCopyFor("en", key);
      const ar = dashboardCopyFor("ar", key);
      expect(en, key).not.toBe("");
      expect(ar, key).not.toBe("");
      expect(ar, key).not.toBe(en);
      for (const lang of ["fr", "de", "it", "es", "ru"] as const) {
        expect(dashboardCopyFor(lang, key), `${lang}:${key}`).toBe(en);
      }
    }
    expect(dashboardCopyFor("en", "newEmailHint")).toContain("verification link");
    expect(dashboardCopyFor("en", "newEmailHint")).toContain("Confirm your identity");
    expect(dashboardCopyFor("ar", "newEmailHint")).toContain("لينك تأكيد");
  });
});
