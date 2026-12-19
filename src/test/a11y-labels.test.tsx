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
    expect(checkout).toContain('field.path === "guest.requests"');
    // Requests textarea id is g-req, not g-requests.
    expect(checkout).toContain(
      'document.getElementById(first === "requests" ? "g-req" : `g-${first}`)?.focus()',
    );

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
    expect(modal).toContain("document.getElementById(`manual-booking-${first}`)?.focus()");
  });

  it("ties date search errors to their date fields and focuses the first invalid field", () => {
    const picker = readFileSync("src/components/booking/StayDatePicker.tsx", "utf8");
    expect(picker).toContain("aria-invalid={invalid || undefined}");
    expect(picker).toContain("aria-describedby={describedBy}");

    const editorial = readFileSync("src/components/Editorial.tsx", "utf8");
    expect(editorial).toContain('"stay-search-error"');
    expect(editorial).toContain("invalid={!!error}");
    expect(editorial).toContain('document.getElementById("s-in")?.focus()');

    const search = readFileSync("src/routes/book.index.tsx", "utf8");
    expect(search).toContain('id="book-search-errors"');
    expect(search).toContain("invalid={datesError}");
    // Focus lands on the first invalid field, whichever reason failed.
    expect(search).toContain('first.field === "checkIn" ? "b-in"');
    expect(search).toContain('first.field === "checkOut" ? "b-out" : "b-guests"');
    expect(search).toContain("aria-invalid={guestsError || undefined}");
  });

  it("ties reset password field errors to their inputs and focuses the first invalid field", () => {
    const reset = readFileSync("src/routes/reset-password.tsx", "utf8");
    for (const field of ["password", "repeat"]) {
      expect(reset).toContain(`fieldErrors.${field}`);
      expect(reset).toContain(`aria-invalid={!!fieldErrors.${field}}`);
    }
    expect(reset).toContain('id="reset-error"');
    expect(reset).toContain('"reset-error"');
    expect(reset).toContain('id="reset-password-hint"');
    expect(reset).toContain("document.getElementById(first)?.focus()");
  });

  it("ties booking lookup errors to their inputs without revealing which field mismatched", () => {
    const manage = readFileSync("src/routes/manage.tsx", "utf8");
    expect(manage).toContain('id="manage-error"');
    expect(manage).toContain('lookupFailed ? "manage-error" : undefined');
    expect(manage).toContain('document.getElementById("m-ref")?.focus()');
    expect(manage).not.toContain("aria-invalid");
    const confirmation = readFileSync("src/routes/book.confirmation.$ref.tsx", "utf8");
    expect(confirmation).toContain('id="confirmation-error"');
    expect(confirmation).toContain('error ? "confirmation-error" : undefined');
    expect(confirmation).toContain("focusOnError");
    expect(confirmation).not.toContain("aria-invalid");
  });

  it("focuses the first invalid contact field and moves focus to send failures", () => {
    const contact = readFileSync("src/components/ContactForm.tsx", "utf8");
    expect(contact).toContain("document.getElementById(`contact-${fields[0]}`)?.focus()");
    expect(contact).toContain('id="contact-failure"');
    expect(contact).toContain('document.getElementById("contact-failure")?.focus()');
    // The message field only references its own error while it exists.
    expect(contact).toContain(
      'errors.includes("message") ? "contact-count contact-message-error" : "contact-count"',
    );
    expect(contact).not.toContain('aria-describedby="contact-count contact-message-error"');
  });

  it("moves focus to the account security failure alert", () => {
    const security = readFileSync("src/components/AccountSecurity.tsx", "utf8");
    expect(security).toContain('id="security-error"');
    expect(security).toContain('document.getElementById("security-error")?.focus()');
    // Every catch routes through fail(); only fail() itself sets the
    // error text directly.
    expect(security.match(/fail\(caught\);/g)).toHaveLength(4);
    expect(security.match(/setError\(errorText\(caught\)\);/g)).toHaveLength(1);
  });

  it("exposes segmented filters as toggle buttons, not incomplete tabs", () => {
    // None of these controls has a tabpanel or the ARIA tabs keyboard
    // pattern, so tablist/tab/aria-selected would promise behavior
    // that is not there. They are toggle filters: group + aria-pressed.
    for (const path of [
      "src/components/AuthForm.tsx",
      "src/components/GuestBookingHistory.tsx",
      "src/components/admin/AdminUI.tsx",
      "src/components/admin/DashboardUI.tsx",
      "src/routes/_authenticated/admin.messages.tsx",
      "src/routes/gallery.tsx",
    ]) {
      const source = readFileSync(path, "utf8");
      expect(source, path).not.toContain('role="tablist"');
      expect(source, path).not.toContain('role="tab"');
      expect(source, path).not.toContain("aria-selected");
      expect(source, path).toContain('role="group"');
      expect(source, path).toContain("aria-pressed={");
    }
  });

  it("moves focus to the account and invite failure alerts", () => {
    const account = readFileSync("src/routes/_authenticated/account.tsx", "utf8");
    expect(account).toContain('id="account-error"');
    expect(account).toContain('document.getElementById("account-error")?.focus()');
    // Profile invalid and profile save failure route through fail();
    // only fail() itself sets the error text. Sign-out failure is shown
    // inside the confirmation dialog's own alert instead.
    expect(account.match(/fail\(ac\(/g)).toHaveLength(2);
    expect(account).toContain('setSignOutError(c("auth.signOutError"))');
    expect(account.match(/setError\(text\);/g)).toHaveLength(1);
    const invite = readFileSync("src/routes/auth.invite.tsx", "utf8");
    expect(invite).toContain('id="invite-failure"');
    expect(invite).toContain('document.getElementById("invite-failure")?.focus()');
  });

  it("moves focus to the admin room and reschedule failure alerts", () => {
    const rooms = readFileSync("src/routes/_authenticated/admin.rooms.tsx", "utf8");
    expect(rooms).toContain('id="room-error"');
    expect(rooms).toContain('document.getElementById("room-error")?.focus()');
    // Field refusals render under their inputs; fail() remains only
    // for a refusal with no known field, and still moves focus.
    expect(rooms).toContain("setFieldErrors(local)");
    expect(rooms).toContain("setFieldErrors(result.error.fieldErrors)");
    expect(rooms.match(/fail\(/g)).toHaveLength(1);
    const reservations = readFileSync("src/routes/_authenticated/admin.reservations.tsx", "utf8");
    expect(reservations).toContain('id="reschedule-error"');
    expect(reservations).toContain('document.getElementById("reschedule-error")?.focus()');
    // Sold-out preview and the exact server refusal both route
    // through failReschedule().
    expect(reservations.match(/failReschedule\(/g)).toHaveLength(2);
    expect(reservations).toContain("localizedSaveError(error, lang");
  });
});
