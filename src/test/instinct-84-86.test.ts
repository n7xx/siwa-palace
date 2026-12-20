import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  clearFieldErrors,
  teamPasswordAcceptable,
  teamPasswordIssue,
  teamPasswordStrength,
  teamProfileIdentifier,
} from "@/lib/team-user-form";
import { dashboardCopyFor } from "@/lib/dashboard-copy";

const usersPage = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");

describe("Instinct #84 revoke label for username accounts", () => {
  it("falls back to the username when there is no email", () => {
    expect(teamProfileIdentifier({ username: "auditstaff01", email: "" })).toBe("auditstaff01");
    expect(teamProfileIdentifier({ username: null, email: "a@example.com" })).toBe("a@example.com");
    expect(teamProfileIdentifier({ username: "  auditstaff01 ", email: "" })).toBe("auditstaff01");
  });

  it("uses the display name, not the username or possibly blank email, in the revoke label", () => {
    expect(usersPage).toContain(
      'aria-label={`${dc("revoke")} ${dc(profileRole)}: ${displayName}`}',
    );
    expect(usersPage).not.toContain(
      'aria-label={`${dc("revoke")} ${dc(profileRole)}: ${identifier}`}',
    );
    expect(usersPage).not.toContain(": ${profile.email}`}");
  });
});

describe("Instinct #85 temporary password rules and strength", () => {
  it("mirrors the backend refusals", () => {
    expect(teamPasswordIssue("short")).toBe("password_too_short");
    expect(teamPasswordIssue("password1234")).toBe("password_too_common");
    expect(teamPasswordIssue("auditstaff01", ["auditstaff01"])).toBe("password_matches_identifier");
    expect(teamPasswordIssue("x".repeat(129))).toBe("password_too_long");
  });

  it("blocks weak passwords and accepts fair and strong ones", () => {
    expect(teamPasswordStrength("aaaaaaaaaaaa")).toBe("weak");
    expect(teamPasswordAcceptable("aaaaaaaaaaaa")).toBe(false);
    expect(teamPasswordStrength("Abcdefgh1234")).toBe("fair");
    expect(teamPasswordAcceptable("Abcdefgh1234")).toBe(true);
    expect(teamPasswordStrength("Abcdefgh1234!xyz")).toBe("strong");
  });

  it("shows the rules and a meter under both temporary-password fields", () => {
    expect(usersPage.match(/<TemporaryPasswordField/g)).toHaveLength(2);
    expect(usersPage).toContain('dc("temporaryPasswordHint")');
    expect(usersPage).toContain('role="meter"');
    expect(usersPage).toContain("!teamPasswordAcceptable(createPassword");
    expect(usersPage).toContain("!teamPasswordAcceptable(resetPassword");
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"] as const) {
      expect(dashboardCopyFor(lang, "temporaryPasswordHint")).toContain("12");
      expect(dashboardCopyFor(lang, "passwordStrengthWeak")).not.toBe("");
    }
  });
});

describe("Instinct #86 duplicate email message appears once and clears", () => {
  it("clears only the named errors when a field is edited", () => {
    const errors = { createIdentifier: "used", create: "used", password: "weak" };
    expect(clearFieldErrors(errors, ["createIdentifier", "create"])).toEqual({
      password: "weak",
    });
    expect(clearFieldErrors(errors, ["inviteEmail"])).toBe(errors);
  });

  it("keeps create and invite email errors in separate keys", () => {
    expect(usersPage).toContain('errors["createIdentifier"]');
    expect(usersPage).toContain('errors["inviteEmail"]');
    expect(usersPage).not.toContain('errors["email"]');
    expect(usersPage).not.toContain('errors["username"]');
  });

  it("does not duplicate a field refusal into a toast or form alert", () => {
    // Only a reauth refusal lands on the create form alert, focused on
    // the Siwa password field; identifier refusals stay on their field.
    expect(usersPage).toContain("create: info.message");
    expect(usersPage).toContain('document.getElementById("create-reauth-password")?.focus()');
    expect(usersPage).toContain("saveErrorInfo(error, lang");
    // Editing either identifier clears its stale duplicate message.
    expect(usersPage).toContain('clearFieldErrors(prev, ["inviteEmail"])');
    expect(usersPage).toContain('"createIdentifier", "create", "email", "username"');
  });
});
