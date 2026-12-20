import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizedField } from "@/components/admin/AdminUI";
import { I18nProvider } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

/**
 * Instinct #53: category name 60, description 300, rate plan name 60,
 * cancellation policy 1000. Visible counter, maxLength, a clear
 * over-limit error, and no silent truncation of existing values.
 */

const blank: Record<Lang, string> = { ar: "", en: "", fr: "", de: "", it: "", es: "", ru: "" };

afterEach(cleanup);

describe("Instinct #53 admin field limits", () => {
  it("wires 60/300/60/1000 into inventory, rates and settings", () => {
    const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
    const rates = readFileSync("src/routes/_authenticated/admin.rates.tsx", "utf8");
    const settings = readFileSync("src/routes/_authenticated/admin.settings.tsx", "utf8");
    expect(inventory).not.toContain("maxLength={60}");
    expect(inventory).toContain("maxLength={300}");
    expect(rates).toContain("maxLength={60}");
    expect(settings).toContain("maxLength={1000}");
  });

  it("shows the counter and maxLength at the boundary", () => {
    render(
      <I18nProvider>
        <LocalizedField
          label="Category"
          maxLength={60}
          value={{ ...blank, en: "x".repeat(60) }}
          onChange={vi.fn()}
        />
      </I18nProvider>,
    );
    const input = screen.getByLabelText(/Category \(English\)/) as HTMLInputElement;
    expect(input.maxLength).toBe(60);
    expect(screen.getByText("60 / 60")).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBeNull();
  });

  it("keeps an existing over-limit value whole and flags it instead of truncating", () => {
    const onChange = vi.fn();
    const over = "y".repeat(61);
    render(
      <I18nProvider>
        <LocalizedField
          label="Category"
          maxLength={60}
          value={{ ...blank, en: over }}
          onChange={onChange}
        />
      </I18nProvider>,
    );
    const input = screen.getByLabelText(/Category \(English\)/) as HTMLInputElement;
    expect(input.value).toBe(over);
    expect(screen.getByText("61 / 60")).toBeTruthy();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/too long/i)).toBeTruthy();
    // Editing must not silently drop the tail down to the cap.
    fireEvent.change(input, { target: { value: over.slice(0, 60) + "z" } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ en: over.slice(0, 60) + "z" }));
  });

  it("flags an over-limit value hiding in another language tab", () => {
    render(
      <I18nProvider>
        <LocalizedField
          label="Cancellation policy"
          maxLength={1000}
          multiline
          value={{ ...blank, en: "ok", ar: "z".repeat(1001) }}
          onChange={vi.fn()}
        />
      </I18nProvider>,
    );
    expect(screen.getByText(/Arabic.*too long/i)).toBeTruthy();
  });
});
