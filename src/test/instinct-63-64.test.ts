import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isExpiredReauthError, teamUsernameIssue } from "@/lib/team-user-create";

const users = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");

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
  });

  it("expires the Google grant visibly with a direct confirm-again action", () => {
    expect(users).toContain("GOOGLE_REAUTH_GRANT_MS");
    expect(users).toContain("setGoogleReauthExpired(true)");
    expect(users).toContain('dc("googleReauthExpired")');
    expect(users).toContain('onClick={() => void startGoogleReauth({ kind: "create" })}');
    expect(isExpiredReauthError(new Error("admin_reauth_required"))).toBe(true);
    expect(isExpiredReauthError(new Error("username_taken"))).toBe(false);
  });
});
