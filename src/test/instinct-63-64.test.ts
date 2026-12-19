import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { isExpiredReauthError, teamUsernameIssue } from "@/lib/team-user-create";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

import { saveErrorInfo } from "@/lib/save-errors";

const users = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");
const backend = readFileSync("backend/src/routes/team-credentials.ts", "utf8");

beforeAll(async () => {
  await loadAllTupleCopy();
});

describe("Instinct 63-64 create team user feedback", () => {
  it("names the exact username problem instead of failing silently", () => {
    expect(teamUsernameIssue("desk user")).toBe("spaces");
    expect(teamUsernameIssue("ab")).toBe("length");
    expect(teamUsernameIssue("Desk.user")).toBe("start");
    expect(teamUsernameIssue("1desk")).toBe("start");
    expect(teamUsernameIssue("desk!")).toBe("characters");
    expect(teamUsernameIssue("admin")).toBe("reserved");
    expect(teamUsernameIssue("desk.user-1")).toBeNull();
  });

  it("shows the issue under the field and disables create until valid", () => {
    expect(users).toContain("usernameIssueMessage");
    expect(users).toContain("aria-describedby={");
    expect(users).toContain("!createIdentifierValid");
    expect(users).toContain('document.getElementById("create-team-identifier")?.focus()');
    // The reset-password form is not gated by create-user fields.
    const resetForm = users.slice(users.indexOf("{pendingReset && ("));
    expect(resetForm).not.toContain("!createIdentifierValid");
    expect(resetForm).not.toContain('startGoogleReauth({ kind: "create" })');
  });

  it("surfaces exact server username reasons in Arabic under the field", () => {
    const reserved = saveErrorInfo(
      new ApiError(400, "invalid_username", "invalid_username", [
        { path: "username", code: "reserved_username" },
      ]),
      "ar",
    );
    expect(reserved.fieldErrors["username"]).toContain("محجوز");
    expect(reserved.message).toContain("محجوز");
    const length = saveErrorInfo(
      new ApiError(400, "invalid_username", "invalid_username", [
        { path: "username", code: "too_small" },
      ]),
      "ar",
    );
    expect(length.fieldErrors["username"]).toContain("من 3 إلى 32");
    const spaces = saveErrorInfo(
      new ApiError(400, "invalid_username", "invalid_username", [
        { path: "username", code: "username_spaces" },
      ]),
      "ar",
    );
    expect(spaces.fieldErrors["username"]).toContain("المسافات");
    // The backend distinguishes the reasons instead of one generic code.
    expect(backend).toContain('fieldDetail("username", "reserved_username")');
    expect(backend).toContain('"username_spaces"');
    expect(backend).toContain("validationFieldDetails(parsed.error)");
  });

  it("expires the Google grant visibly with a direct confirm-again action", () => {
    expect(users).toContain("GOOGLE_REAUTH_GRANT_MS");
    expect(users).toContain("setGoogleReauthExpired(true)");
    expect(users).toContain('dc("googleReauthExpired")');
    expect(users).toContain('onClick={() => void startGoogleReauth({ kind: "create" })}');
    expect(isExpiredReauthError(new Error("admin_reauth_required"))).toBe(true);
    expect(isExpiredReauthError(new Error("username_taken"))).toBe(false);
    // A failed return from Google restores the typed draft and shows
    // the expired alert instead of dropping the form silently.
    expect(users).toContain('if (actionKind === "create")');
    expect(users).toContain("restoreCreateDraft();");
  });
});
