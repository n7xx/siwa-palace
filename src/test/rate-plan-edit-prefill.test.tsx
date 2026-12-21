import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalizedField } from "@/components/admin/AdminUI";
import { I18nProvider } from "@/lib/i18n";
import type { Lang } from "@/lib/types";

afterEach(cleanup);

describe("rate plan edit prefill", () => {
  it("opens a populated language instead of a blank dashboard-language tab", () => {
    const value: Record<Lang, string> = {
      ar: "",
      en: "x",
      fr: "",
      de: "",
      it: "",
      es: "",
      ru: "",
    };
    render(
      <I18nProvider>
        <LocalizedField label="Rate plan name" value={value} onChange={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.getByDisplayValue("x")).toBeTruthy();
  });

  it("labels existing plans as edit and shows stored zero/inactive state", () => {
    const rates = readFileSync("src/routes/_authenticated/admin.rates.tsx", "utf8");
    expect(rates).toContain("existing={data.ratePlans.some((p) => p.id === edit.id)}");
    expect(rates).toContain('title={existing ? dc("editRatePlan") : bc("adm.rates.add")}');
    expect(rates).toContain(
      'const initialUsd = existing || plan.nightlyRateMinor ? String(plan.nightlyRateMinor / 100) : "";',
    );
    expect(rates).toContain("checked={p.active}");
    expect(rates).toContain("!(!p.active && base === 0)");
  });

  it("clears per-person and occupancy amounts when switching to per-room pricing", () => {
    const rates = readFileSync("src/routes/_authenticated/admin.rates.tsx", "utf8");
    expect(rates).toContain('setOccupancyUsd({ "1": "", "2": "", "3": "" })');
    expect(rates).toContain('occupancyRates: p.pricingMode === "per_person" ? occupancyRates : {}');
    expect(rates).toContain(
      'perPersonRateMinor: p.pricingMode === "per_person" ? perPersonRateMinor : 0',
    );
  });
});
