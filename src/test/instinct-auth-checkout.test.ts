import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { guestData as arGuest } from "@/lib/tuple-copy/ar";
import { guestData as deGuest } from "@/lib/tuple-copy/de";
import { guestData as enGuest } from "@/lib/tuple-copy/en-guest";
import { guestData as esGuest } from "@/lib/tuple-copy/es";
import { guestData as frGuest } from "@/lib/tuple-copy/fr";
import { guestData as itGuest } from "@/lib/tuple-copy/it";
import { guestData as ruGuest } from "@/lib/tuple-copy/ru";

const read = (path: string) => readFileSync(path, "utf8");
const guestLocales = [enGuest, arGuest, deGuest, esGuest, frGuest, itGuest, ruGuest];

describe("Instinct batch 2 auth and checkout", () => {
  it("has no continue-as-guest contradiction: an account is mandatory", () => {
    const form = read("src/components/AuthForm.tsx");
    expect(form).not.toContain('ac("guest")');
    for (const data of guestLocales) {
      expect(data).not.toHaveProperty("guest");
      expect(data.backendPending.toLowerCase()).not.toContain("as a guest");
      expect(data.backendPending).not.toContain("كضيف");
      expect(data.backendPending).not.toContain("als Gast");
      expect(data.backendPending).not.toContain("como invitado");
      expect(data.backendPending).not.toContain("en tant qu’invité");
      expect(data.backendPending).not.toContain("come ospite");
      expect(data.backendPending).not.toContain("как гость");
    }
  });

  it("gates checkout before filling and preserves next through Google", () => {
    const checkout = read("src/routes/book.checkout.tsx");
    expect(checkout).toContain("const accountReady = !!user && user.emailVerified");
    expect(checkout).toContain('id="checkout-account-gate"');
    // The form is only in the accountReady branch.
    expect(checkout.indexOf("!accountReady ? (")).toBeLessThan(checkout.indexOf("<form"));
    expect(checkout).toContain("const checkoutNext = `/book/checkout?");
    expect(checkout).toContain("next: checkoutNext");
    // A signed-in but unverified visitor can resend confirmation from the
    // gate itself, and that link returns to the same explicit checkout.
    expect(checkout).toContain("apiSendVerificationEmail(");
    expect(checkout).toContain("next=${encodeURIComponent(checkoutNext)}");
    const form = read("src/components/AuthForm.tsx");
    // Google callback and session fallback both carry the same next.
    expect(form).toContain("if (next) sessionStorage.setItem(AUTH_RETURN_KEY, next)");
    expect(form).toContain("/auth/callback?next=${encodeURIComponent(next)}");
    expect(form).toContain('social("google")');
  });

  it("keeps the auth page clean of the staging dashboard form", () => {
    const form = read("src/components/AuthForm.tsx");
    expect(form).not.toContain("Staging Dashboard");
    expect(form).not.toContain("staging-dashboard");
    const staging = read("src/components/StagingDashboardLogin.tsx");
    expect(staging).toContain('import.meta.env.VITE_APP_ENV === "staging"');
    expect(staging).toContain("/api/auth/staging-dashboard/sign-in");
  });

  it("hides honeypot fields from sight, keyboard and assistive tech", () => {
    for (const path of ["src/routes/book.checkout.tsx", "src/components/ContactForm.tsx"]) {
      const source = read(path);
      expect(source, path).toContain('hidden className="hidden"');
      expect(source, path).not.toContain("-start-[10000px]");
      expect(source, path).toContain("tabIndex={-1}");
      expect(source, path).toContain('name="website"');
      expect(source, path).toContain('autoComplete="off"');
    }
  });

  it("labels the Turnstile security check visibly and for assistive tech", () => {
    const captcha = read("src/components/booking/Captcha.tsx");
    expect(captcha).toContain('rc("captchaLabel")');
    expect(captcha).toContain('role="group"');
    expect(captcha).toContain("aria-labelledby={labelId}");
    expect(captcha).toContain('window.innerWidth < 340 ? "compact" : "flexible"');
    expect(captcha).toContain("max-w-full overflow-hidden");
    expect(captcha).toContain('rc("captcha_unavailable")');
  });

  it("explains the temporary password on first sign-in in every language", () => {
    const form = read("src/components/AuthForm.tsx");
    expect(form).toContain('ac("temporaryPassword")');
    expect(form).toContain('ac("changePasswordHint")');
    for (const data of guestLocales) {
      expect(data.temporaryPassword.trim()).toBeTruthy();
      expect(data.changePasswordHint.length).toBeGreaterThan(80);
    }
    expect(enGuest.changePasswordHint).toContain("temporary password for your first sign-in");
    expect(enGuest.changePasswordHint).toContain("stop working");
  });

  it("preserves the staging-only Tab link note gate", () => {
    const reservations = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(reservations).toContain("showStagingTabLinkNote");
    expect(reservations).toContain('import.meta.env.VITE_APP_ENV === "staging"');
    expect(reservations).toContain('id="staging-tab-link-note"');
  });
});
