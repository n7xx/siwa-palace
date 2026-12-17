import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveAppleSignInEnabled } from "@/lib/api/config";

// Apple is skipped by owner decision: in independent-API mode its sign-in
// button and linking row stay hidden until VITE_APPLE_SIGNIN_ENABLED is
// exactly "true" (shipped together with backend Apple credentials).
describe("Apple sign-in visibility", () => {
  it("hides Apple in independent mode by default and on any non-true value", () => {
    expect(resolveAppleSignInEnabled(true)).toBe(false);
    expect(resolveAppleSignInEnabled(true, null)).toBe(false);
    expect(resolveAppleSignInEnabled(true, "")).toBe(false);
    expect(resolveAppleSignInEnabled(true, "1")).toBe(false);
    expect(resolveAppleSignInEnabled(true, "yes")).toBe(false);
    expect(resolveAppleSignInEnabled(true, "TRUE")).toBe(false);
  });

  it("shows Apple in independent mode only on exact true", () => {
    expect(resolveAppleSignInEnabled(true, "true")).toBe(true);
  });

  it("leaves legacy mode untouched", () => {
    expect(resolveAppleSignInEnabled(false)).toBe(true);
    expect(resolveAppleSignInEnabled(false, "")).toBe(true);
  });

  it("gates both UI surfaces on the flag", () => {
    const authForm = readFileSync("src/components/AuthForm.tsx", "utf8");
    expect(authForm).toContain("{appleSignInEnabled() && (");
    const security = readFileSync("src/components/AccountSecurity.tsx", "utf8");
    expect(security).toContain("if (appleSignInEnabled())");
    expect(security).not.toContain("const PROVIDERS");
  });
});
