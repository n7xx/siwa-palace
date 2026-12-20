import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SignOutConfirmDialog } from "@/components/SignOutConfirmDialog";
import { I18nProvider } from "@/lib/i18n";
import { EXTRA_LANGUAGES } from "@/lib/locales";
import { copyFor } from "@/lib/site-copy";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

function renderDialog(props: Partial<Parameters<typeof SignOutConfirmDialog>[0]> = {}) {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();
  render(
    <I18nProvider>
      <SignOutConfirmDialog open onCancel={onCancel} onConfirm={onConfirm} {...props} />
    </I18nProvider>,
  );
  return { onCancel, onConfirm };
}

describe("sign-out confirmation dialog", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  afterEach(cleanup);

  it("asks before signing out and only confirms on the explicit action", () => {
    const { onCancel, onConfirm } = renderDialog();
    const dialog = screen.getByRole("alertdialog");
    expect(dialog).toHaveAccessibleName("Sign out?");
    expect(screen.getByText("Are you sure you want to sign out?")).toBeTruthy();
    // The safe action takes initial focus, so Enter cannot sign out.
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Stay signed in" }));
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Yes, sign out/ }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("cancels from the stay action and from Escape without confirming", () => {
    const { onCancel, onConfirm } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Stay signed in" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("blocks dismissal and repeat confirms while sign-out is running", () => {
    const { onCancel, onConfirm } = renderDialog({ busy: true });
    const confirm = screen.getByRole("button", { name: /Yes, sign out/ }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows a sign-out failure inside the dialog", () => {
    renderDialog({ error: "Sign out failed. Please try again." });
    expect(screen.getByRole("alert").textContent).toContain("Sign out failed");
  });

  it("is wired into every logout entry point with no direct sign-out click", () => {
    const admin = readFileSync("src/routes/_authenticated/admin.tsx", "utf8");
    const account = readFileSync("src/routes/_authenticated/account.tsx", "utf8");
    // Forced-password-change gate, staff gate and dashboard shell, plus
    // the guest account page. The shell dialog is shared by the desktop
    // sidebar and mobile header buttons.
    expect(admin.match(/<SignOutConfirmDialog/g)).toHaveLength(3);
    expect(account.match(/<SignOutConfirmDialog/g)).toHaveLength(1);
    expect(admin).not.toContain("onClick={() => void signOut()}");
    expect(account).not.toContain("onClick={exit}");
    expect(admin.match(/setConfirmSignOut\(true\)/g)).toHaveLength(4);
    // The sidebar is hidden below md, so the header must expose logout
    // there instead of leaving phone users with no way to sign out.
    expect(admin).toContain("hidden h-dvh max-h-dvh min-h-0 shrink-0 flex-col overflow-hidden");
    expect(admin).toContain("md:flex");
    expect(admin).toMatch(
      /aria-label=\{dc\("signOut"\)\}[\s\S]*?onClick=\{\(\) => setConfirmSignOut\(true\)\}[\s\S]*?className="[^"]*md:hidden"/,
    );
    expect(account).toContain("setConfirmSignOut(true)");
  });

  it("localizes the confirmation in all 43 site languages", () => {
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"] as const) {
      expect(copyFor(lang, "auth.signOutConfirmTitle").length).toBeGreaterThan(2);
      expect(copyFor(lang, "auth.signOutConfirmBody").length).toBeGreaterThan(10);
      expect(copyFor(lang, "auth.signOutConfirmAction").length).toBeGreaterThan(2);
      expect(copyFor(lang, "auth.signOutStay").length).toBeGreaterThan(2);
      expect(copyFor(lang, "auth.signOutError").length).toBeGreaterThan(10);
    }
    expect(copyFor("ar", "auth.signOutConfirmBody")).toContain("متأكد");
    for (const { code } of EXTRA_LANGUAGES) {
      const dict = JSON.parse(readFileSync(`src/lib/locales/${code}.json`, "utf8")) as Record<
        string,
        string
      >;
      for (const english of [
        "Sign out?",
        "Are you sure you want to sign out?",
        "Yes, sign out",
        "Stay signed in",
        "Sign out failed. Please try again.",
      ]) {
        expect(dict[english]?.length, `${code}: ${english}`).toBeGreaterThan(2);
      }
    }
  });
});
