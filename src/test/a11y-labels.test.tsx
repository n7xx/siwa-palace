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
});
