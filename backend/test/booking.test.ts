import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp, type BuiltApp } from "../src/app.js";
import type { AuthMail } from "../src/auth.js";
import { addDays, todayUtc } from "../src/booking.js";
import { runMigrations } from "../src/db/index.js";

/**
 * Booking integration tests on a disposable PostgreSQL 18 cluster, synthetic
 * data only. Covers pricing, availability, holds, creation, idempotency,
 * authorization, guest cancellation, concurrency, and email outbox intents.
 */

const ORIGIN = "https://app.siwa.test";
const PW = "Synthetic-Password-123!";
const ROOT = "/tmp/siwa-booking-test-runtime";
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 55442;
let BIN =
  process.env.TEST_PG_BIN ??
  join(homedir(), "workspace/siwa-palace-audit/phase1c4a10b-runtime-18.7/prefix/bin");

let built: BuiltApp;
let noCaptcha: BuiltApp;
const mails: AuthMail[] = [];
let pgStarted = false;
let ipCounter = 0;
let captchaCounter = 0;

const day = (offset: number) => addDays(todayUtc(), offset);
const nextIp = () => `10.9.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`;
const captcha = () => `valid-${++captchaCounter}`;

function asPgUser(bin: string, args: string[]): void {
  if (process.getuid?.() === 0) {
    execFileSync(
      "runuser",
      [
        "-u",
        "nobody",
        "--",
        "env",
        "HOME=/tmp",
        `LD_LIBRARY_PATH=${join(BIN, "..", "lib")}`,
        join(BIN, bin),
        ...args,
      ],
      { stdio: "pipe" },
    );
  } else {
    execFileSync(join(BIN, bin), args, { stdio: "pipe" });
  }
}

before(async () => {
  let databaseUrl = process.env.TEST_BOOKING_DATABASE_URL;
  if (!databaseUrl) {
    assert.ok(
      existsSync(join(BIN, "initdb")),
      `PostgreSQL binaries not found in ${BIN}; set TEST_PG_BIN or TEST_BOOKING_DATABASE_URL`,
    );
    if (process.getuid?.() === 0 && BIN.startsWith(homedir())) {
      const copied = "/tmp/siwa-backend-pgprefix";
      if (!existsSync(join(copied, "bin", "initdb"))) {
        rmSync(copied, { recursive: true, force: true });
        execFileSync("cp", ["-a", join(BIN, ".."), copied]);
        execFileSync("chown", ["-R", "nobody:nogroup", copied]);
      }
      BIN = join(copied, "bin");
    }
    rmSync(ROOT, { recursive: true, force: true });
    mkdirSync(SOCK, { recursive: true });
    if (process.getuid?.() === 0) execFileSync("chown", ["-R", "nobody:nogroup", ROOT]);
    asPgUser("initdb", ["-D", DATA, "-U", "postgres", "--auth=trust"]);
    asPgUser("pg_ctl", [
      "-D",
      DATA,
      "-l",
      join(ROOT, "pg.log"),
      "-o",
      `-k ${SOCK} -p ${PORT} -c listen_addresses=''`,
      "start",
    ]);
    pgStarted = true;
    asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_booking_test"]);
    databaseUrl = `postgresql://postgres@/siwa_booking_test?host=${SOCK}&port=${PORT}`;
  }
  const config = {
    databaseUrl,
    authSecret: "synthetic-test-secret-at-least-32-characters",
    appOrigin: ORIGIN,
    host: "127.0.0.1",
    port: 3001,
    nodeEnv: "test",
    secureCookies: true,
    storageRoot: "/tmp/siwa-booking-test-storage",
  };
  built = buildApp(config, {
    mailer: async (mail) => {
      mails.push(mail);
    },
    captchaVerifier: async (token) => token.startsWith("valid-"),
  });
  const first = await runMigrations(built.pool);
  assert.ok(first.applied.includes("0004_booking.sql"), `applied: ${first.applied}`);
  const second = await runMigrations(built.pool);
  assert.deepEqual(second.applied, []);
  noCaptcha = buildApp(config, { pool: built.pool, mailer: async () => undefined });

  // Synthetic inventory: cat-book has 2 sellable rooms (+ maintenance and
  // inactive rooms that must never be sold), cat-race/cat-today have 1 each.
  await built.pool.query(
    `UPDATE booking_settings SET tax_percent = 14, service_fee_minor = 1000, hold_minutes = 30`,
  );
  await built.pool.query(`UPDATE notification_settings SET staff_alert_email = 'alerts@siwa.test'`);
  await built.pool.query(
    `INSERT INTO room_categories (id, name, max_occupancy, active) VALUES
       ('cat-book', '{"en":"Double"}', 2, true),
       ('cat-race', '{"en":"Race"}', 2, true),
       ('cat-today', '{"en":"Today"}', 2, true),
       ('cat-off', '{"en":"Off"}', 2, false)`,
  );
  await built.pool.query(
    `INSERT INTO physical_rooms (id, category_id, label, status, active) VALUES
       ('room-b1', 'cat-book', 'B1', 'in_service', true),
       ('room-b2', 'cat-book', 'B2', 'in_service', true),
       ('room-maint', 'cat-book', 'BM', 'maintenance', true),
       ('room-off', 'cat-book', 'BO', 'in_service', false),
       ('room-r1', 'cat-race', 'R1', 'in_service', true),
       ('room-t1', 'cat-today', 'T1', 'in_service', true)`,
  );
  await built.pool.query(
    `INSERT INTO rate_plans
       (id, category_id, name, nightly_rate_minor, cancellation, payment,
        deposit_percent, min_nights, max_nights, seasonal_rates, active)
     VALUES
       ('plan-flex', 'cat-book', '{"en":"Flex"}', 100000, 'flexible', 'deposit', 25, 2, 10, $1, true),
       ('plan-nonref', 'cat-book', '{"en":"Saver"}', 80000, 'non_refundable', 'full_prepay', 0, 1, 10, '[]', true),
       ('plan-off', 'cat-book', '{"en":"Off"}', 50000, 'flexible', 'pay_at_property', 0, 1, 10, '[]', false),
       ('plan-race', 'cat-race', '{"en":"Race"}', 100000, 'flexible', 'pay_at_property', 0, 1, 10, '[]', true),
       ('plan-today', 'cat-today', '{"en":"Today"}', 100000, 'flexible', 'pay_at_property', 0, 1, 10, '[]', true)`,
    [JSON.stringify([{ start: day(31), end: day(33), nightlyRateMinor: 150000 }])],
  );
  // room-b2 closed for the quote window [day(30), day(33)).
  await built.pool.query(
    `INSERT INTO inventory_blocks (room_id, start_date, end_date, reason)
     VALUES ('room-b2', $1, $2, 'synthetic maintenance')`,
    [day(30), day(33)],
  );
});

after(async () => {
  await noCaptcha?.app.close();
  await built?.close();
  if (pgStarted) {
    const args = ["-D", DATA, "-m", "immediate", "stop"];
    if (process.getuid?.() === 0) {
      spawnSync(
        "runuser",
        [
          "-u",
          "nobody",
          "--",
          "env",
          "HOME=/tmp",
          `LD_LIBRARY_PATH=${join(BIN, "..", "lib")}`,
          join(BIN, "pg_ctl"),
          ...args,
        ],
        { stdio: "pipe" },
      );
    } else {
      spawnSync(join(BIN, "pg_ctl"), args, { stdio: "pipe" });
    }
  }
});

async function req(
  method: string,
  url: string,
  opts: {
    cookie?: string;
    body?: unknown;
    origin?: string | null;
    ip?: string;
    app?: BuiltApp;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await (opts.app ?? built).app.inject({
    method: method as never,
    url,
    headers,
    payload: opts.body as never,
    remoteAddress: opts.ip ?? "127.0.0.1",
  });
  const setCookie = res.headers["set-cookie"];
  const cookieList = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test response shape varies by endpoint
  let json: any = null;
  try {
    json = res.json();
  } catch {
    /* non-JSON */
  }
  return {
    status: res.statusCode,
    json,
    cookies: cookieList.map((c) => String(c).split(";")[0]).join("; "),
  };
}

async function signupVerified(email: string): Promise<string> {
  let r = await req("POST", "/api/auth/sign-up/email", {
    body: { email, password: PW, name: "Synthetic" },
  });
  assert.equal(r.status, 200, `signup ${email}`);
  const mail = [...mails].reverse().find((m) => m.kind === "verify-email" && m.to === email);
  assert.ok(mail, `verification mail for ${email}`);
  const url = new URL(mail.url);
  r = await req("GET", url.pathname + url.search, { origin: null });
  assert.ok([200, 302].includes(r.status));
  r = await req("POST", "/api/auth/sign-in/email", { body: { email, password: PW } });
  assert.equal(r.status, 200, `signin ${email}`);
  return r.cookies;
}

const stay = (offset: number, nights: number, overrides: Record<string, unknown> = {}) => ({
  categoryId: "cat-book",
  ratePlanId: "plan-flex",
  checkIn: day(offset),
  checkOut: day(offset + nights),
  rooms: 1,
  adults: 2,
  children: 0,
  ...overrides,
});

const guest = (email: string) => ({
  name: "Synthetic Guest",
  email,
  phone: "+201000000000",
  country: "EG",
  arrivalTime: "15:00",
  requests: "",
});

test("quote prices from DB rows and availability counts blocks", async () => {
  // Seasonal nights day(31), day(32) at 150000; day(30) at 100000.
  let r = await req("POST", "/api/public/quote", { body: stay(30, 3) });
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.json.price.nightly.map((n: { rateMinor: number }) => n.rateMinor),
    [100000, 150000, 150000],
  );
  assert.equal(r.json.price.subtotalMinor, 400000);
  assert.equal(r.json.price.taxMinor, 56000);
  assert.equal(r.json.price.feesMinor, 1000);
  assert.equal(r.json.price.totalMinor, 457000);
  assert.equal(r.json.price.depositMinor, Math.round(457000 * 0.25));
  assert.equal(r.json.availableRooms, 1, "2 sellable minus 1 blocked");
  assert.equal(r.json.canBook, true);
  assert.equal(r.json.holdMinutes, 30);

  r = await req("POST", "/api/public/quote", { body: stay(30, 3, { rooms: 2 }) });
  assert.equal(r.json.canBook, false);

  r = await req(
    "GET",
    `/api/public/availability?from=${day(30)}&to=${day(33)}&categoryId=cat-book`,
    {
      origin: null,
    },
  );
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.json.availability[0].nights.map((n: { availableRooms: number }) => n.availableRooms),
    [1, 1, 1],
  );
  r = await req("GET", `/api/public/availability?from=${day(30)}&to=${day(30)}`, { origin: null });
  assert.equal(r.status, 400);
  r = await req("GET", `/api/public/availability?from=${day(0)}&to=${day(200)}`, { origin: null });
  assert.equal(r.status, 400, "range is capped");

  // Validation and unavailable projections.
  r = await req("POST", "/api/public/quote", { body: stay(30, 1) });
  assert.equal(r.json.error, "stay_length");
  r = await req("POST", "/api/public/quote", { body: stay(30, 3, { adults: 3 }) });
  assert.equal(r.json.error, "occupancy");
  r = await req("POST", "/api/public/quote", {
    body: stay(-1, 3),
  });
  assert.equal(r.json.error, "invalid_dates");
  r = await req("POST", "/api/public/quote", { body: stay(30, 3, { ratePlanId: "plan-off" }) });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "rate_unavailable");
  r = await req("POST", "/api/public/quote", { body: stay(30, 3, { categoryId: "cat-off" }) });
  assert.equal(r.json.error, "category_unavailable");
  r = await req("POST", "/api/public/quote", {
    body: { ...stay(30, 3), price: { totalMinor: 1 } },
  });
  assert.equal(r.status, 400, "client price injection rejected");
});

test("holds block inventory, replay idempotently, and release", async () => {
  const body = {
    ...stay(40, 3, { rooms: 2 }),
    clientRequestId: randomUUID(),
    guestEmail: "hold@siwa.test",
    captchaToken: captcha(),
  };
  let r = await req("POST", "/api/public/holds", { body, ip: nextIp() });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const holdId = r.json.holdId;
  const holdToken = r.json.holdToken;
  assert.ok(holdId && holdToken);
  assert.ok(new Date(r.json.expiresAt).getTime() > Date.now());

  // Stored token is hashed only.
  const stored = await built.pool.query(`SELECT token_hash FROM inventory_holds WHERE id = $1`, [
    holdId,
  ]);
  assert.match(stored.rows[0].token_hash, /^[0-9a-f]{64}$/);
  assert.notEqual(stored.rows[0].token_hash, holdToken);

  r = await req("POST", "/api/public/quote", { body: stay(40, 3) });
  assert.equal(r.json.availableRooms, 0, "hold consumes both rooms");

  // A second hold for the same window is sold out.
  r = await req("POST", "/api/public/holds", {
    body: {
      ...stay(40, 3),
      clientRequestId: randomUUID(),
      guestEmail: "hold2@siwa.test",
      captchaToken: captcha(),
    },
    ip: nextIp(),
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "sold_out");

  // Idempotent replay returns the same hold and token without captcha.
  r = await req("POST", "/api/public/holds", {
    body: { ...body, captchaToken: undefined },
    ip: nextIp(),
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.replay, true);
  assert.equal(r.json.holdId, holdId);
  assert.equal(r.json.holdToken, holdToken);

  // Same key, different payload: conflict, no leak.
  r = await req("POST", "/api/public/holds", {
    body: { ...body, rooms: 1, captchaToken: captcha() },
    ip: nextIp(),
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "idempotency_conflict");

  // Release requires the token and is idempotent.
  r = await req("POST", `/api/public/holds/${holdId}/release`, { body: { holdToken: "wrong" } });
  assert.equal(r.status, 403);
  r = await req("POST", `/api/public/holds/${holdId}/release`, { body: { holdToken } });
  assert.equal(r.status, 200);
  assert.equal(r.json.status, "released");
  r = await req("POST", `/api/public/holds/${holdId}/release`, { body: { holdToken } });
  assert.equal(r.status, 200);
  r = await req("POST", "/api/public/quote", { body: stay(40, 3) });
  assert.equal(r.json.availableRooms, 2, "release frees inventory");
});

test("hold conversion freezes price and creates reservation transactionally", async () => {
  const holdBody = {
    ...stay(50, 3),
    clientRequestId: randomUUID(),
    guestEmail: "convert@siwa.test",
    captchaToken: captcha(),
  };
  let r = await req("POST", "/api/public/holds", { body: holdBody, ip: nextIp() });
  assert.equal(r.status, 201);
  const { holdId, holdToken } = r.json;
  const heldTotal = r.json.price.totalMinor;

  // Rate changes during the hold do not change the held price.
  await built.pool.query(
    `UPDATE rate_plans SET nightly_rate_minor = 120000 WHERE id = 'plan-flex'`,
  );
  try {
    const createBody = {
      ...stay(50, 3),
      clientRequestId: randomUUID(),
      guest: guest("convert@siwa.test"),
      holdId,
      holdToken,
    };
    // Mismatched guest email cannot consume the hold.
    r = await req("POST", "/api/public/reservations", {
      body: { ...createBody, clientRequestId: randomUUID(), guest: guest("other@siwa.test") },
      ip: nextIp(),
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "hold_mismatch");

    r = await req("POST", "/api/public/reservations", { body: createBody, ip: nextIp() });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.match(r.json.reference, /^SP-[A-Z0-9]{6}$/);
    assert.equal(r.json.status, "pending");
    assert.equal(r.json.price.totalMinor, heldTotal);
    const reference = r.json.reference;
    const reservationId = r.json.id;

    const holdRow = await built.pool.query(
      `SELECT status, reservation_id FROM inventory_holds WHERE id = $1`,
      [holdId],
    );
    assert.equal(holdRow.rows[0].status, "consumed");
    assert.equal(holdRow.rows[0].reservation_id, reservationId);

    // Replay: same payload, same reference, no second reservation or email.
    r = await req("POST", "/api/public/reservations", { body: createBody, ip: nextIp() });
    assert.equal(r.status, 200);
    assert.equal(r.json.replay, true);
    assert.equal(r.json.reference, reference);
    // Same key with a different payload conflicts.
    r = await req("POST", "/api/public/reservations", {
      body: { ...createBody, guest: { ...guest("convert@siwa.test"), name: "Changed" } },
      ip: nextIp(),
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "idempotency_conflict");

    // Outbox intents and audit committed with the reservation.
    const outbox = await built.pool.query(
      `SELECT kind, to_email FROM email_outbox WHERE reservation_id = $1 ORDER BY kind`,
      [reservationId],
    );
    assert.deepEqual(
      outbox.rows.map((row: { kind: string }) => row.kind),
      ["request_received", "staff_new_booking"],
    );
    assert.equal(outbox.rows[1].to_email, "alerts@siwa.test");
    const auditRows = await built.pool.query(
      `SELECT action FROM audit_events WHERE subject_id = $1 AND action = 'reservation.created'`,
      [reservationId],
    );
    assert.equal(auditRows.rows.length, 1);

    // Guest lookup is guest-safe and cancellable.
    r = await req("POST", "/api/public/reservations/lookup", {
      body: { reference, email: "convert@siwa.test" },
      ip: nextIp(),
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.cancellable, true);
    assert.equal(r.json.reservation.notes, undefined);
    assert.equal(r.json.reservation.assigned_to, undefined);
    r = await req("POST", "/api/public/reservations/lookup", {
      body: { reference, email: "wrong@siwa.test" },
      ip: nextIp(),
    });
    assert.equal(r.status, 404);
  } finally {
    await built.pool.query(
      `UPDATE rate_plans SET nightly_rate_minor = 100000 WHERE id = 'plan-flex'`,
    );
  }
});

test("direct creation: captcha fail-closed, single-use, honeypot, sold out", async () => {
  const body = {
    ...stay(60, 2, { rooms: 2 }),
    clientRequestId: randomUUID(),
    guest: guest("direct@siwa.test"),
    captchaToken: captcha(),
  };
  // No verifier configured: refused, nothing created.
  let r = await req("POST", "/api/public/reservations", { body, ip: nextIp(), app: noCaptcha });
  assert.equal(r.status, 503);
  assert.equal(r.json.error, "captcha_not_configured");
  // Bad captcha.
  r = await req("POST", "/api/public/reservations", {
    body: { ...body, captchaToken: "bad" },
    ip: nextIp(),
  });
  assert.equal(r.status, 403);
  // Honeypot and injected status/source/room are rejected by strict schema.
  r = await req("POST", "/api/public/reservations", {
    body: { ...body, website: "spam" },
    ip: nextIp(),
  });
  assert.equal(r.status, 400);
  r = await req("POST", "/api/public/reservations", {
    body: { ...body, status: "confirmed", roomId: "room-b1" },
    ip: nextIp(),
  });
  assert.equal(r.status, 400);

  const usedToken = body.captchaToken;
  r = await req("POST", "/api/public/reservations", { body, ip: nextIp() });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const reference = r.json.reference;

  // Captcha tokens are single-use.
  r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(65, 2),
      clientRequestId: randomUUID(),
      guest: guest("direct2@siwa.test"),
      captchaToken: usedToken,
    },
    ip: nextIp(),
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "captcha_reused");

  // Both rooms sold for the window.
  r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(60, 2),
      clientRequestId: randomUUID(),
      guest: guest("direct3@siwa.test"),
      captchaToken: captcha(),
    },
    ip: nextIp(),
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "sold_out");

  // Guest cancel frees the rooms and is idempotent.
  r = await req("POST", "/api/public/reservations/cancel", {
    body: { reference, email: "direct@siwa.test" },
    ip: nextIp(),
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.reservation.status, "cancelled");
  assert.equal(r.json.alreadyCancelled, false);
  r = await req("POST", "/api/public/reservations/cancel", {
    body: { reference, email: "direct@siwa.test" },
    ip: nextIp(),
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.alreadyCancelled, true);
  r = await req("POST", "/api/public/quote", { body: stay(60, 2) });
  assert.equal(r.json.availableRooms, 2);
  const outbox = await built.pool.query(
    `SELECT kind FROM email_outbox WHERE dedupe_key LIKE '%:cancelled' AND to_email = 'direct@siwa.test'`,
  );
  assert.equal(outbox.rows.length, 1, "one cancelled intent despite cancel replay");
});

test("concurrent creations cannot oversell the last room", async () => {
  const make = (email: string) =>
    req("POST", "/api/public/reservations", {
      body: {
        categoryId: "cat-race",
        ratePlanId: "plan-race",
        checkIn: day(70),
        checkOut: day(72),
        rooms: 1,
        adults: 2,
        children: 0,
        clientRequestId: randomUUID(),
        guest: guest(email),
        captchaToken: captcha(),
      },
      ip: nextIp(),
    });
  const [a, b] = await Promise.all([make("race-a@siwa.test"), make("race-b@siwa.test")]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  const loser = a.status === 409 ? a : b;
  assert.equal(loser.json.error, "sold_out");
  const count = await built.pool.query(
    `SELECT count(*)::int AS n FROM reservations
      WHERE category_id = 'cat-race' AND status IN ('pending', 'awaiting_payment', 'confirmed')`,
  );
  assert.equal(count.rows[0].n, 1);
});

test("guest cancel rules: non-refundable and check-in day are refused", async () => {
  let r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(80, 2, { ratePlanId: "plan-nonref" }),
      clientRequestId: randomUUID(),
      guest: guest("nonref@siwa.test"),
      captchaToken: captcha(),
    },
    ip: nextIp(),
  });
  assert.equal(r.status, 201);
  const nonrefRef = r.json.reference;
  r = await req("POST", "/api/public/reservations/cancel", {
    body: { reference: nonrefRef, email: "nonref@siwa.test" },
    ip: nextIp(),
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "not_cancellable");

  r = await req("POST", "/api/public/reservations", {
    body: {
      categoryId: "cat-today",
      ratePlanId: "plan-today",
      checkIn: day(0),
      checkOut: day(2),
      rooms: 1,
      adults: 1,
      children: 0,
      clientRequestId: randomUUID(),
      guest: guest("today@siwa.test"),
      captchaToken: captcha(),
    },
    ip: nextIp(),
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  r = await req("POST", "/api/public/reservations/cancel", {
    body: { reference: r.json.reference, email: "today@siwa.test" },
    ip: nextIp(),
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "not_cancellable");
});

test("staff creation requires verified staff role; room assignment guarded", async () => {
  const body = {
    ...stay(90, 2),
    clientRequestId: randomUUID(),
    guest: guest("walkin@siwa.test"),
    roomId: "room-b1",
    status: "confirmed",
    sourceChannel: "walk_in",
    notes: "Synthetic walk-in",
  };
  let r = await req("POST", "/api/admin/reservations", { body });
  assert.equal(r.status, 401);

  const guestCookie = await signupVerified("plain-guest@siwa.test");
  r = await req("POST", "/api/admin/reservations", { body, cookie: guestCookie });
  assert.equal(r.status, 403);

  const staffCookie = await signupVerified("booking-staff@siwa.test");
  const staffRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'booking-staff@siwa.test'`,
  );
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')`, [
    staffRow.rows[0].id,
  ]);
  r = await req("POST", "/api/admin/reservations", { body, cookie: staffCookie });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.status, "confirmed");
  const row = await built.pool.query(
    `SELECT source, room_id, assigned_to, notes, guest_user_id FROM reservations WHERE id = $1`,
    [r.json.id],
  );
  assert.equal(row.rows[0].source, "staff");
  assert.equal(row.rows[0].room_id, "room-b1");
  assert.equal(row.rows[0].assigned_to, staffRow.rows[0].id);
  assert.match(row.rows[0].notes, /\[walk-in\]/);
  assert.equal(row.rows[0].guest_user_id, null);

  // Same room, overlapping dates: refused even though another room is free.
  r = await req("POST", "/api/admin/reservations", {
    body: { ...body, clientRequestId: randomUUID(), guest: guest("walkin2@siwa.test") },
    cookie: staffCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "room_unavailable");

  // Maintenance room cannot be assigned.
  r = await req("POST", "/api/admin/reservations", {
    body: {
      ...body,
      clientRequestId: randomUUID(),
      guest: guest("walkin3@siwa.test"),
      roomId: "room-maint",
      checkIn: day(95),
      checkOut: day(97),
    },
    cookie: staffCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "room_unavailable");

  // Staff status transitions enqueue guest intents; same-status is a no-op.
  const pending = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(120, 2),
      clientRequestId: randomUUID(),
      guest: guest("confirm-me@siwa.test"),
      captchaToken: captcha(),
    },
    ip: nextIp(),
  });
  assert.equal(pending.status, 201);
  r = await req("PATCH", `/api/admin/reservations/${pending.json.id}/status`, {
    body: { status: "confirmed" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 200);
  r = await req("PATCH", `/api/admin/reservations/${pending.json.id}/status`, {
    body: { status: "confirmed" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.replay, true);
  const confirmed = await built.pool.query(
    `SELECT count(*)::int AS n FROM email_outbox WHERE reservation_id = $1 AND kind = 'confirmed'`,
    [pending.json.id],
  );
  assert.equal(confirmed.rows[0].n, 1);

  const rejected = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(130, 2),
      clientRequestId: randomUUID(),
      guest: guest("reject-me@siwa.test"),
      captchaToken: captcha(),
    },
    ip: nextIp(),
  });
  r = await req("PATCH", `/api/admin/reservations/${rejected.json.id}/status`, {
    body: { status: "cancelled" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 200);
  const rejectedMail = await built.pool.query(
    `SELECT kind FROM email_outbox WHERE reservation_id = $1 AND dedupe_key LIKE '%:cancelled'`,
    [rejected.json.id],
  );
  assert.equal(rejectedMail.rows[0].kind, "rejected");
});

test("expired holds free inventory and cannot convert", async () => {
  const body = {
    ...stay(100, 2, { rooms: 2 }),
    clientRequestId: randomUUID(),
    guestEmail: "expiry@siwa.test",
    captchaToken: captcha(),
  };
  let r = await req("POST", "/api/public/holds", { body, ip: nextIp() });
  assert.equal(r.status, 201);
  const { holdId, holdToken } = r.json;
  await built.pool.query(
    `UPDATE inventory_holds SET expires_at = now() - interval '1 minute' WHERE id = $1`,
    [holdId],
  );
  r = await req("POST", "/api/public/quote", { body: stay(100, 2) });
  assert.equal(r.json.availableRooms, 2, "expired hold does not block");
  r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(100, 2, { rooms: 2 }),
      clientRequestId: randomUUID(),
      guest: guest("expiry@siwa.test"),
      holdId,
      holdToken,
    },
    ip: nextIp(),
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "hold_no_longer_active");
  r = await req("POST", "/api/public/holds", {
    body: { ...body, captchaToken: undefined },
    ip: nextIp(),
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "hold_no_longer_active");
});

test("website booking links the server session user only", async () => {
  const cookie = await signupVerified("linked@siwa.test");
  let r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(110, 2),
      clientRequestId: randomUUID(),
      guest: guest("linked@siwa.test"),
      captchaToken: captcha(),
    },
    ip: nextIp(),
    cookie,
  });
  assert.equal(r.status, 201);
  const me = await req("GET", "/api/me", { cookie, origin: null });
  const row = await built.pool.query(`SELECT guest_user_id FROM reservations WHERE id = $1`, [
    r.json.id,
  ]);
  assert.equal(row.rows[0].guest_user_id, me.json.user.id);
  r = await req("GET", "/api/me/reservations", { cookie, origin: null });
  assert.equal(r.json.reservations.length, 1);

  // Anonymous booking under the same email is not linked to the account.
  r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(115, 2),
      clientRequestId: randomUUID(),
      guest: guest("linked@siwa.test"),
      captchaToken: captcha(),
    },
    ip: nextIp(),
  });
  assert.equal(r.status, 201);
  const anon = await built.pool.query(`SELECT guest_user_id FROM reservations WHERE id = $1`, [
    r.json.id,
  ]);
  assert.equal(anon.rows[0].guest_user_id, null);
});

test("creation rate limit per IP is enforced", async () => {
  const ip = nextIp();
  for (let i = 0; i < 5; i++) {
    const r = await req("POST", "/api/public/reservations", {
      body: {
        ...stay(140, 2, { categoryId: "cat-missing" }),
        clientRequestId: randomUUID(),
        guest: guest(`ratelimit-${i}@siwa.test`),
        captchaToken: captcha(),
      },
      ip,
    });
    assert.equal(r.status, 409, `attempt ${i}`);
  }
  const r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(140, 2, { categoryId: "cat-missing" }),
      clientRequestId: randomUUID(),
      guest: guest("ratelimit-6@siwa.test"),
      captchaToken: captcha(),
    },
    ip,
  });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, "rate_limited");
});
