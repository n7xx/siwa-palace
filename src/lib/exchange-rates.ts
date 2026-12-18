import { z } from "zod";
import type { Currency } from "./types";
import { CONVERTER_CURRENCIES } from "./currency";
// Same-origin backend proxy: the CSP pins connect-src to this origin, so
// the browser never calls the rate provider directly.
export const EXCHANGE_RATE_URL = "/api/admin/exchange-rates";
export const EXCHANGE_RATE_CACHE = "siwa.exchange-rates.v1";
const positive = z.number().finite().positive();
const ratesSchema = z.object({ EGP: z.literal(1), USD: positive, EUR: positive, GBP: positive });
export const snapshotSchema = z.object({
  rates: ratesSchema,
  updatedAt: positive,
  nextUpdateAt: positive,
  fetchedAt: positive,
});
export type ExchangeSnapshot = z.infer<typeof snapshotSchema>;
const responseSchema = z.object({
  result: z.literal("success"),
  base_code: z.literal("EGP"),
  time_last_update_unix: positive,
  time_next_update_unix: positive,
  rates: ratesSchema,
});
export function parseExchangeResponse(input: unknown, now = Date.now()): ExchangeSnapshot {
  const data = responseSchema.parse(input);
  const updatedAt = data.time_last_update_unix * 1000;
  const nextUpdateAt = data.time_next_update_unix * 1000;
  if (updatedAt > now + 300000 || nextUpdateAt <= updatedAt)
    throw new Error("Invalid rate timestamps");
  return { rates: data.rates, updatedAt, nextUpdateAt, fetchedAt: now };
}
/** Provider rates are currency units per EGP. */
export function convertCurrency(
  amount: number,
  from: Currency,
  to: Currency,
  rates: Record<Currency, number>,
): number {
  if (
    !Number.isFinite(amount) ||
    amount < 0 ||
    !Number.isFinite(rates[from]) ||
    rates[from] <= 0 ||
    !Number.isFinite(rates[to]) ||
    rates[to] <= 0
  )
    throw new Error("Invalid conversion");
  const result = (amount / rates[from]) * rates[to];
  if (!Number.isFinite(result)) throw new Error("Conversion overflow");
  return result;
}
export function estimateMinor(
  amountMinor: number,
  currency: string,
  snapshot: ExchangeSnapshot,
): number {
  const supported = CONVERTER_CURRENCIES.find((c) => c === currency);
  if (!supported) throw new Error("Unsupported currency");
  return (
    Math.round(
      convertCurrency(Math.abs(amountMinor) / 100, supported, "EGP", snapshot.rates) * 100,
    ) * Math.sign(amountMinor)
  );
}
export function ratesExpired(snapshot: ExchangeSnapshot, now = Date.now()): boolean {
  return now >= snapshot.nextUpdateAt || now - snapshot.updatedAt > 48 * 60 * 60 * 1000;
}
export async function fetchExchangeRates(signal?: AbortSignal): Promise<ExchangeSnapshot> {
  const response = await fetch(EXCHANGE_RATE_URL, { signal: signal ?? null });
  if (!response.ok) throw new Error("Exchange rate service unavailable");
  const snapshot = parseExchangeResponse(await response.json());
  try {
    localStorage.setItem(EXCHANGE_RATE_CACHE, JSON.stringify(snapshot));
  } catch {
    /* Storage is optional. */
  }
  return snapshot;
}
