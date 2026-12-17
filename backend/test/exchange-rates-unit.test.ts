import assert from "node:assert/strict";
import { test } from "node:test";
import { ExchangeRateCache, parseExchangeRatesPayload } from "../src/exchange-rates.js";

const nowMs = 1_800_000_000_000;
const payload = {
  result: "success",
  base_code: "EGP",
  time_last_update_unix: nowMs / 1000 - 3600,
  time_next_update_unix: nowMs / 1000 + 82_800,
  rates: { EGP: 1, USD: 1 / 55, EUR: 1 / 60, GBP: 1 / 70 },
  extra_upstream_field: "must not pass through",
};

function okResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body } as Response;
}

test("parseExchangeRatesPayload validates strictly and strips extras", () => {
  const parsed = parseExchangeRatesPayload(payload);
  assert.equal(parsed.rates.USD, 1 / 55);
  assert.equal("extra_upstream_field" in parsed, false);
  assert.throws(() => parseExchangeRatesPayload({ ...payload, result: "error" }));
  assert.throws(() =>
    parseExchangeRatesPayload({ ...payload, rates: { ...payload.rates, USD: 0 } }),
  );
  assert.throws(() =>
    parseExchangeRatesPayload({
      ...payload,
      time_next_update_unix: payload.time_last_update_unix,
    }),
  );
});

test("cache serves fresh payload without refetching, then refreshes", async () => {
  let calls = 0;
  let clock = nowMs;
  const cache = new ExchangeRateCache(
    async () => {
      calls += 1;
      return okResponse(payload);
    },
    "https://provider.invalid/rates",
    () => clock,
  );
  assert.equal((await cache.get()).stale, false);
  assert.equal((await cache.get()).stale, false);
  assert.equal(calls, 1);
  clock = payload.time_next_update_unix * 1000 + 1;
  await cache.get();
  assert.equal(calls, 2);
});

test("cache serves stale on provider failure and fails closed with no cache", async () => {
  let clock = nowMs;
  let fail = false;
  const cache = new ExchangeRateCache(
    async () => {
      if (fail) throw new Error("provider down");
      return okResponse(payload);
    },
    "https://provider.invalid/rates",
    () => clock,
  );
  await cache.get();
  clock = payload.time_next_update_unix * 1000 + 1;
  fail = true;
  const stale = await cache.get();
  assert.equal(stale.stale, true);
  assert.equal(stale.payload.rates.EUR, 1 / 60);

  const empty = new ExchangeRateCache(
    async () => {
      throw new Error("provider down");
    },
    "https://provider.invalid/rates",
    () => nowMs,
  );
  await assert.rejects(() => empty.get(), /provider down/);
});
