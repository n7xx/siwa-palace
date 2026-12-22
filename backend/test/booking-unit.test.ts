import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BookingError,
  RESERVATION_TRANSITIONS,
  addDays,
  holdToken,
  isIsoDate,
  nightsBetween,
  confirmWithBalanceAllowed,
  effectiveDepositPercent,
  offlinePendingHoldHours,
  quotePrice,
  requestFingerprint,
  todayUtc,
  type BookingSettingsRow,
  type CategoryRow,
  type RatePlanRow,
} from "../src/booking.js";

const category: CategoryRow = {
  id: "cat-1",
  name: { en: "Double" },
  max_occupancy: 2,
  active: true,
};

function plan(overrides: Partial<RatePlanRow> = {}): RatePlanRow {
  return {
    id: "plan-1",
    category_id: "cat-1",
    name: { en: "Flex" },
    nightly_rate_minor: "100000",
    cancellation: "flexible",
    payment: "deposit",
    deposit_percent: "25",
    min_nights: 1,
    max_nights: 60,
    seasonal_rates: [],
    active: true,
    ...overrides,
  };
}

const settings: BookingSettingsRow = {
  tax_percent: "14",
  service_fee_minor: "1000",
  hold_minutes: 30,
  check_in_time: "14:00",
  check_out_time: "12:00",
  contact_email: "",
  contact_phone: "",
};

const stay = (overrides: Record<string, unknown> = {}) => ({
  categoryId: "cat-1",
  ratePlanId: "plan-1",
  checkIn: addDays(todayUtc(), 30),
  checkOut: addDays(todayUtc(), 33),
  rooms: 1,
  adults: 2,
  children: 0,
  ...overrides,
});

function quoteError(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof BookingError);
    return error.code;
  }
  throw new Error("expected quote to fail");
}

test("pricing: subtotal, tax, fees, deposit, balance in minor units", () => {
  const price = quotePrice(category, plan(), settings, stay({ rooms: 2 }));
  assert.equal(price.nightly.length, 3);
  assert.equal(price.subtotalMinor, 3 * 100000 * 2);
  assert.equal(price.taxMinor, Math.round(600000 * 0.14));
  assert.equal(price.feesMinor, 2000);
  assert.equal(price.totalMinor, 600000 + 84000 + 2000);
  assert.equal(price.depositMinor, Math.round(price.totalMinor * 0.25));
  assert.equal(price.balanceMinor, price.totalMinor - price.depositMinor);
  assert.equal(price.currency, "USD");
});

test("pricing: seasonal rate replaces base rate per night [start, end)", () => {
  const checkIn = addDays(todayUtc(), 30);
  const seasonal = plan({
    payment: "pay_at_property",
    deposit_percent: "0",
    seasonal_rates: [
      { start: addDays(checkIn, 1), end: addDays(checkIn, 3), nightlyRateMinor: 150000 },
    ],
  });
  const price = quotePrice(category, seasonal, settings, stay());
  assert.deepEqual(
    price.nightly.map((n) => n.rateMinor),
    [100000, 150000, 150000],
  );
  assert.equal(price.depositMinor, 0);
});

test("pricing: full prepay deposit equals total", () => {
  const price = quotePrice(
    category,
    plan({ payment: "full_prepay", deposit_percent: "0" }),
    settings,
    stay(),
  );
  assert.equal(price.depositMinor, price.totalMinor);
  assert.equal(price.balanceMinor, 0);
});

test("pricing rejects invalid dates, stay length, rooms, occupancy, bad rates", () => {
  const today = todayUtc();
  assert.equal(
    quoteError(() =>
      quotePrice(category, plan(), settings, stay({ checkIn: today, checkOut: today })),
    ),
    "invalid_dates",
  );
  assert.equal(
    quoteError(() =>
      quotePrice(
        category,
        plan(),
        settings,
        stay({ checkIn: addDays(today, -1), checkOut: addDays(today, 2) }),
      ),
    ),
    "invalid_dates",
  );
  assert.equal(
    quoteError(() => quotePrice(category, plan(), settings, stay({ checkIn: "2027-02-30" }))),
    "invalid_dates",
  );
  assert.equal(
    quoteError(() => quotePrice(category, plan({ min_nights: 5 }), settings, stay())),
    "stay_length",
  );
  assert.equal(
    quoteError(() => quotePrice(category, plan({ max_nights: 2 }), settings, stay())),
    "stay_length",
  );
  assert.equal(
    quoteError(() => quotePrice(category, plan(), settings, stay({ rooms: 11 }))),
    "invalid_rooms",
  );
  assert.equal(
    quoteError(() => quotePrice(category, plan(), settings, stay({ adults: 3 }))),
    "occupancy",
  );
  assert.equal(
    quoteError(() => quotePrice(category, plan({ nightly_rate_minor: "0" }), settings, stay())),
    "rate_unavailable",
  );
  assert.equal(
    quoteError(() => quotePrice(category, plan({ deposit_percent: "0" }), settings, stay())),
    "rate_unavailable",
  );
  assert.equal(
    quoteError(() =>
      quotePrice(
        category,
        plan({
          seasonal_rates: [
            { start: addDays(today, 30), end: addDays(today, 35), nightlyRateMinor: 1 },
            { start: addDays(today, 34), end: addDays(today, 40), nightlyRateMinor: 1 },
          ],
        }),
        settings,
        stay(),
      ),
    ),
    "rate_unavailable",
  );
});

test("date helpers and transition table match the previous schema", () => {
  assert.equal(isIsoDate("2027-02-29"), false);
  assert.equal(isIsoDate("2028-02-29"), true);
  assert.equal(nightsBetween("2027-03-01", "2027-03-05"), 4);
  assert.deepEqual(RESERVATION_TRANSITIONS.payment_failed, [
    "awaiting_payment",
    "cancelled",
    "expired",
  ]);
  assert.deepEqual(RESERVATION_TRANSITIONS.cancelled, []);
});

test("fingerprints are stable and hold tokens are deterministic HMACs", () => {
  const a = requestFingerprint({ kind: "hold", rooms: 1 });
  assert.equal(a, requestFingerprint({ kind: "hold", rooms: 1 }));
  assert.notEqual(a, requestFingerprint({ kind: "hold", rooms: 2 }));
  const token = holdToken("secret-secret-secret-secret-1234", "req-1", a);
  assert.equal(token, holdToken("secret-secret-secret-secret-1234", "req-1", a));
  assert.notEqual(token, holdToken("other-secret-other-secret-12345", "req-1", a));
});

test("pricing: room deposit percentage overrides legacy rate-plan percentage", () => {
  const room = { ...category, deposit_percent: "40" };
  assert.equal(effectiveDepositPercent(room, plan()), 40);
  const price = quotePrice(room, plan(), settings, stay());
  assert.equal(price.depositMinor, Math.round(price.totalMinor * 0.4));
  assert.equal(price.balanceMinor, price.totalMinor - price.depositMinor);
});

test("pricing: category discount applies only to nights inside the inclusive window", () => {
  const checkIn = addDays(todayUtc(), 30);
  const discounted: CategoryRow = {
    ...category,
    discount_percent: "20",
    discount_start_date: addDays(checkIn, 1),
    discount_end_date: addDays(checkIn, 1),
  };
  const price = quotePrice(
    discounted,
    plan({ payment: "pay_at_property", deposit_percent: "0" }),
    settings,
    stay(),
  );
  assert.deepEqual(
    price.nightly.map((n) => n.rateMinor),
    [100000, 80000, 100000],
  );
  assert.equal(price.nightly[1]?.originalRateMinor, 100000);
  assert.equal(price.originalSubtotalMinor, 300000);
  assert.equal(price.discountMinor, 20000);
  assert.equal(price.subtotalMinor, 280000);
  assert.equal(price.discountPercent, 20);
  assert.equal(price.discountStartDate, addDays(checkIn, 1));
  assert.equal(price.discountEndDate, addDays(checkIn, 1));
  // Outside the window the same category pays full price with no discount fields.
  const outside = quotePrice(
    {
      ...discounted,
      discount_start_date: addDays(checkIn, 10),
      discount_end_date: addDays(checkIn, 12),
    },
    plan({ payment: "pay_at_property", deposit_percent: "0" }),
    settings,
    stay(),
  );
  assert.equal(outside.subtotalMinor, 300000);
  assert.equal(outside.discountMinor, undefined);
  // A percent without exact dates is a broken rate, never a silent discount.
  assert.equal(
    quoteError(() =>
      quotePrice(
        { ...category, discount_percent: "20" },
        plan({ payment: "pay_at_property", deposit_percent: "0" }),
        settings,
        stay(),
      ),
    ),
    "rate_unavailable",
  );
});

test("deposit settled or offline pay-at-property may confirm with a balance", () => {
  assert.equal(confirmWithBalanceAllowed("staff", "pay_at_property"), true);
  assert.equal(confirmWithBalanceAllowed("website", "deposit", 7695, 7695), true);
  assert.equal(confirmWithBalanceAllowed("website", "deposit", 7694, 7695), false);
  assert.equal(confirmWithBalanceAllowed("staff", "deposit"), false);
  assert.equal(confirmWithBalanceAllowed("staff", "full_prepay", 7695, 7695), false);
  assert.equal(confirmWithBalanceAllowed("website", "pay_at_property"), false);
  assert.equal(confirmWithBalanceAllowed(null, "pay_at_property"), false);
  assert.equal(confirmWithBalanceAllowed("staff", null), false);
  assert.equal(confirmWithBalanceAllowed("staff", "unknown"), false);
});

test("Instinct #98: offline pending hold hours are bounded with a 24h default", () => {
  assert.equal(offlinePendingHoldHours(24), 24);
  assert.equal(offlinePendingHoldHours(1), 1);
  assert.equal(offlinePendingHoldHours(168), 168);
  assert.equal(offlinePendingHoldHours(0), 24);
  assert.equal(offlinePendingHoldHours(169), 24);
  assert.equal(offlinePendingHoldHours(1.5), 24);
  assert.equal(offlinePendingHoldHours(undefined), 24);
  assert.equal(offlinePendingHoldHours("48"), 48);
});

test("occupancy: Single 1, Double 1-2, Triple 2-3 only", () => {
  const single = { ...category, name: { en: "Single" }, max_occupancy: 1, min_occupancy: 1 };
  const triple = { ...category, name: { en: "Triple" }, max_occupancy: 3, min_occupancy: 2 };
  assert.equal(quotePrice(single, plan(), settings, stay({ adults: 1 })).guests, 1);
  assert.equal(
    quoteError(() => quotePrice(single, plan(), settings, stay({ adults: 2 }))),
    "occupancy",
  );
  assert.equal(quotePrice(category, plan(), settings, stay({ adults: 1 })).guests, 1);
  assert.equal(quotePrice(category, plan(), settings, stay({ adults: 2 })).guests, 2);
  assert.equal(
    quoteError(() => quotePrice(triple, plan(), settings, stay({ adults: 1 }))),
    "occupancy",
  );
  assert.equal(quotePrice(triple, plan(), settings, stay({ adults: 2 })).guests, 2);
  assert.equal(quotePrice(triple, plan(), settings, stay({ adults: 3 })).guests, 3);
  assert.equal(
    quoteError(() => quotePrice(triple, plan(), settings, stay({ adults: 3, rooms: 2 }))),
    "occupancy",
  );
});

test("per-person and occupancy pricing calculate by guests and room distribution", () => {
  const triple = { ...category, name: { en: "Triple" }, max_occupancy: 3, min_occupancy: 2 };
  const perPerson = plan({
    nightly_rate_minor: "0",
    pricing_mode: "per_person",
    per_person_rate_minor: "4000",
    payment: "pay_at_property",
    deposit_percent: "0",
  });
  const price = quotePrice(triple, perPerson, settings, stay({ adults: 5, rooms: 2 }));
  assert.deepEqual(price.guestsPerRoom, [3, 2]);
  assert.equal(price.subtotalMinor, 3 * 5 * 4000);
  assert.equal(price.nightly[0]?.totalRateMinor, 20000);

  const occupancy = plan({
    nightly_rate_minor: "9000",
    pricing_mode: "per_person",
    per_person_rate_minor: "4000",
    occupancy_rates: { "2": 7000, "3": 10000 },
    payment: "pay_at_property",
    deposit_percent: "0",
  });
  const explicit = quotePrice(triple, occupancy, settings, stay({ adults: 5, rooms: 2 }));
  assert.equal(explicit.subtotalMinor, 3 * (10000 + 7000));
});
