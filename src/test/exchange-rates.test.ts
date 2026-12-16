import { describe, it, expect, vi, afterEach } from "vitest";
import {
  convertCurrency,
  estimateMinor,
  fetchExchangeRates,
  parseExchangeResponse,
  ratesExpired,
} from "../lib/exchange-rates";
const rates = { EGP: 1, USD: 1 / 55, EUR: 1 / 60, GBP: 1 / 70 };
const now = 1800000000000;
const payload = {
  result: "success",
  base_code: "EGP",
  rates,
  time_last_update_unix: now / 1000 - 3600,
  time_next_update_unix: now / 1000 + 82800,
};
afterEach(() => vi.unstubAllGlobals());
describe("Real indicative exchange rates", () => {
  it("converts USD 1000 at 55 into EGP 55000 and back", () => {
    expect(convertCurrency(1000, "USD", "EGP", rates)).toBeCloseTo(55000);
    expect(convertCurrency(55000, "EGP", "USD", rates)).toBeCloseTo(1000);
    expect(convertCurrency(1000, "EUR", "EGP", rates)).toBeCloseTo(60000);
    expect(convertCurrency(1000, "GBP", "EGP", rates)).toBeCloseTo(70000);
    expect(convertCurrency(1000, "USD", "EUR", rates)).toBeCloseTo(55000 / 60);
    expect(convertCurrency(0, "USD", "EGP", rates)).toBe(0);
    expect(estimateMinor(-100000, "USD", parseExchangeResponse(payload, now))).toBe(-5500000);
  });
  it("rejects invalid amounts, rates and provider responses", () => {
    expect(() => convertCurrency(-1, "USD", "EGP", rates)).toThrow();
    expect(() => convertCurrency(NaN, "USD", "EGP", rates)).toThrow();
    expect(() => convertCurrency(100, "USD", "EGP", { ...rates, USD: 0 })).toThrow();
    expect(() => parseExchangeResponse({ ...payload, result: "error" }, now)).toThrow();
    expect(() =>
      parseExchangeResponse({ ...payload, rates: { ...rates, EUR: undefined } }, now),
    ).toThrow();
    expect(() =>
      parseExchangeResponse({ ...payload, time_last_update_unix: now / 1000 + 600 }, now),
    ).toThrow();
  });
  it("preserves timestamps and distinguishes outdated quotes", () => {
    const snapshot = parseExchangeResponse(payload, now);
    expect(snapshot.updatedAt).toBe(now - 3600000);
    expect(ratesExpired(snapshot, now)).toBe(false);
    expect(ratesExpired(snapshot, snapshot.nextUpdateAt)).toBe(true);
  });
  it("fetches provider data and rejects outages without fake rates", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ...payload,
          time_last_update_unix: Date.now() / 1000 - 100,
          time_next_update_unix: Date.now() / 1000 + 80000,
        }),
      }),
    );
    expect((await fetchExchangeRates()).rates.USD).toBe(rates.USD);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    await expect(fetchExchangeRates()).rejects.toThrow("unavailable");
  });
});
