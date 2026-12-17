import { z } from "zod";

/**
 * Indicative EGP exchange rates, proxied by the backend.
 *
 * The browser CSP pins connect-src to this origin plus Turnstile, so the
 * frontend must never call the rate provider directly (it was blocked,
 * logging a console error on every priced page). The backend fetches the
 * provider server-side, validates the payload strictly, and caches it
 * until the provider's next scheduled update. A stale cached payload is
 * served when the provider is unreachable; with no cache the route fails
 * closed instead of inventing rates.
 */
export const EXCHANGE_RATE_UPSTREAM_URL = "https://open.er-api.com/v6/latest/EGP";

const positive = z.number().finite().positive();
const payloadSchema = z.object({
  result: z.literal("success"),
  base_code: z.literal("EGP"),
  time_last_update_unix: positive,
  time_next_update_unix: positive,
  rates: z.object({ EGP: z.literal(1), USD: positive, EUR: positive, GBP: positive }),
});

export type ExchangeRatesPayload = z.infer<typeof payloadSchema>;

export function parseExchangeRatesPayload(input: unknown): ExchangeRatesPayload {
  const payload = payloadSchema.parse(input);
  if (payload.time_next_update_unix <= payload.time_last_update_unix) {
    throw new Error("Invalid rate timestamps");
  }
  // Return only the validated fields, never the raw upstream body.
  return {
    result: payload.result,
    base_code: payload.base_code,
    time_last_update_unix: payload.time_last_update_unix,
    time_next_update_unix: payload.time_next_update_unix,
    rates: payload.rates,
  };
}

type FetchFn = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/** Never cache longer than this, even if the provider claims later. */
export const EXCHANGE_RATE_MAX_CACHE_MS = 6 * 60 * 60 * 1000;

export class ExchangeRateCache {
  private cached: { payload: ExchangeRatesPayload; freshUntilMs: number } | null = null;
  private inflight: Promise<ExchangeRatesPayload> | null = null;

  constructor(
    private readonly fetchFn: FetchFn = (url, init) => fetch(url, init),
    private readonly upstreamUrl: string = EXCHANGE_RATE_UPSTREAM_URL,
    private readonly now: () => number = Date.now,
  ) {}

  async get(): Promise<{ payload: ExchangeRatesPayload; stale: boolean }> {
    if (this.cached && this.now() < this.cached.freshUntilMs) {
      return { payload: this.cached.payload, stale: false };
    }
    try {
      const payload = await this.refresh();
      return { payload, stale: false };
    } catch (error) {
      if (this.cached) return { payload: this.cached.payload, stale: true };
      throw error;
    }
  }

  private refresh(): Promise<ExchangeRatesPayload> {
    this.inflight ??= (async () => {
      try {
        const response = await this.fetchFn(this.upstreamUrl, {
          signal: AbortSignal.timeout(5_000),
        });
        if (!response.ok) throw new Error(`Exchange rate provider HTTP ${response.status}`);
        const payload = parseExchangeRatesPayload(await response.json());
        const fetchedAt = this.now();
        this.cached = {
          payload,
          freshUntilMs: Math.min(
            payload.time_next_update_unix * 1000,
            fetchedAt + EXCHANGE_RATE_MAX_CACHE_MS,
          ),
        };
        return payload;
      } finally {
        this.inflight = null;
      }
    })();
    return this.inflight;
  }
}
