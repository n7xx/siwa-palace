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
  guestsPerRoom,
  occupancyRange,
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

test("Instinct #76: only offline pay-at-property may confirm with a balance", () => {
  assert.equal(confirmWithBalanceAllowed("staff", "pay_at_property"), true);
  assert.equal(confirmWithBalanceAllowed("staff", "deposit"), false);
  assert.equal(confirmWithBalanceAllowed("staff", "full_prepay"), false);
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

// --- Occupancy pricing (0045) -------------------------------------------------

const catFor = (maxOccupancy: number): CategoryRow => ({
  ...category,
  name: { en: maxOccupancy === 1 ? "Single" : maxOccupancy === 2 ? "Double" : "Triple" },
  max_occupancy: maxOccupancy,
});

test("occupancy matrix: Single 1 only, Double 1-2, Triple 2-3 never 1", () => {
  assert.deepEqual(occupancyRange(1), { min: 1, max: 1 });
  assert.deepEqual(occupancyRange(2), { min: 1, max: 2 });
  assert.deepEqual(occupancyRange(3), { min: 2, max: 3 });
  const matrix: Array<[number, number, boolean]> = [
    [1, 1, true],
    [1, 2, false],
    [1, 3, false],
    [2, 1, true],
    [2, 2, true],
    [2, 3, false],
    [3, 1, false],
    [3, 2, true],
    [3, 3, true],
    [3, 4, false],
  ];
  for (const [maxOccupancy, guests, ok] of matrix) {
    const attempt = () =>
      quotePrice(catFor(maxOccupancy), plan(), settings, stay({ adults: guests }));
    if (ok) assert.equal(attempt().occupancyPricing?.guestsPerRoom[0], guests);
    else assert.equal(quoteError(attempt), "occupancy", `${maxOccupancy}/${guests}`);
  }
  // Children count as guests: 1 adult + 1 child fills a Triple, not a Single.
  assert.ok(quotePrice(catFor(3), plan(), settings, stay({ adults: 1, children: 1 })));
  assert.equal(
    quoteError(() => quotePrice(catFor(1), plan(), settings, stay({ adults: 1, children: 1 }))),
    "occupancy",
  );
});

test("occupancy matrix: multi-room parties must fill every room in range", () => {
  assert.deepEqual(guestsPerRoom(3, 2, 5), [3, 2]);
  assert.deepEqual(guestsPerRoom(2, 2, 3), [2, 1]);
  assert.equal(guestsPerRoom(3, 2, 3), null);
  assert.equal(guestsPerRoom(2, 2, 1), null);
  assert.equal(guestsPerRoom(1, 2, 3), null);
  assert.equal(
    quoteError(() => quotePrice(catFor(3), plan(), settings, stay({ rooms: 2, adults: 3 }))),
    "occupancy",
  );
});

test("occupancy pricing precedence: occupancy, then per-person, then nightly", () => {
  const priced = plan({
    occupancy_1_rate_minor: "60000",
    occupancy_2_rate_minor: "90000",
    per_person_pricing_enabled: true,
    per_person_rate_minor: "40000",
  });
  // Occupancy price set for 2 guests wins over per-person (2 x 40000).
  const two = quotePrice(category, priced, settings, stay({ adults: 2 }));
  assert.equal(two.nightly[0]?.rateMinor, 90000);
  assert.equal(two.occupancyPricing?.source, "occupancy");
  assert.equal(two.subtotalMinor, 3 * 90000);
  // Occupancy price set for 1 guest wins too.
  const one = quotePrice(category, priced, settings, stay({ adults: 1 }));
  assert.equal(one.nightly[0]?.rateMinor, 60000);
  // No occupancy price for the count: per-person x guests.
  const perPerson = quotePrice(
    category,
    plan({ per_person_pricing_enabled: true, per_person_rate_minor: "40000" }),
    settings,
    stay({ adults: 2 }),
  );
  assert.equal(perPerson.nightly[0]?.rateMinor, 80000);
  assert.equal(perPerson.occupancyPricing?.source, "per_person");
  // Per-person price stored but mode off: existing nightly rate.
  const off = quotePrice(
    category,
    plan({ per_person_pricing_enabled: false, per_person_rate_minor: "40000" }),
    settings,
    stay({ adults: 2 }),
  );
  assert.equal(off.nightly[0]?.rateMinor, 100000);
  assert.equal(off.occupancyPricing?.source, "nightly");
  // Nothing set: existing rates untouched (backward compatible).
  const legacy = quotePrice(category, plan(), settings, stay({ adults: 1 }));
  assert.equal(legacy.nightly[0]?.rateMinor, 100000);
  assert.equal(legacy.subtotalMinor, 300000);
});

test("occupancy pricing: seasonal fallback, uneven rooms, deposit/tax consistency", () => {
  const checkIn = addDays(todayUtc(), 30);
  const seasonal = plan({
    seasonal_rates: [
      { start: addDays(checkIn, 1), end: addDays(checkIn, 3), nightlyRateMinor: 150000 },
    ],
  });
  const fallback = quotePrice(category, seasonal, settings, stay({ adults: 1 }));
  assert.deepEqual(
    fallback.nightly.map((n) => n.rateMinor),
    [100000, 150000, 150000],
  );
  // Occupancy price overrides the seasonal price for that guest count.
  const overridden = quotePrice(
    category,
    plan({ ...seasonal, occupancy_1_rate_minor: "70000" }),
    settings,
    stay({ adults: 1 }),
  );
  assert.deepEqual(
    overridden.nightly.map((n) => n.rateMinor),
    [70000, 70000, 70000],
  );
  // 3 guests across 2 Doubles price as occupancy-2 + occupancy-1 per night.
  const uneven = quotePrice(
    category,
    plan({ occupancy_1_rate_minor: "60000", occupancy_2_rate_minor: "90000" }),
    settings,
    stay({ rooms: 2, adults: 3 }),
  );
  assert.deepEqual(uneven.occupancyPricing?.guestsPerRoom, [2, 1]);
  assert.equal(uneven.nightly[0]?.totalRateMinor, 150000);
  assert.equal(uneven.subtotalMinor, 3 * 150000);
  assert.equal(uneven.taxMinor, Math.round(uneven.subtotalMinor * 0.14));
  assert.equal(uneven.feesMinor, 2000);
  assert.equal(uneven.totalMinor, uneven.subtotalMinor + uneven.taxMinor + uneven.feesMinor);
  assert.equal(uneven.depositMinor, Math.round(uneven.totalMinor * 0.25));
  assert.equal(uneven.balanceMinor, uneven.totalMinor - uneven.depositMinor);
  // Mixed sources across rooms are reported as mixed.
  const mixed = quotePrice(
    category,
    plan({
      occupancy_2_rate_minor: "90000",
      per_person_pricing_enabled: true,
      per_person_rate_minor: "40000",
    }),
    settings,
    stay({ rooms: 2, adults: 3 }),
  );
  assert.equal(mixed.nightly[0]?.totalRateMinor, 90000 + 40000);
  assert.equal(mixed.occupancyPricing?.source, "mixed");
});

test("occupancy pricing: out-of-cap stored prices refuse the quote", () => {
  assert.equal(
    quoteError(() =>
      quotePrice(
        category,
        plan({ occupancy_2_rate_minor: "10000001" }),
        settings,
        stay({ adults: 2 }),
      ),
    ),
    "rate_unavailable",
  );
  assert.equal(
    quoteError(() =>
      quotePrice(
        catFor(3),
        plan({ per_person_pricing_enabled: true, per_person_rate_minor: "4000000" }),
        settings,
        stay({ adults: 3 }),
      ),
    ),
    "rate_unavailable",
  );
});
