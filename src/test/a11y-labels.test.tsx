import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizedField } from "@/components/admin/AdminUI";
import { I18nProvider } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

const value: Record<Lang, string> = {
  ar: "",
  en: "Sea view",
  fr: "",
  de: "",
  it: "",
  es: "",
  ru: "",
};

afterEach(cleanup);

describe("accessible names for form fields", () => {
  it("associates the visible LocalizedField label with its input and names the edited language", () => {
    render(
      <I18nProvider>
        <LocalizedField label="Room name" value={value} onChange={vi.fn()} />
        <LocalizedField label="Room description" value={value} onChange={vi.fn()} multiline />
      </I18nProvider>,
    );

    const name = screen.getByLabelText(/Room name \(English\)/);
    const description = screen.getByLabelText(/Room description \(English\)/);
    expect(name.tagName).toBe("INPUT");
    expect(description.tagName).toBe("TEXTAREA");
    expect(name.id).not.toBe("");
    expect(description.id).not.toBe("");
    expect(name.id).not.toBe(description.id);

    const labels = [...document.querySelectorAll("label")];
    expect(labels.map((label) => label.htmlFor)).toEqual(
      expect.arrayContaining([name.id, description.id]),
    );
  });

  it("does not leave search and image URL fields named only by their placeholder", () => {
    const phone = readFileSync("src/components/PhoneInput.tsx", "utf8");
    expect(phone).toContain('aria-label={ac("searchCountry")}');

    const rooms = readFileSync("src/routes/_authenticated/admin.rooms.tsx", "utf8");
    expect(rooms).toContain('aria-label={`${t("admin.imageUrl")} ${i + 1}`}');
  });

  it("ties checkout field errors to their inputs and focuses the first invalid field", () => {
    const checkout = readFileSync("src/routes/book.checkout.tsx", "utf8");
    for (const field of ["name", "email", "phone"]) {
      expect(checkout).toContain(`g-${field}-error`);
      expect(checkout).toContain(`fieldErrors.${field}`);
    }
    expect(checkout).toContain("aria-invalid={!!fieldErrors.name}");
    expect(checkout).toContain("aria-invalid={!!fieldErrors.email}");
    expect(checkout).toContain("invalid={!!fieldErrors.phone}");
    // Server field paths map onto the same per-field errors, and the
    // first invalid input receives focus instead of a detached summary.
    expect(checkout).toContain('field.path === "guest.name"');
    expect(checkout).toContain("document.getElementById(`g-${first}`)?.focus()");

    const phone = readFileSync("src/components/PhoneInput.tsx", "utf8");
    expect(phone).toContain("aria-invalid={invalid}");
    expect(phone).toContain("aria-describedby={describedBy}");
  });

  it("ties auth field errors to their inputs and focuses the first invalid field", () => {
    const auth = readFileSync("src/components/AuthForm.tsx", "utf8");
    for (const field of ["name", "email", "password"]) {
      expect(auth).toContain(`fieldErrors.${field}`);
      expect(auth).toContain(`aria-invalid={!!fieldErrors.${field}}`);
    }
    expect(auth).toContain('id="auth-error"');
    expect(auth).toContain('"auth-error"');
    expect(auth).toContain('id="auth-password-hint"');
    expect(auth).toContain("document.getElementById(`auth-${first}`)?.focus()");
    // The sent confirmation is an async result, announced as status.
    expect(auth).toContain('<p role="status"');
  });

  it("ties manual booking field errors to their inputs and focuses the first invalid field", () => {
    const modal = readFileSync("src/components/admin/ManualBookingModal.tsx", "utf8");
    for (const field of ["checkIn", "checkOut", "name", "email"]) {
      expect(modal).toContain(`id="manual-booking-${field}"`);
      expect(modal).toContain(`aria-invalid={!!fieldErrors.${field}}`);
    }
    expect(modal).toContain('id="manual-booking-error"');
    expect(modal).toContain('"manual-booking-error"');
    expect(modal).toContain(
      "document.getElementById(`manual-booking-${first}`)?.focus()",
    );
  });
});
