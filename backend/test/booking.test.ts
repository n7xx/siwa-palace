import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp, type BuiltApp } from "../src/app.js";
import type { AuthMail } from "../src/auth.js";
import {
  addDays,
  categoryAvailability,
  expireAwaitingPaymentReservations,
  todayUtc,
} from "../src/booking.js";
import { runMigrations } from "../src/db/index.js";
import { consumeRateLimit } from "../src/identity.js";
import { signManageToken } from "../src/manage-link.js";

/**
 * Booking integration tests on a disposable PostgreSQL 18 cluster, synthetic
 * data only. Covers pricing, availability, holds, creation, idempotency,
 * authorization, guest change requests, concurrency, and email outbox intents.
 */

const ORIGIN = "https://app.siwa.test";
const PW = "Synthetic-Password-123!";
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-booking-test-runtime-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 20000 + (process.pid % 40000);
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
      const copied = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-backend-pgprefix`;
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
    appEnv: "development" as const,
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
  rmSync(ROOT, { recursive: true, force: true });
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
    anonymous?: boolean;
  } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  let cookie = opts.cookie;
  // Website holds/reservations require a verified account whose email
  // matches the guest. Tests get that account automatically unless they
  // explicitly exercise the anonymous rejection.
  if (
    !cookie &&
    !opts.anonymous &&
    (url === "/api/public/holds" || url === "/api/public/reservations")
  ) {
    const body = opts.body as { guestEmail?: unknown; guest?: { email?: unknown } } | undefined;
    const email =
      typeof body?.guestEmail === "string"
        ? body.guestEmail
        : typeof body?.guest?.email === "string"
          ? body.guest.email
          : null;
    if (email) cookie = await verifiedCookie(email);
  }
  if (cookie) headers.cookie = cookie;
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

const verifiedCookies = new Map<string, Promise<string>>();
function verifiedCookie(email: string): Promise<string> {
  let pending = verifiedCookies.get(email);
  if (!pending) {
    pending = signupVerified(email);
    verifiedCookies.set(email, pending);
  }
  return pending;
}

async function signupVerified(email: string): Promise<string> {
  let r = await req("POST", "/api/auth/sign-up/email", {
    body: { email, password: PW, name: "Synthetic" },
    ip: nextIp(),
  });
  if (r.status === 422) {
    // Account already created by an earlier auto-authenticated booking.
    r = await req("POST", "/api/auth/sign-in/email", {
      body: { email, password: PW },
      ip: nextIp(),
    });
    assert.equal(r.status, 200, `signin existing ${email}`);
    return r.cookies;
  }
  assert.equal(r.status, 200, `signup ${email}`);
  const mail = [...mails].reverse().find((m) => m.kind === "verify-email" && m.to === email);
  assert.ok(mail, `verification mail for ${email}`);
  const url = new URL(mail.url);
  r = await req("GET", url.pathname + url.search, { origin: null });
  assert.ok([200, 302].includes(r.status));
  r = await req("POST", "/api/auth/sign-in/email", {
    body: { email, password: PW },
    ip: nextIp(),
  });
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
  assert.equal(r.status, 200, "ranges beyond the old 92-night cap are served");
  r = await req("GET", `/api/public/availability?from=${day(0)}&to=${day(367)}`, { origin: null });
  assert.equal(r.status, 400, "range is capped at 366 nights");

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

test("test data (is_test) is hidden publicly and refused by public booking", async () => {
  // Ordinary names on purpose: the flag, not the name heuristic, must hide
  // and refuse these rows (Instinct #2).
  await built.pool.query(
    `INSERT INTO room_categories (id, name, max_occupancy, active, is_test) VALUES
       ('cat-testdata', '{"en":"Garden Suite"}', 2, true, true),
       ('cat-convert', '{"en":"Palm Suite"}', 2, true, false)`,
  );
  await built.pool.query(
    `INSERT INTO physical_rooms (id, category_id, label, status, active) VALUES
       ('room-testdata', 'cat-testdata', 'TD1', 'in_service', true),
       ('room-convert', 'cat-convert', 'CV1', 'in_service', true)`,
  );
  await built.pool.query(
    `INSERT INTO rate_plans
       (id, category_id, name, nightly_rate_minor, cancellation, payment,
        deposit_percent, min_nights, max_nights, seasonal_rates, active, is_test)
     VALUES
       ('plan-testdata', 'cat-testdata', '{"en":"Flexible"}', 100000, 'flexible',
        'pay_at_property', 0, 1, 10, '[]', true, false),
       ('plan-testflag', 'cat-book', '{"en":"Flexible Plus"}', 90000, 'flexible',
        'pay_at_property', 0, 1, 10, '[]', true, true),
       ('plan-convert', 'cat-convert', '{"en":"Flexible"}', 100000, 'flexible',
        'pay_at_property', 0, 1, 10, '[]', true, false)`,
  );
  // Migration backfill: rows the old name heuristic hid become flagged,
  // whole-word only, so "Latest suite" stays public.
  await built.pool.query(
    `INSERT INTO room_categories (id, name, max_occupancy, active, is_test) VALUES
       ('cat-heuristic', '{"en":"Test room"}', 2, true, false),
       ('cat-latest', '{"en":"Latest suite"}', 2, true, false)`,
  );
  await built.pool.query(
    `INSERT INTO rate_plans
       (id, category_id, name, nightly_rate_minor, active, is_test)
     VALUES ('plan-heuristic', 'cat-latest', '{"en":"Flexible (sample)"}', 100000, true, false)`,
  );
  await built.pool.query(
    readFileSync(new URL("../migrations/0032_test_data_flag.sql", import.meta.url), "utf8"),
  );
  const backfilled = await built.pool.query(
    `SELECT id, is_test FROM room_categories WHERE id IN ('cat-heuristic', 'cat-latest')
     UNION ALL SELECT id, is_test FROM rate_plans WHERE id = 'plan-heuristic'`,
  );
  const flag = new Map(backfilled.rows.map((row) => [row.id, row.is_test]));
  assert.equal(flag.get("cat-heuristic"), true);
  assert.equal(flag.get("plan-heuristic"), true);
  assert.equal(flag.get("cat-latest"), false);
  await built.pool.query(`DELETE FROM rate_plans WHERE id = 'plan-heuristic'`);
  await built.pool.query(`DELETE FROM room_categories WHERE id IN ('cat-heuristic', 'cat-latest')`);
  try {
    // Public rooms projection excludes the test category and test plan.
    let r = await req("GET", "/api/public/rooms", { origin: null });
    assert.equal(r.status, 200);
    const publicIds = r.json.categories.map((c: { id: string }) => c.id);
    assert.ok(!publicIds.includes("cat-testdata"), "test category stays out of /public/rooms");
    const book = r.json.categories.find((c: { id: string }) => c.id === "cat-book");
    assert.ok(
      !book.ratePlans.some((plan: { id: string }) => plan.id === "plan-testflag"),
      "test plan stays out of /public/rooms",
    );

    // Public availability excludes it, named or in the all-categories read.
    r = await req(
      "GET",
      `/api/public/availability?from=${day(120)}&to=${day(122)}&categoryId=cat-testdata`,
      { origin: null },
    );
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.availability, []);
    r = await req("GET", `/api/public/availability?from=${day(120)}&to=${day(122)}`, {
      origin: null,
    });
    assert.ok(
      !r.json.availability.some(
        (entry: { categoryId: string }) => entry.categoryId === "cat-testdata",
      ),
    );

    // Quote, hold and direct booking refuse test category and test plan.
    const testStay = stay(120, 2, { categoryId: "cat-testdata", ratePlanId: "plan-testdata" });
    r = await req("POST", "/api/public/quote", { body: testStay });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "category_unavailable");
    r = await req("POST", "/api/public/quote", {
      body: stay(120, 2, { ratePlanId: "plan-testflag" }),
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "rate_unavailable");
    r = await req("POST", "/api/public/holds", {
      body: {
        ...testStay,
        clientRequestId: randomUUID(),
        guestEmail: "testdata@siwa.test",
        captchaToken: captcha(),
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "category_unavailable");
    r = await req("POST", "/api/public/reservations", {
      body: {
        ...testStay,
        clientRequestId: randomUUID(),
        guest: guest("testdata@siwa.test"),
        captchaToken: captcha(),
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "category_unavailable");

    // A hold created while public cannot convert after the category is
    // marked test.
    const convertStay = stay(120, 2, { categoryId: "cat-convert", ratePlanId: "plan-convert" });
    r = await req("POST", "/api/public/holds", {
      body: {
        ...convertStay,
        clientRequestId: randomUUID(),
        guestEmail: "convert-test@siwa.test",
        captchaToken: captcha(),
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const { holdId, holdToken } = r.json;
    await built.pool.query(`UPDATE room_categories SET is_test = true WHERE id = 'cat-convert'`);
    r = await req("POST", "/api/public/reservations", {
      body: {
        ...convertStay,
        clientRequestId: randomUUID(),
        guest: guest("convert-test@siwa.test"),
        holdId,
        holdToken,
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "category_unavailable");
    await built.pool.query(`UPDATE room_categories SET is_test = false WHERE id = 'cat-convert'`);
    r = await req("POST", `/api/public/holds/${holdId}/release`, { body: { holdToken } });
    assert.equal(r.status, 200);

    // Staff offline booking on test rows stays allowed for dashboard testing.
    const staffCookie = await signupVerified("testdata-staff@siwa.test");
    const staffRow = await built.pool.query(
      `SELECT id FROM "user" WHERE email = 'testdata-staff@siwa.test'`,
    );
    await built.pool.query(
      `INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')
       ON CONFLICT DO NOTHING`,
      [staffRow.rows[0].id],
    );
    r = await req("POST", "/api/admin/reservations", {
      body: {
        ...testStay,
        clientRequestId: randomUUID(),
        guest: guest("staff-test@siwa.test"),
        status: "pending",
        sourceChannel: "walk_in",
        notes: "Synthetic staff test booking",
      },
      cookie: staffCookie,
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
  } finally {
    await built.pool.query(
      `DELETE FROM reservations WHERE category_id IN ('cat-testdata', 'cat-convert')`,
    );
    await built.pool.query(
      `DELETE FROM inventory_holds WHERE category_id IN ('cat-testdata', 'cat-convert')`,
    );
    await built.pool.query(
      `DELETE FROM physical_rooms WHERE category_id IN ('cat-testdata', 'cat-convert')`,
    );
    await built.pool.query(
      `DELETE FROM rate_plans WHERE id IN ('plan-testdata', 'plan-testflag', 'plan-convert')`,
    );
    await built.pool.query(
      `DELETE FROM room_categories WHERE id IN ('cat-testdata', 'cat-convert')`,
    );
  }
});

test("availability is exact across the 365-night horizon", async () => {
  // Dedicated category: 3 sellable rooms, one room of bookings chained
  // across the first 150 nights (each stay respects the 60-night cap), so
  // availability after day 92 must still reflect the long occupation.
  const holdId = randomUUID();
  try {
    await built.pool.query(
      `INSERT INTO room_categories (id, name, max_occupancy, active)
       VALUES ('cat-horizon', '{"en":"Horizon"}', 2, true)`,
    );
    await built.pool.query(
      `INSERT INTO physical_rooms (id, category_id, label, status, active) VALUES
         ('room-h1', 'cat-horizon', 'H1', 'in_service', true),
         ('room-h2', 'cat-horizon', 'H2', 'in_service', true),
         ('room-h3', 'cat-horizon', 'H3', 'in_service', true),
         ('room-h-maint', 'cat-horizon', 'HM', 'maintenance', true)`,
    );
    await built.pool.query(
      `INSERT INTO rate_plans
         (id, category_id, name, nightly_rate_minor, cancellation, payment,
          deposit_percent, min_nights, max_nights, seasonal_rates, active)
       VALUES ('plan-horizon', 'cat-horizon', '{"en":"Flex"}', 100000, 'flexible',
               'pay_at_property', 0, 1, 60, '[]', true)`,
    );
    const reservation = (
      id: string,
      reference: string,
      from: number,
      to: number,
      roomId: string | null,
    ) =>
      built.pool.query(
        `INSERT INTO reservations (id, reference, category_id, room_id, rate_plan_id,
           check_in, check_out, nights, rooms, adults, guest_name, guest_email,
           status, price, rate_plan_snapshot)
         VALUES ($1, $2, 'cat-horizon', $3, 'plan-horizon', $4, $5, $6, 1, 2,
                 'Horizon Guest', 'horizon@siwa.test', 'confirmed', '{}', '{}')`,
        [id, reference, roomId, day(from), day(to), to - from],
      );
    await reservation("res-horizon-1", "SP-HZN001", 0, 60, null);
    await reservation("res-horizon-2", "SP-HZN002", 60, 120, null);
    await reservation("res-horizon-3", "SP-HZN003", 120, 150, null);
    // Assigned to room-h1 on night 130, which is also blocked that night:
    // the overlap correction must consume that room only once.
    await reservation("res-horizon-assigned", "SP-HZN004", 130, 131, "room-h1");
    await built.pool.query(
      `INSERT INTO inventory_blocks (room_id, start_date, end_date, reason) VALUES
         ('room-h2', $1, $2, 'synthetic block'),
         ('room-h1', $3, $4, 'synthetic overlap block')`,
      [day(110), day(111), day(130), day(131)],
    );
    const hold = (id: string, tokenChar: string, expires: string) =>
      built.pool.query(
        `INSERT INTO inventory_holds (id, category_id, rate_plan_id, check_in,
           check_out, nights, rooms, adults, guest_email, status, token_hash,
           client_request_id, request_fingerprint, price, rate_plan_snapshot,
           expires_at)
         VALUES ($1, 'cat-horizon', 'plan-horizon', $2, $3, 1, 1, 2,
                 'horizon@siwa.test', 'active', $4, $5, $6, '{}', '{}', $7)`,
        [id, day(100), day(101), tokenChar.repeat(64), randomUUID(), tokenChar.repeat(64), expires],
      );
    // Live hold on night 100 counts; the expired one on the same night
    // must not.
    await hold(holdId, "a", new Date(Date.now() + 30 * 60_000).toISOString());
    await hold(randomUUID(), "b", new Date(Date.now() - 30 * 60_000).toISOString());

    // Boundary: 366 nights accepted, 367 rejected as range_too_long.
    let r = await req(
      "GET",
      `/api/public/availability?from=${day(0)}&to=${day(366)}&categoryId=cat-horizon`,
      { origin: null },
    );
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const nights = r.json.availability[0].nights as Array<{
      date: string;
      availableRooms: number;
    }>;
    assert.equal(nights.length, 366);
    assert.equal(nights[0]?.date, day(0));
    assert.equal(nights[365]?.date, day(365));
    const at = (offset: number) => nights[offset]?.availableRooms;
    assert.equal(at(50), 2, "3 sellable minus the long booking");
    assert.equal(at(100), 1, "long booking plus live hold; expired hold ignored");
    assert.equal(at(101), 2, "hold released after its night");
    assert.equal(at(110), 1, "long booking plus blocked room");
    assert.equal(at(130), 1, "assigned reservation and its block consume one room");
    assert.equal(at(149), 2, "still reduced after day 92 until the booking ends");
    assert.equal(at(150), 3, "full inventory again after checkout");
    assert.equal(at(365), 3);

    r = await req(
      "GET",
      `/api/public/availability?from=${day(0)}&to=${day(367)}&categoryId=cat-horizon`,
      { origin: null },
    );
    assert.equal(r.status, 400);
    assert.equal(r.json.error, "invalid_availability_range");
    assert.deepEqual(r.json.fields, [{ path: "to", code: "range_too_long" }]);

    // All-categories read in one response: active categories only.
    r = await req("GET", `/api/public/availability?from=${day(100)}&to=${day(101)}`, {
      origin: null,
    });
    assert.equal(r.status, 200);
    const ids = r.json.availability.map((entry: { categoryId: string }) => entry.categoryId);
    assert.ok(ids.includes("cat-horizon") && ids.includes("cat-book"));
    assert.ok(!ids.includes("cat-off"), "inactive categories stay hidden");
    const horizon = r.json.availability.find(
      (entry: { categoryId: string }) => entry.categoryId === "cat-horizon",
    );
    assert.equal(horizon?.nights[0]?.availableRooms, 1);

    // Internal exclude options keep working for quote/hold/reschedule.
    const excludingHold = await categoryAvailability(
      built.pool,
      "cat-horizon",
      day(100),
      day(101),
      {
        excludeHoldId: holdId,
      },
    );
    assert.equal(excludingHold[0]?.availableRooms, 2);
    const excludingReservation = await categoryAvailability(
      built.pool,
      "cat-horizon",
      day(100),
      day(101),
      { excludeReservationId: "res-horizon-2" },
    );
    assert.equal(excludingReservation[0]?.availableRooms, 2);
  } finally {
    await built.pool.query(`DELETE FROM inventory_holds WHERE category_id = 'cat-horizon'`);
    await built.pool.query(`DELETE FROM inventory_blocks WHERE room_id IN ('room-h1', 'room-h2')`);
    await built.pool.query(`DELETE FROM reservations WHERE category_id = 'cat-horizon'`);
    await built.pool.query(`DELETE FROM physical_rooms WHERE category_id = 'cat-horizon'`);
    await built.pool.query(`DELETE FROM rate_plans WHERE category_id = 'cat-horizon'`);
    await built.pool.query(`DELETE FROM room_categories WHERE id = 'cat-horizon'`);
  }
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

    // Alternative proof: reference + last 4 digits of the booking phone
    // (+201000000000) views the booking with contact details masked and
    // cancellation withheld.
    r = await req("POST", "/api/public/reservations/lookup", {
      body: { reference, phoneLast4: "0000" },
      ip: nextIp(),
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.cancellable, false, "phone proof is view-only");
    assert.equal(r.json.reservation.guest_email, "c•••@siwa.test");
    assert.equal(r.json.reservation.guest_phone, "•••0000");
    const checkOut = r.json.reservation.check_out as string;
    r = await req("POST", "/api/public/reservations/lookup", {
      body: { reference, phoneLast4: "9999" },
      ip: nextIp(),
    });
    assert.equal(r.status, 404);
    // Exactly one proof, and phone never cancels.
    r = await req("POST", "/api/public/reservations/lookup", {
      body: { reference, email: "convert@siwa.test", phoneLast4: "0000" },
      ip: nextIp(),
    });
    assert.equal(r.status, 400);
    r = await req("POST", "/api/public/reservations/cancellation-request", {
      body: { reference, phoneLast4: "0000", clientRequestId: randomUUID() },
      ip: nextIp(),
    });
    assert.equal(r.status, 400, "phone proof never requests changes");

    // Signed confirmation-email link: full manage proof, forged fails
    // with the same generic 404 as a wrong email.
    const token = signManageToken(
      "synthetic-test-secret-at-least-32-characters",
      reference,
      checkOut,
    );
    assert.ok(token);
    r = await req("POST", "/api/public/reservations/lookup", {
      body: { reference, token },
      ip: nextIp(),
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.cancellable, true);
    assert.equal(r.json.reservation.guest_email, "convert@siwa.test");
    r = await req("POST", "/api/public/reservations/lookup", {
      body: { reference, token: `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}` },
      ip: nextIp(),
    });
    assert.equal(r.status, 404);
    // Date-change preview prices and checks availability without writing.
    // The booking's own category/plan may since have been marked test
    // inventory (the live Staging case): that hides them from public
    // sale, but must not strand an existing guest's date-change request.
    await built.pool.query(
      `UPDATE room_categories SET is_test = true WHERE id = 'cat-book';
       UPDATE rate_plans SET is_test = true WHERE id = 'plan-flex'`,
    );
    const beforePreview = await built.pool.query(
      `SELECT check_in::text AS check_in, check_out::text AS check_out, status
         FROM reservations WHERE reference = $1`,
      [reference],
    );
    r = await req("POST", "/api/public/reservations/date-change-preview", {
      body: {
        reference,
        token,
        checkIn: day(32),
        checkOut: day(35),
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.nights, 3);
    assert.equal(typeof r.json.available, "boolean");
    assert.equal(r.json.priceDifferenceMinor, r.json.newTotalMinor - r.json.oldTotalMinor);
    const preview = r.json;
    r = await req("POST", "/api/public/reservations/date-change-request", {
      body: {
        reference,
        token,
        checkIn: day(32),
        checkOut: day(35),
        clientRequestId: randomUUID(),
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.kind, "date_change");
    assert.equal(r.json.status, "pending");
    assert.equal(r.json.newTotalMinor, preview.newTotalMinor);
    // A different pending date change conflicts instead of overwriting.
    r = await req("POST", "/api/public/reservations/date-change-request", {
      body: {
        reference,
        token,
        checkIn: day(40),
        checkOut: day(42),
        clientRequestId: randomUUID(),
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "change_request_pending");
    // When pricing itself cannot be produced (here the plan minimum stay
    // rejects a one-night move), the guest can still ask management to
    // review the exact dates, as the unavailable copy promises. The
    // request records no invented new price.
    await built.pool.query(
      `UPDATE reservation_change_requests SET status = 'handled'
        WHERE reservation_id = $1 AND kind = 'date_change' AND status = 'pending'`,
      [reservationId],
    );
    r = await req("POST", "/api/public/reservations/date-change-preview", {
      body: { reference, token, checkIn: day(44), checkOut: day(45) },
      ip: nextIp(),
    });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, "stay_length");
    r = await req("POST", "/api/public/reservations/date-change-request", {
      body: {
        reference,
        token,
        checkIn: day(44),
        checkOut: day(45),
        clientRequestId: randomUUID(),
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.available, false);
    assert.equal(r.json.newTotalMinor, null);
    assert.equal(r.json.priceDifferenceMinor, null);
    assert.equal(r.json.requestedCheckIn, day(44));
    // Cancellation is a request too: booking stays untouched, repeat replays.
    const cancelRequestId = randomUUID();
    r = await req("POST", "/api/public/reservations/cancellation-request", {
      body: { reference, token, clientRequestId: cancelRequestId },
      ip: nextIp(),
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.equal(r.json.kind, "cancellation");
    assert.equal(r.json.replay, false);
    r = await req("POST", "/api/public/reservations/cancellation-request", {
      body: { reference, token, clientRequestId: randomUUID() },
      ip: nextIp(),
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.replay, true);
    const afterRequests = await built.pool.query(
      `SELECT check_in::text AS check_in, check_out::text AS check_out, status
         FROM reservations WHERE reference = $1`,
      [reference],
    );
    assert.deepEqual(afterRequests.rows[0], beforePreview.rows[0]);
    const inbox = await built.pool.query(
      `SELECT subject FROM contact_messages WHERE subject LIKE $1 ORDER BY created_at`,
      [`%${reference}%`],
    );
    assert.equal(inbox.rows.length, 3, "all requests land in the staff inbox");
  } finally {
    await built.pool.query(
      `UPDATE rate_plans SET nightly_rate_minor = 100000, is_test = false WHERE id = 'plan-flex';
       UPDATE room_categories SET is_test = false WHERE id = 'cat-book'`,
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

  // A guest cancellation request does not free the rooms by itself.
  r = await req("POST", "/api/public/reservations/cancellation-request", {
    body: { reference, email: "direct@siwa.test", clientRequestId: randomUUID() },
    ip: nextIp(),
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.reservationStatus, "pending");
  r = await req("POST", "/api/public/quote", { body: stay(60, 2) });
  assert.equal(r.json.availableRooms, 0, "rooms stay sold until management acts");
  const outbox = await built.pool.query(
    `SELECT kind FROM email_outbox WHERE dedupe_key LIKE '%:cancelled' AND to_email = 'direct@siwa.test'`,
  );
  assert.equal(outbox.rows.length, 0, "no cancelled email for a mere request");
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
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) => make(`race-${i}@siwa.test`)),
  );
  assert.equal(results.filter((r) => r.status === 201).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 9);
  assert.ok(results.filter((r) => r.status === 409).every((r) => r.json.error === "sold_out"));
  const count = await built.pool.query(
    `SELECT count(*)::int AS n FROM reservations
      WHERE category_id = 'cat-race' AND status IN ('pending', 'awaiting_payment', 'confirmed')`,
  );
  assert.equal(count.rows[0].n, 1);
});

test("guest change requests: non-refundable and check-in day may still ask management", async () => {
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
  r = await req("POST", "/api/public/reservations/cancellation-request", {
    body: { reference: nonrefRef, email: "nonref@siwa.test", clientRequestId: randomUUID() },
    ip: nextIp(),
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.status, "pending");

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
  r = await req("POST", "/api/public/reservations/cancellation-request", {
    body: { reference: r.json.reference, email: "today@siwa.test", clientRequestId: randomUUID() },
    ip: nextIp(),
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.status, "pending");
});

test("staff creation requires verified staff role; room assignment guarded", async () => {
  const body = {
    ...stay(90, 2),
    clientRequestId: randomUUID(),
    guest: guest("walkin@siwa.test"),
    roomId: "room-b1",
    status: "confirmed",
    sourceChannel: "walk_in",
    initialPayment: { amountMinor: 229000, method: "cash", note: "Paid in full" },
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
    `SELECT source, source_channel, room_id, assigned_to, notes, guest_user_id
       FROM reservations WHERE id = $1`,
    [r.json.id],
  );
  assert.equal(row.rows[0].source, "staff");
  assert.equal(row.rows[0].source_channel, "walk_in");
  assert.equal(row.rows[0].room_id, "room-b1");
  assert.equal(row.rows[0].assigned_to, staffRow.rows[0].id);
  assert.equal(row.rows[0].notes, "Synthetic walk-in");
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
  // plan-flex is a deposit plan: staff cannot confirm before the deposit
  // is settled, but the settled deposit confirms with the remainder due
  // at the property.
  r = await req("PATCH", `/api/admin/reservations/${pending.json.id}/status`, {
    body: { status: "confirmed" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "payment_required_before_confirmation");
  const priced = await built.pool.query(
    `SELECT (price->>'depositMinor')::bigint AS deposit,
            (price->>'totalMinor')::bigint AS total
       FROM reservations WHERE id = $1`,
    [pending.json.id],
  );
  await built.pool.query(
    `INSERT INTO payments (reservation_id, kind, amount_minor, currency, status,
                           base_amount_minor, exchange_rate)
     VALUES ($1, 'payment', $2, 'USD', 'succeeded', $2, 1)`,
    [pending.json.id, priced.rows[0].deposit],
  );
  assert.ok(Number(priced.rows[0].deposit) < Number(priced.rows[0].total));
  r = await req("PATCH", `/api/admin/reservations/${pending.json.id}/status`, {
    body: { status: "confirmed" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 200, "deposit paid, remainder due at the property");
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

test("offline channels share exact inventory, accounts, and duplicate guards", async () => {
  const staffCookie = await signupVerified("offline-staff@siwa.test");
  const staffRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'offline-staff@siwa.test'`,
  );
  await built.pool.query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')
     ON CONFLICT DO NOTHING`,
    [staffRow.rows[0].id],
  );

  // WhatsApp guest with no email: an incomplete deposit cannot start
  // confirmed, but the full required deposit can, with the remainder due
  // at the property. The entry records the deposit atomically, the exact
  // room is blocked, and the remaining balance stays in the same ledger.
  const whatsappBody = {
    ...stay(300, 2, { paymentChoice: "deposit" }),
    clientRequestId: randomUUID(),
    guest: {
      name: "WhatsApp Guest",
      email: "",
      phone: "+20 100 000 0000",
      country: "EG",
      arrivalTime: "",
      requests: "",
    },
    roomId: "room-b1",
    status: "confirmed",
    sourceChannel: "whatsapp",
    externalReference: "",
    commissionMinor: 0,
    initialPayment: { amountMinor: 57250, method: "bank_transfer", note: "Deposit" },
    notes: "Synthetic WhatsApp",
  };
  let r = await req("POST", "/api/admin/reservations", {
    body: {
      ...whatsappBody,
      clientRequestId: randomUUID(),
      initialPayment: { amountMinor: 57249, method: "bank_transfer", note: "Short deposit" },
    },
    cookie: staffCookie,
  });
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.equal(r.json.error, "payment_required_before_confirmation");
  r = await req("POST", "/api/admin/reservations", {
    body: whatsappBody,
    cookie: staffCookie,
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.status, "confirmed");
  assert.equal(r.json.sourceChannel, "whatsapp");
  assert.equal(r.json.email, "");
  assert.equal(r.json.paidMinor, 57250);
  assert.equal(r.json.balanceMinor, 171750);
  assert.deepEqual(r.json.roomLabels, ["B1"]);
  const whatsappRow = await built.pool.query(
    `SELECT guest_email, source_channel, external_reference, commission_minor,
            (price->>'depositMinor')::bigint AS deposit_minor
       FROM reservations WHERE id = $1`,
    [r.json.id],
  );
  assert.equal(whatsappRow.rows[0].guest_email, null);
  assert.equal(whatsappRow.rows[0].source_channel, "whatsapp");
  assert.equal(Number(whatsappRow.rows[0].deposit_minor), 57250);
  const whatsappPayments = await built.pool.query(
    `SELECT amount_minor, method, recorded_by, external_reference
       FROM payments WHERE reservation_id = $1`,
    [r.json.id],
  );
  assert.equal(whatsappPayments.rows.length, 1);
  assert.equal(Number(whatsappPayments.rows[0].amount_minor), 57250);
  assert.equal(whatsappPayments.rows[0].recorded_by, staffRow.rows[0].id);
  const guestOutbox = await built.pool.query(
    `SELECT count(*)::int AS n FROM email_outbox
      WHERE reservation_id = $1 AND kind = 'confirmed'`,
    [r.json.id],
  );
  assert.equal(guestOutbox.rows[0].n, 0, "no guest email is queued without an address");

  // Idempotent replay does not record the deposit twice.
  r = await req("POST", "/api/admin/reservations", {
    body: whatsappBody,
    cookie: staffCookie,
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.replay, true);
  assert.equal(r.json.paidMinor, 57250);

  // The same exact room cannot be sold again through another channel.
  r = await req("POST", "/api/admin/reservations", {
    body: {
      ...whatsappBody,
      clientRequestId: randomUUID(),
      status: "pending",
      sourceChannel: "messenger",
      initialPayment: null,
    },
    cookie: staffCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "room_unavailable");

  // OTA booking: external reference and commission are structured account
  // data, full payment closes the balance, and re-entering the same active
  // Booking.com reference is refused before it can double-book.
  const otaBody = {
    ...stay(310, 2, { paymentChoice: "full" }),
    clientRequestId: randomUUID(),
    guest: guest("ota-guest@siwa.test"),
    roomId: "room-b2",
    status: "confirmed",
    sourceChannel: "booking_com",
    externalReference: "BDC-123456",
    commissionMinor: 34350,
    initialPayment: { amountMinor: 229000, method: "other", note: "OTA virtual card" },
    notes: "",
  };
  // An external OTA stay also cannot be entered already confirmed while a
  // balance is outstanding, and its status button stays blocked on the
  // server until the balance reaches zero.
  r = await req("POST", "/api/admin/reservations", {
    body: {
      ...otaBody,
      clientRequestId: randomUUID(),
      checkIn: day(314),
      checkOut: day(316),
      externalReference: "BDC-UNPAID",
      initialPayment: { amountMinor: 57250, method: "other", note: "OTA deposit" },
    },
    cookie: staffCookie,
  });
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.equal(r.json.error, "payment_required_before_confirmation");
  const otaPending = await req("POST", "/api/admin/reservations", {
    body: {
      ...otaBody,
      clientRequestId: randomUUID(),
      checkIn: day(314),
      checkOut: day(316),
      status: "pending",
      externalReference: "BDC-UNPAID",
      initialPayment: { amountMinor: 57250, method: "other", note: "OTA deposit" },
    },
    cookie: staffCookie,
  });
  assert.equal(otaPending.status, 201, JSON.stringify(otaPending.json));
  assert.equal(otaPending.json.balanceMinor, 171750);
  r = await req("PATCH", `/api/admin/reservations/${otaPending.json.id}/status`, {
    body: { status: "confirmed" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.equal(r.json.error, "payment_required_before_confirmation");
  await built.pool.query(
    `INSERT INTO payments (reservation_id, kind, amount_minor, currency, status,
                           base_amount_minor, exchange_rate)
     VALUES ($1, 'payment', 171750, 'USD', 'succeeded', 171750, 1)`,
    [otaPending.json.id],
  );
  r = await req("PATCH", `/api/admin/reservations/${otaPending.json.id}/status`, {
    body: { status: "confirmed" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await req("POST", "/api/admin/reservations", { body: otaBody, cookie: staffCookie });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.sourceChannel, "booking_com");
  assert.equal(r.json.externalReference, "BDC-123456");
  assert.equal(r.json.commissionMinor, 34350);
  assert.equal(r.json.paidMinor, 229000);
  assert.equal(r.json.balanceMinor, 0);

  r = await req("POST", "/api/admin/reservations", {
    body: { ...otaBody, clientRequestId: randomUUID(), checkIn: day(320), checkOut: day(322) },
    cookie: staffCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "external_reference_duplicate");

  // OTA reference and a contact route are required for an easy, auditable entry.
  r = await req("POST", "/api/admin/reservations", {
    body: {
      ...otaBody,
      clientRequestId: randomUUID(),
      externalReference: "",
      checkIn: day(330),
      checkOut: day(332),
    },
    cookie: staffCookie,
  });
  assert.equal(r.status, 400);
  r = await req("POST", "/api/admin/reservations", {
    body: {
      ...whatsappBody,
      clientRequestId: randomUUID(),
      guest: { ...whatsappBody.guest, phone: "" },
      checkIn: day(340),
      checkOut: day(342),
      initialPayment: null,
    },
    cookie: staffCookie,
  });
  assert.equal(r.status, 400);
});

test("website vs offline same-second race sells the last exact room once", async () => {
  const staffCookie = await signupVerified("race-staff@siwa.test");
  const staffRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'race-staff@siwa.test'`,
  );
  await built.pool.query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')
     ON CONFLICT DO NOTHING`,
    [staffRow.rows[0].id],
  );

  const raceStay = {
    categoryId: "cat-race",
    ratePlanId: "plan-race",
    checkIn: day(350),
    checkOut: day(352),
    rooms: 1,
    adults: 2,
    children: 0,
  };
  const websiteAttempts = Array.from({ length: 30 }, (_, i) =>
    req("POST", "/api/public/reservations", {
      body: {
        ...raceStay,
        clientRequestId: randomUUID(),
        guest: guest(`mixed-race-web-${i}@siwa.test`),
        captchaToken: captcha(),
      },
      ip: nextIp(),
    }),
  );
  const offlineAttempts = Array.from({ length: 30 }, (_, i) =>
    req("POST", "/api/admin/reservations", {
      body: {
        ...raceStay,
        clientRequestId: randomUUID(),
        guest: {
          name: `Offline Race ${i}`,
          email: "",
          phone: "+201000000000",
          country: "EG",
          arrivalTime: "",
          requests: "",
        },
        roomId: "room-r1",
        status: "pending",
        sourceChannel: i % 2 ? "whatsapp" : "messenger",
        externalReference: "",
        commissionMinor: 0,
        initialPayment: null,
        notes: "Synthetic mixed-channel race",
      },
      cookie: staffCookie,
    }),
  );
  const results = await Promise.all([...websiteAttempts, ...offlineAttempts]);
  assert.equal(
    results.filter((r) => r.status === 201).length,
    1,
    JSON.stringify(results.map((r) => [r.status, r.json?.error])),
  );
  assert.equal(results.filter((r) => r.status === 409).length, 59);
  assert.ok(
    results
      .filter((r) => r.status === 409)
      .every((r) => ["sold_out", "room_unavailable"].includes(r.json.error)),
  );
  const winners = await built.pool.query(
    `SELECT r.id, r.source_channel
       FROM reservations r
       JOIN reservation_room_assignments a ON a.reservation_id = r.id
      WHERE a.room_id = 'room-r1'
        AND r.status IN ('pending', 'awaiting_payment', 'confirmed')
        AND r.check_in < $2::date AND $1::date < r.check_out`,
    [day(350), day(352)],
  );
  assert.equal(winners.rows.length, 1);

  // The database guard is the last line of defense even for writes that do
  // not enter through createReservation/createHold: a cancelled clone cannot
  // be reactivated into the same exact room/nights.
  const clone = await built.pool.query<{ id: string }>(
    `INSERT INTO reservations
       (reference, category_id, room_id, rate_plan_id, check_in, check_out,
        nights, rooms, adults, children, guest_name, guest_email, guest_phone,
        guest_country, guest_arrival_time, guest_requests, guest_user_id,
        status, price, rate_plan_snapshot, notes, assigned_to, source,
        source_channel, external_reference, commission_minor,
        client_request_id, request_fingerprint)
     SELECT 'SP-RACE22', category_id, NULL, rate_plan_id, check_in, check_out,
            nights, rooms, adults, children, guest_name, guest_email, guest_phone,
            guest_country, guest_arrival_time, guest_requests, NULL,
            'cancelled', price, rate_plan_snapshot, '', NULL, 'staff',
            'other', NULL, 0, $2, NULL
       FROM reservations WHERE id = $1
     RETURNING id`,
    [winners.rows[0].id, randomUUID()],
  );
  await built.pool.query(
    `INSERT INTO reservation_room_assignments (reservation_id, room_id)
     VALUES ($1, 'room-r1')`,
    [clone.rows[0]?.id],
  );
  await assert.rejects(
    built.pool.query(`UPDATE reservations SET status = 'confirmed' WHERE id = $1`, [
      clone.rows[0]?.id,
    ]),
    (error: { code?: string }) => error.code === "23P01",
  );
  await built.pool.query(`DELETE FROM reservations WHERE id = $1`, [clone.rows[0]?.id]);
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
  // Payment summary: only settled movements count.
  const totalMinor = r.json.reservations[0].price.totalMinor;
  assert.deepEqual(r.json.reservations[0].payment, {
    collectedMinor: 0,
    refundedMinor: 0,
    netMinor: 0,
    outstandingMinor: totalMinor,
  });
  assert.ok(r.json.reservations[0].rate_plan_snapshot, "real snapshot is returned");
  const reservationId = r.json.reservations[0].id;
  const pay = await built.pool.query(
    `INSERT INTO payments (reservation_id, kind, amount_minor, currency, status,
                           base_amount_minor, exchange_rate)
     VALUES ($1, 'payment', 100000, 'USD', 'succeeded', 100000, 1),
            ($1, 'payment', 50000, 'USD', 'pending', 50000, 1)
     RETURNING id`,
    [reservationId],
  );
  await built.pool.query(
    `INSERT INTO payments (reservation_id, kind, amount_minor, currency, status,
                           base_amount_minor, exchange_rate, original_payment_id)
     VALUES ($1, 'refund', 25000, 'USD', 'refund_completed', 25000, 1, $2)`,
    [reservationId, pay.rows[0].id],
  );
  r = await req("GET", "/api/me/reservations", { cookie, origin: null });
  assert.deepEqual(r.json.reservations[0].payment, {
    collectedMinor: 100000,
    refundedMinor: 25000,
    netMinor: 75000,
    outstandingMinor: totalMinor - 75000,
  });

  // Anonymous booking is refused even under a known account email.
  r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(115, 2),
      clientRequestId: randomUUID(),
      guest: guest("linked@siwa.test"),
      captchaToken: captcha(),
    },
    ip: nextIp(),
    anonymous: true,
  });
  assert.equal(r.status, 401);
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

test("staff preview only; admin reschedule/guest/room edits audited as exceptions", async () => {
  const staffCookie = await signupVerified("reschedule-staff@siwa.test");
  const staffRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'reschedule-staff@siwa.test'`,
  );
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')`, [
    staffRow.rows[0].id,
  ]);
  const adminCookie = await signupVerified("reschedule-admin@siwa.test");
  const adminRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'reschedule-admin@siwa.test'`,
  );
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin')`, [
    adminRow.rows[0].id,
  ]);
  const plainCookie = await signupVerified("reschedule-plain@siwa.test");

  const created = await req("POST", "/api/admin/reservations", {
    body: {
      ...stay(200, 2),
      clientRequestId: randomUUID(),
      guest: guest("move-me@siwa.test"),
      roomId: "room-b1",
      status: "confirmed",
      sourceChannel: "phone",
      initialPayment: { amountMinor: 229000, method: "cash", note: "Paid in full" },
      notes: "",
    },
    cookie: staffCookie,
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const id = created.json.id;
  assert.equal(created.json.price.totalMinor, 229000);

  // Authz: anonymous 401, verified non-staff 403, on both endpoints.
  let r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(210), checkOut: day(213), confirm: false },
  });
  assert.equal(r.status, 401);
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(210), checkOut: day(213), confirm: false },
    cookie: plainCookie,
  });
  assert.equal(r.status, 403);
  r = await req("PATCH", `/api/admin/reservations/${id}/guest-details`, {
    body: { name: "Nope" },
    cookie: plainCookie,
  });
  assert.equal(r.status, 403);

  // Preview reprices (3 nights) and reports availability without writing.
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(210), checkOut: day(213), confirm: false },
    cookie: staffCookie,
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.applied, false);
  assert.equal(r.json.available, true);
  assert.equal(r.json.nights, 3);
  assert.equal(r.json.oldPrice.totalMinor, 229000);
  assert.equal(r.json.newPrice.totalMinor, 343000);
  let row = await built.pool.query(
    `SELECT check_in::text AS check_in, nights FROM reservations WHERE id = $1`,
    [id],
  );
  assert.equal(row.rows[0].check_in, day(200), "preview does not move dates");
  let counted = await built.pool.query(
    `SELECT count(*)::int AS n FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.rescheduled'`,
    [id],
  );
  assert.equal(counted.rows[0].n, 0, "preview writes no audit");

  // Customer-supplied data is read-only for staff: applying dates, editing
  // guest/contact/requests, and changing the assigned room all refuse.
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(210), checkOut: day(213) },
    cookie: staffCookie,
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "customer_data_admin_only");
  r = await req("PATCH", `/api/admin/reservations/${id}/guest-details`, {
    body: { requests: "Staff must not edit this" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "customer_data_admin_only");
  r = await req("PATCH", `/api/admin/reservations/${id}`, {
    body: { roomId: null },
    cookie: staffCookie,
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "customer_room_locked");
  row = await built.pool.query(
    `SELECT check_in::text AS check_in, room_id, guest_requests FROM reservations WHERE id = $1`,
    [id],
  );
  assert.equal(row.rows[0].check_in, day(200), "staff apply did not move dates");
  assert.equal(row.rows[0].room_id, "room-b1", "staff room edit did not unassign");
  assert.notEqual(row.rows[0].guest_requests, "Staff must not edit this");

  // Apply (confirm omitted) commits dates, nights, price, audit, outbox.
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(210), checkOut: day(213) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.applied, true);
  assert.equal(r.json.oldCheckIn, day(200));
  row = await built.pool.query(
    `SELECT check_in::text AS check_in, check_out::text AS check_out, nights,
            price, room_id FROM reservations WHERE id = $1`,
    [id],
  );
  assert.equal(row.rows[0].check_in, day(210));
  assert.equal(row.rows[0].check_out, day(213));
  assert.equal(row.rows[0].nights, 3);
  assert.equal(row.rows[0].price.totalMinor, 343000);
  assert.equal(row.rows[0].room_id, "room-b1", "room assignment kept");
  const auditRows = await built.pool.query(
    `SELECT actor_id, detail FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.rescheduled'`,
    [id],
  );
  assert.equal(auditRows.rows.length, 1);
  assert.equal(auditRows.rows[0].actor_id, adminRow.rows[0].id);
  assert.equal(auditRows.rows[0].detail.old.checkIn, day(200));
  assert.equal(auditRows.rows[0].detail.new.totalMinor, 343000);
  assert.equal(auditRows.rows[0].detail.adminException, true);
  assert.equal(auditRows.rows[0].detail.actorRole, "admin");
  assert.deepEqual(auditRows.rows[0].detail.customerDataFields, ["checkIn", "checkOut"]);
  const outbox = await built.pool.query(
    `SELECT to_email, payload FROM email_outbox WHERE reservation_id = $1 AND kind = 'dates_changed'`,
    [id],
  );
  assert.equal(outbox.rows.length, 1);
  assert.equal(outbox.rows[0].to_email, "move-me@siwa.test");
  assert.equal(outbox.rows[0].payload.old_check_in, day(200));
  assert.equal(outbox.rows[0].payload.old_total_minor, 229000);

  // Same dates again: idempotent no-op, no second audit/outbox.
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(210), checkOut: day(213) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.replay, true);
  assert.equal(r.json.applied, false);
  counted = await built.pool.query(
    `SELECT count(*)::int AS n FROM email_outbox
      WHERE reservation_id = $1 AND kind = 'dates_changed'`,
    [id],
  );
  assert.equal(counted.rows[0].n, 1);

  // Sold out on the target dates refuses and leaves dates untouched.
  const blocker = await req("POST", "/api/admin/reservations", {
    body: {
      ...stay(220, 2, { rooms: 2 }),
      clientRequestId: randomUUID(),
      guest: guest("blocker@siwa.test"),
      status: "pending",
      sourceChannel: "phone",
      notes: "",
    },
    cookie: adminCookie,
  });
  assert.equal(blocker.status, 201, JSON.stringify(blocker.json));
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(220), checkOut: day(222), confirm: false },
    cookie: adminCookie,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.available, false, "preview reports sold out");
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(220), checkOut: day(222) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "sold_out");

  // Assigned-room conflict refuses even when category capacity remains.
  const roomBlocker = await req("POST", "/api/admin/reservations", {
    body: {
      ...stay(230, 2),
      clientRequestId: randomUUID(),
      guest: guest("room-blocker@siwa.test"),
      roomId: "room-b1",
      status: "confirmed",
      sourceChannel: "phone",
      initialPayment: { amountMinor: 229000, method: "cash", note: "Paid in full" },
      notes: "",
    },
    cookie: adminCookie,
  });
  assert.equal(roomBlocker.status, 201, JSON.stringify(roomBlocker.json));
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(231), checkOut: day(233) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "room_unavailable");
  row = await built.pool.query(
    `SELECT check_in::text AS check_in FROM reservations WHERE id = $1`,
    [id],
  );
  assert.equal(row.rows[0].check_in, day(210), "failed reschedules do not move dates");

  // Validation and state guards.
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(240), checkOut: day(240) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_dates");
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(-1), checkOut: day(2) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_dates");
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(240), checkOut: day(241) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "stay_length", "plan min nights still enforced");
  r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
    body: { checkIn: day(240), checkOut: day(242), price: 1 },
    cookie: adminCookie,
  });
  assert.equal(r.status, 400, "client price rejected by strict schema");
  r = await req("PATCH", "/api/admin/reservations/no-such-id/reschedule", {
    body: { checkIn: day(240), checkOut: day(242) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 404);

  const cancelled = await req("POST", "/api/admin/reservations", {
    body: {
      ...stay(240, 2),
      clientRequestId: randomUUID(),
      guest: guest("cancelled-move@siwa.test"),
      status: "pending",
      sourceChannel: "phone",
      notes: "",
    },
    cookie: adminCookie,
  });
  assert.equal(cancelled.status, 201);
  r = await req("PATCH", `/api/admin/reservations/${cancelled.json.id}/status`, {
    body: { status: "cancelled" },
    cookie: adminCookie,
  });
  assert.equal(r.status, 200);
  r = await req("PATCH", `/api/admin/reservations/${cancelled.json.id}/reschedule`, {
    body: { checkIn: day(245), checkOut: day(247) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "not_reschedulable");
  r = await req("PATCH", `/api/admin/reservations/${cancelled.json.id}/guest-details`, {
    body: { name: "Too Late" },
    cookie: adminCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "reservation_not_editable", "terminal record is historical");

  // A stay that already started cannot be moved.
  await built.pool.query(
    `UPDATE reservations SET check_in = $2, check_out = $3, nights = 2 WHERE id = $1`,
    [blocker.json.id, day(-1), day(1)],
  );
  r = await req("PATCH", `/api/admin/reservations/${blocker.json.id}/reschedule`, {
    body: { checkIn: day(250), checkOut: day(252) },
    cookie: adminCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "not_reschedulable");

  // Guest-detail correction: partial patch keeps omitted fields, email is
  // normalized, ownership does not follow the email, audit names fields
  // without duplicating guest PII values.
  r = await req("PATCH", `/api/admin/reservations/${id}/guest-details`, {
    body: { name: "Corrected Guest", email: "Corrected@Siwa.Test" },
    cookie: adminCookie,
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.guest.name, "Corrected Guest");
  assert.equal(r.json.guest.email, "corrected@siwa.test");
  assert.equal(r.json.guest.phone, "+201000000000", "omitted phone kept, not blanked");
  assert.equal(r.json.guest.country, "EG");
  row = await built.pool.query(
    `SELECT guest_email, guest_user_id FROM reservations WHERE id = $1`,
    [id],
  );
  assert.equal(row.rows[0].guest_email, "corrected@siwa.test");
  assert.equal(row.rows[0].guest_user_id, null, "email change never relinks ownership");
  const guestAudit = await built.pool.query(
    `SELECT detail FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.guest_details_updated'`,
    [id],
  );
  assert.equal(guestAudit.rows.length, 1);
  assert.deepEqual(guestAudit.rows[0].detail.fields, ["name", "email"]);
  assert.equal(guestAudit.rows[0].detail.emailChanged, true);
  assert.equal(guestAudit.rows[0].detail.adminException, true);
  assert.equal(guestAudit.rows[0].detail.actorRole, "admin");
  assert.deepEqual(guestAudit.rows[0].detail.customerDataFields, ["name", "email"]);
  assert.ok(!JSON.stringify(guestAudit.rows[0].detail).includes("corrected@siwa.test"));

  // Lookup follows the corrected email only.
  r = await req("POST", "/api/public/reservations/lookup", {
    body: { reference: created.json.reference, email: "corrected@siwa.test" },
    ip: nextIp(),
  });
  assert.equal(r.status, 200);
  r = await req("POST", "/api/public/reservations/lookup", {
    body: { reference: created.json.reference, email: "move-me@siwa.test" },
    ip: nextIp(),
  });
  assert.equal(r.status, 404);

  // No-op patch replays without a second audit row; bad patches refuse.
  r = await req("PATCH", `/api/admin/reservations/${id}/guest-details`, {
    body: { name: "Corrected Guest" },
    cookie: adminCookie,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.replay, true);
  counted = await built.pool.query(
    `SELECT count(*)::int AS n FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.guest_details_updated'`,
    [id],
  );
  assert.equal(counted.rows[0].n, 1);
  for (const body of [{}, { guestUserId: "x" }, { email: "not-an-email" }, { status: "x" }]) {
    r = await req("PATCH", `/api/admin/reservations/${id}/guest-details`, {
      body,
      cookie: adminCookie,
    });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  r = await req("PATCH", "/api/admin/reservations/no-such-id/guest-details", {
    body: { name: "Ghost" },
    cookie: adminCookie,
  });
  assert.equal(r.status, 404);

  // Exact customer rooms are frozen: even an admin cannot unassign or swap.
  for (const roomId of [null, "room-b2"]) {
    r = await req("PATCH", `/api/admin/reservations/${id}`, {
      body: { roomId },
      cookie: adminCookie,
    });
    assert.equal(r.status, 403, JSON.stringify(r.json));
    assert.equal(r.json.error, "customer_room_locked");
  }
  const roomAudit = await built.pool.query(
    `SELECT count(*)::int AS n FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.room_assignment_updated'`,
    [id],
  );
  assert.equal(roomAudit.rows[0].n, 0);

  // Repricing honors the booking's own rate plan even after deactivation.
  await built.pool.query(`UPDATE rate_plans SET active = false WHERE id = 'plan-flex'`);
  try {
    r = await req("PATCH", `/api/admin/reservations/${id}/reschedule`, {
      body: { checkIn: day(250), checkOut: day(252) },
      cookie: adminCookie,
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.applied, true);
  } finally {
    await built.pool.query(`UPDATE rate_plans SET active = true WHERE id = 'plan-flex'`);
  }
});

test("staff queues paginate beyond 50 with capped limit and stable order", async () => {
  const staffCookie = await signupVerified("pagination-staff@siwa.test");
  const staffRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'pagination-staff@siwa.test'`,
  );
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')`, [
    staffRow.rows[0].id,
  ]);
  const plainCookie = await signupVerified("pagination-plain@siwa.test");

  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id, check_in,
       check_out, nights, rooms, adults, guest_name, guest_email, status, price,
       rate_plan_snapshot, created_at)
     SELECT 'page-res-' || lpad(i::text, 2, '0'), 'SP-P' || lpad(i::text, 5, '0'),
            'cat-book', 'plan-flex', $1::date + i, $1::date + i + 2, 2, 1, 2,
            'Page Guest', 'page@siwa.test',
            CASE WHEN i < 5 THEN 'expired' ELSE 'pending' END,
            '{"totalMinor":1}', '{}', now() + (i || ' minutes')::interval
       FROM generate_series(0, 54) AS i`,
    [day(300)],
  );
  await built.pool.query(
    `INSERT INTO contact_messages (name, email, subject, message, status, created_at)
     SELECT 'Page Guest', 'page@siwa.test', 'page-msg-' || i,
            'A sufficiently long message.',
            CASE WHEN i < 3 THEN 'archived' ELSE 'new' END,
            now() + (i || ' minutes')::interval
       FROM generate_series(0, 54) AS i`,
  );

  // Backward compatible default: first 50, same rows key, plus page meta.
  let r = await req("GET", "/api/admin/reservations", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.reservations.length, 50);
  assert.equal(r.json.limit, 50);
  assert.equal(r.json.offset, 0);
  assert.ok(r.json.total >= 55);
  assert.equal(r.json.hasMore, true);
  assert.equal(r.json.reservations[0].id, "page-res-54", "latest check-in first");
  const firstPageIds = new Set(r.json.reservations.map((row: { id: string }) => row.id));
  const total = r.json.total;

  r = await req("GET", "/api/admin/reservations?limit=100&offset=50", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.reservations.length, total - 50);
  assert.equal(r.json.hasMore, false);
  for (const row of r.json.reservations) {
    assert.ok(!firstPageIds.has(row.id), "pages do not repeat rows");
  }
  const seen = new Set([
    ...firstPageIds,
    ...r.json.reservations.map((row: { id: string }) => row.id),
  ]);
  for (let i = 0; i < 55; i++) {
    assert.ok(seen.has(`page-res-${String(i).padStart(2, "0")}`), `seeded row ${i} reachable`);
  }

  // Limit is capped at 100; offset past the end is an empty page with total.
  r = await req("GET", "/api/admin/reservations?limit=500", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.json.limit, 100);
  assert.ok(r.json.reservations.length <= 100);
  r = await req("GET", "/api/admin/reservations?offset=1000000", {
    cookie: staffCookie,
    origin: null,
  });
  assert.deepEqual(r.json.reservations, []);
  assert.equal(r.json.total, total);
  assert.equal(r.json.hasMore, false);

  // Status filter composes with pagination.
  r = await req("GET", "/api/admin/reservations?status=expired&limit=100", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.json.total, 5);
  assert.ok(r.json.reservations.every((row: { status: string }) => row.status === "expired"));

  // Contact messages: same contract.
  r = await req("GET", "/api/admin/contact-messages", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.messages.length, 50);
  assert.equal(r.json.limit, 50);
  assert.ok(r.json.total >= 55);
  assert.equal(r.json.hasMore, true);
  assert.equal(r.json.messages[0].subject, "page-msg-54");
  const messageTotal = r.json.total;
  const firstMessageIds = new Set(r.json.messages.map((row: { id: string }) => row.id));
  r = await req("GET", "/api/admin/contact-messages?limit=100&offset=50", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.json.messages.length, messageTotal - 50);
  assert.equal(r.json.hasMore, false);
  for (const row of r.json.messages) {
    assert.ok(!firstMessageIds.has(row.id), "message pages do not repeat rows");
  }
  r = await req("GET", "/api/admin/contact-messages?limit=500", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.json.limit, 100);
  r = await req("GET", "/api/admin/contact-messages?status=archived", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.json.total, 3);
  assert.ok(r.json.messages.every((row: { status: string }) => row.status === "archived"));

  // Queues stay staff-only.
  r = await req("GET", "/api/admin/reservations?limit=100&offset=50", {
    cookie: plainCookie,
    origin: null,
  });
  assert.equal(r.status, 403);
  r = await req("GET", "/api/admin/contact-messages?limit=100&offset=50", {
    cookie: plainCookie,
    origin: null,
  });
  assert.equal(r.status, 403);

  // Contact message delete: staff-only, 404 when missing, audited.
  const deleteId = [...firstMessageIds][0];
  r = await req("DELETE", `/api/admin/contact-messages/${deleteId}`, {
    cookie: plainCookie,
  });
  assert.equal(r.status, 403);
  r = await req("DELETE", "/api/admin/contact-messages/00000000-0000-0000-0000-000000000000", {
    cookie: staffCookie,
  });
  assert.equal(r.status, 404);
  assert.equal(r.json.error, "message_not_found");
  r = await req("DELETE", `/api/admin/contact-messages/${deleteId}`, {
    cookie: staffCookie,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  r = await req("DELETE", `/api/admin/contact-messages/${deleteId}`, {
    cookie: staffCookie,
  });
  assert.equal(r.status, 404);
  const auditRows = await built.pool.query(
    "SELECT action, detail FROM audit_events WHERE action = 'contact_message.deleted' AND subject_id = $1",
    [deleteId],
  );
  assert.equal(auditRows.rowCount, 1);
  assert.deepEqual(auditRows.rows[0].detail, {});
});

test("concurrent rate-limit consumption admits exactly the limit", async () => {
  const key = `load-concurrency-shared:${randomUUID()}`;
  const shared = await Promise.all(
    Array.from({ length: 50 }, () => consumeRateLimit(built.pool, key, 10, 60)),
  );
  assert.equal(shared.filter(Boolean).length, 10);
  assert.equal(shared.filter((ok) => !ok).length, 40);
});

test("Tab Semi Auto verified payment is atomic, idempotent, and deadline-safe", async () => {
  const adminCookie = await signupVerified("tab-admin@siwa.test");
  const adminRow = await built.pool.query(`SELECT id FROM "user" WHERE email = $1`, [
    "tab-admin@siwa.test",
  ]);
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin')`, [
    adminRow.rows[0].id,
  ]);
  const staffCookie = await signupVerified("tab-staff@siwa.test");
  const staffRow = await built.pool.query(`SELECT id FROM "user" WHERE email = $1`, [
    "tab-staff@siwa.test",
  ]);
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')`, [
    staffRow.rows[0].id,
  ]);

  const create = async (
    offset: number,
    email: string,
    stayOverrides: Record<string, unknown> = { categoryId: "cat-race", ratePlanId: "plan-race" },
  ) => {
    const r = await req("POST", "/api/public/reservations", {
      body: {
        ...stay(offset, 2, stayOverrides),
        clientRequestId: randomUUID(),
        guest: guest(email),
        captchaToken: captcha(),
      },
      ip: nextIp(),
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const row = await built.pool.query(`SELECT id, price FROM reservations WHERE reference = $1`, [
      r.json.reference,
    ]);
    return { id: row.rows[0].id as string, price: row.rows[0].price };
  };

  const first = await create(150, "tab-first@siwa.test", {
    ratePlanId: "plan-nonref",
    paymentChoice: "full",
  });
  let r = await req("PATCH", `/api/admin/reservations/${first.id}/status`, {
    cookie: staffCookie,
    body: { status: "awaiting_payment", paymentDueHours: 24 },
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(r.json.paymentDueAt);

  const due = 50000;
  const tabBody = {
    tabReference: "TAB-SYNTHETIC-1",
    amountMinor: due,
    currency: "USD",
    baseAmountMinor: due,
    exchangeRate: 1,
  };
  r = await req("POST", `/api/admin/reservations/${first.id}/tab-payment-verified`, {
    cookie: staffCookie,
    body: tabBody,
  });
  assert.equal(r.status, 403, "staff cannot record verified Tab payment");

  r = await req("POST", `/api/admin/reservations/${first.id}/tab-payment-verified`, {
    cookie: adminCookie,
    body: tabBody,
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(
    r.json.status,
    "awaiting_payment",
    "partial Tab payment below policy target does not confirm",
  );
  assert.equal(r.json.confirmed, false);

  const duplicate = await Promise.all(
    Array.from({ length: 10 }, () =>
      req("POST", `/api/admin/reservations/${first.id}/tab-payment-verified`, {
        cookie: adminCookie,
        body: tabBody,
      }),
    ),
  );
  assert.ok(duplicate.every((x) => x.status === 200 && x.json.replay === true));
  let rows = await built.pool.query(
    `SELECT count(*)::int AS n FROM payments WHERE external_reference = 'TAB:TAB-SYNTHETIC-1'`,
  );
  assert.equal(rows.rows[0].n, 1, "duplicate Tab reference recorded once");
  rows = await built.pool.query(
    `SELECT kind, count(*)::int AS n FROM email_outbox
      WHERE reservation_id = $1 AND kind IN ('confirmed','payment_received')
      GROUP BY kind ORDER BY kind`,
    [first.id],
  );
  assert.deepEqual(rows.rows, [{ kind: "payment_received", n: 1 }]);
  rows = await built.pool.query(
    `SELECT count(*)::int AS n FROM audit_events
      WHERE subject_id = $1 AND action = 'payment.tab_verified'`,
    [first.id],
  );
  assert.equal(rows.rows[0].n, 1);

  // Collecting the remaining balance through Tab is what confirms.
  const remaining = first.price.totalMinor - due;
  r = await req("POST", `/api/admin/reservations/${first.id}/tab-payment-verified`, {
    cookie: adminCookie,
    body: {
      tabReference: "TAB-SYNTHETIC-1-BALANCE",
      amountMinor: remaining,
      currency: "USD",
      baseAmountMinor: remaining,
      exchangeRate: 1,
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.status, "confirmed");
  assert.equal(r.json.confirmed, true);
  rows = await built.pool.query(
    `SELECT kind, count(*)::int AS n FROM email_outbox
      WHERE reservation_id = $1 AND kind IN ('confirmed','payment_received')
      GROUP BY kind ORDER BY kind`,
    [first.id],
  );
  assert.deepEqual(rows.rows, [
    { kind: "confirmed", n: 1 },
    { kind: "payment_received", n: 2 },
  ]);

  // A verified Tab deposit confirms a deposit-policy booking by itself;
  // the remainder stays due at the property.
  const depositBooking = await create(170, "tab-deposit@siwa.test", {
    categoryId: "cat-book",
    ratePlanId: "plan-flex",
    paymentChoice: "deposit",
  });
  await req("PATCH", `/api/admin/reservations/${depositBooking.id}/status`, {
    cookie: staffCookie,
    body: { status: "awaiting_payment", paymentDueHours: 24 },
  });
  assert.ok(depositBooking.price.depositMinor > 0);
  assert.ok(depositBooking.price.depositMinor < depositBooking.price.totalMinor);
  r = await req("POST", `/api/admin/reservations/${depositBooking.id}/tab-payment-verified`, {
    cookie: adminCookie,
    body: {
      tabReference: "TAB-SYNTHETIC-DEPOSIT",
      amountMinor: depositBooking.price.depositMinor,
      currency: "USD",
      baseAmountMinor: depositBooking.price.depositMinor,
      exchangeRate: 1,
    },
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.status, "confirmed", "verified deposit confirms, remainder at property");
  assert.equal(r.json.confirmed, true);
  assert.equal(r.json.dueMinor, depositBooking.price.depositMinor);

  // Same reference with a different amount or reservation conflicts.
  r = await req("POST", `/api/admin/reservations/${first.id}/tab-payment-verified`, {
    cookie: adminCookie,
    body: { ...tabBody, amountMinor: due + 1, baseAmountMinor: due + 1 },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "tab_reference_conflict");

  // Wrong conversion and over-total amounts do not confirm.
  const second = await create(160, "tab-second@siwa.test");
  await req("PATCH", `/api/admin/reservations/${second.id}/status`, {
    cookie: staffCookie,
    body: { status: "awaiting_payment" },
  });
  r = await req("POST", `/api/admin/reservations/${second.id}/tab-payment-verified`, {
    cookie: adminCookie,
    body: {
      tabReference: "TAB-SYNTHETIC-WRONG-FX",
      amountMinor: 1000,
      currency: "USD",
      baseAmountMinor: second.price.totalMinor,
      exchangeRate: 1,
    },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_payment_conversion");
  r = await req("POST", `/api/admin/reservations/${second.id}/tab-payment-verified`, {
    cookie: adminCookie,
    body: {
      tabReference: "TAB-SYNTHETIC-OVER",
      amountMinor: second.price.totalMinor + 1,
      currency: "USD",
      baseAmountMinor: second.price.totalMinor + 1,
      exchangeRate: 1,
    },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "payment_amount_exceeds_total");

  // Deadline expiry frees the reservation; late payment needs manual review.
  await built.pool.query(
    `UPDATE reservations SET payment_due_at = now() - interval '1 minute' WHERE id = $1`,
    [second.id],
  );
  r = await req("POST", `/api/admin/reservations/${second.id}/tab-payment-verified`, {
    cookie: adminCookie,
    body: {
      tabReference: "TAB-SYNTHETIC-LATE",
      amountMinor: second.price.totalMinor,
      currency: "USD",
      baseAmountMinor: second.price.totalMinor,
      exchangeRate: 1,
    },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "payment_deadline_passed");
  assert.equal(await expireAwaitingPaymentReservations(built.pool, 10), 1);
  rows = await built.pool.query(`SELECT status, payment_due_at FROM reservations WHERE id = $1`, [
    second.id,
  ]);
  assert.equal(rows.rows[0].status, "expired");
  assert.equal(rows.rows[0].payment_due_at, null);
  r = await req("POST", `/api/admin/reservations/${second.id}/tab-payment-verified`, {
    cookie: adminCookie,
    body: {
      tabReference: "TAB-SYNTHETIC-LATE-2",
      amountMinor: second.price.totalMinor,
      currency: "USD",
      baseAmountMinor: second.price.totalMinor,
      exchangeRate: 1,
    },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "reservation_not_payable");
  rows = await built.pool.query(
    `SELECT count(*)::int AS n FROM audit_events
      WHERE subject_id = $1 AND action = 'payment.tab_manual_review'`,
    [second.id],
  );
  assert.equal(rows.rows[0].n, 2);
});

test("critical booking: account required, exact room frozen, deposit or full choice", async () => {
  const base = {
    ...stay(230, 2),
    clientRequestId: randomUUID(),
    guest: guest("exact@siwa.test"),
    captchaToken: captcha(),
    website: "",
  };
  let r = await req("POST", "/api/public/reservations", {
    body: base,
    anonymous: true,
    ip: nextIp(),
  });
  assert.equal(r.status, 401, "anonymous booking refused");

  r = await req("POST", "/api/auth/sign-up/email", {
    body: { email: "unverified@siwa.test", password: PW, name: "Synthetic" },
    ip: nextIp(),
  });
  assert.equal(r.status, 200);
  const unverified = await req("POST", "/api/public/reservations", {
    body: {
      ...base,
      clientRequestId: randomUUID(),
      guest: guest("unverified@siwa.test"),
      captchaToken: captcha(),
    },
    cookie: r.cookies,
    ip: nextIp(),
  });
  assert.equal(unverified.status, 403);
  assert.equal(unverified.json.error, "email_unverified");

  const cookie = await verifiedCookie("exact@siwa.test");
  r = await req("POST", "/api/public/reservations", {
    body: { ...base, guest: guest("someone-else@siwa.test") },
    cookie,
    ip: nextIp(),
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "account_email_mismatch");

  // Deposit choice: 25% of total due now, exact room B1 frozen.
  r = await req("POST", "/api/public/reservations", {
    body: { ...base, paymentChoice: "deposit" },
    cookie,
    ip: nextIp(),
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.paymentChoice, "deposit");
  assert.equal(r.json.categoryId, "cat-book");
  assert.equal(r.json.roomLabels.length, 1);
  const firstRoomLabel = r.json.roomLabels[0];
  assert.equal(r.json.price.depositMinor, Math.round(r.json.price.totalMinor * 0.25));
  assert.equal(r.json.price.balanceMinor, r.json.price.totalMinor - r.json.price.depositMinor);
  const depositReservation = r.json;

  // Replay returns the same exact room and choice.
  r = await req("POST", "/api/public/reservations", {
    body: { ...base, paymentChoice: "deposit", captchaToken: captcha() },
    cookie,
    ip: nextIp(),
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.id, depositReservation.id);
  assert.deepEqual(r.json.roomLabels, [firstRoomLabel]);

  // Full choice on the same dates takes the other exact room, all due now.
  const fullCookie = await verifiedCookie("exact-full@siwa.test");
  r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(200, 2, { paymentChoice: "full" }),
      clientRequestId: randomUUID(),
      guest: guest("exact-full@siwa.test"),
      captchaToken: captcha(),
      website: "",
    },
    cookie: fullCookie,
    ip: nextIp(),
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.paymentChoice, "full");
  assert.equal(r.json.roomLabels.length, 1);
  assert.notEqual(r.json.roomLabels[0], firstRoomLabel);
  assert.equal(r.json.price.depositMinor, r.json.price.totalMinor);
  assert.equal(r.json.price.balanceMinor, 0);

  // Both exact rooms taken: a third overlapping booking is sold out.
  const thirdCookie = await verifiedCookie("exact-third@siwa.test");
  r = await req("POST", "/api/public/reservations", {
    body: {
      ...stay(230, 2),
      clientRequestId: randomUUID(),
      guest: guest("exact-third@siwa.test"),
      captchaToken: captcha(),
      website: "",
    },
    cookie: thirdCookie,
    ip: nextIp(),
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "sold_out");

  // Staff and admin cannot swap or unassign the customer's exact room.
  const adminCookie = await signupVerified("exact-admin@siwa.test");
  await built.pool.query(
    `INSERT INTO user_roles (user_id, role) SELECT id, 'admin' FROM "user" WHERE email = 'exact-admin@siwa.test' ON CONFLICT DO NOTHING`,
  );
  for (const roomId of ["room-b2", null]) {
    r = await req("PATCH", `/api/admin/reservations/${depositReservation.id}`, {
      cookie: adminCookie,
      body: { roomId },
    });
    assert.equal(r.status, 403, `admin room change ${roomId}`);
    assert.equal(r.json.error, "customer_room_locked");
  }
  const rows = await built.pool.query(
    `SELECT room_id FROM reservation_room_assignments WHERE reservation_id = $1`,
    [depositReservation.id],
  );
  assert.deepEqual(
    rows.rows.map((x: { room_id: string }) => x.room_id),
    [depositReservation.roomIds[0]],
  );
});

test("Instinct #76/#98: offline pay-at-property confirms with balance; pending hold expires", async () => {
  const staffCookie = await signupVerified("hold-staff@siwa.test");
  await built.pool.query(
    `INSERT INTO user_roles (user_id, role)
     SELECT id, 'staff' FROM "user" WHERE email = 'hold-staff@siwa.test'
     ON CONFLICT DO NOTHING`,
  );
  const offlineGuest = {
    name: "Offline Hold Guest",
    email: "",
    phone: "+201000000000",
    country: "EG",
    arrivalTime: "",
    requests: "",
  };
  const createOffline = (body: Record<string, unknown>) =>
    req("POST", "/api/admin/reservations", { body, cookie: staffCookie });

  // Pay-at-property offline booking may start confirmed unpaid, and the
  // confirmation with a balance is explicit in the audit detail.
  let r = await createOffline({
    categoryId: "cat-race",
    ratePlanId: "plan-race",
    checkIn: day(400),
    checkOut: day(402),
    rooms: 1,
    adults: 2,
    children: 0,
    clientRequestId: randomUUID(),
    guest: offlineGuest,
    roomId: "room-r1",
    status: "confirmed",
    sourceChannel: "whatsapp",
    externalReference: "",
    commissionMinor: 0,
    initialPayment: null,
    notes: "Synthetic pay at property",
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal(r.json.status, "confirmed");
  assert.equal(r.json.paidMinor, 0);
  assert.ok(r.json.balanceMinor > 0);
  assert.equal(r.json.paymentDueAt, null, "confirmed bookings carry no hold deadline");
  let auditRows = await built.pool.query(
    `SELECT detail FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.created'`,
    [r.json.id],
  );
  assert.equal(auditRows.rows[0].detail.paymentPolicy, "pay_at_property");
  assert.equal(auditRows.rows[0].detail.confirmedWithOutstandingBalance, true);
  assert.equal(auditRows.rows[0].detail.outstandingMinor, r.json.balanceMinor);

  // Full-prepay still refuses confirmation before the total is settled.
  r = await createOffline({
    ...stay(410, 2, { ratePlanId: "plan-nonref" }),
    clientRequestId: randomUUID(),
    guest: offlineGuest,
    roomId: "room-b1",
    status: "confirmed",
    sourceChannel: "phone",
    externalReference: "",
    commissionMinor: 0,
    initialPayment: null,
    notes: "",
  });
  assert.equal(r.status, 409, JSON.stringify(r.json));
  assert.equal(r.json.error, "payment_required_before_confirmation");

  // Pending offline booking is a temporary hold: the deadline comes from
  // booking settings, the room stays blocked until it passes, then the
  // expiry cancels it, audits it, and frees the exact room.
  await built.pool.query(`UPDATE booking_settings SET offline_pending_hold_hours = 2`);
  const before = Date.now();
  const pending = await createOffline({
    categoryId: "cat-race",
    ratePlanId: "plan-race",
    checkIn: day(420),
    checkOut: day(422),
    rooms: 1,
    adults: 2,
    children: 0,
    clientRequestId: randomUUID(),
    guest: offlineGuest,
    roomId: "room-r1",
    status: "pending",
    sourceChannel: "messenger",
    externalReference: "",
    commissionMinor: 0,
    initialPayment: null,
    notes: "Synthetic pending hold",
  });
  await built.pool.query(`UPDATE booking_settings SET offline_pending_hold_hours = 24`);
  assert.equal(pending.status, 201, JSON.stringify(pending.json));
  const dueMs = new Date(pending.json.paymentDueAt).getTime();
  assert.ok(dueMs >= before + 2 * 3_600_000 - 60_000, "deadline uses the settings hours");
  assert.ok(dueMs <= Date.now() + 2 * 3_600_000 + 60_000, "deadline uses the settings hours");
  auditRows = await built.pool.query(
    `SELECT detail FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.created'`,
    [pending.json.id],
  );
  assert.equal(auditRows.rows[0].detail.offlinePendingHoldHours, 2);
  assert.equal(auditRows.rows[0].detail.offlineHoldExpiresAt, pending.json.paymentDueAt);

  const competing = {
    categoryId: "cat-race",
    ratePlanId: "plan-race",
    checkIn: day(420),
    checkOut: day(422),
    rooms: 1,
    adults: 2,
    children: 0,
    clientRequestId: randomUUID(),
    guest: offlineGuest,
    roomId: "room-r1",
    status: "pending",
    sourceChannel: "whatsapp",
    externalReference: "",
    commissionMinor: 0,
    initialPayment: null,
    notes: "",
  };
  r = await createOffline(competing);
  assert.equal(r.status, 409, "pending hold still blocks its room");

  await built.pool.query(
    `UPDATE reservations SET payment_due_at = now() - interval '1 minute' WHERE id = $1`,
    [pending.json.id],
  );
  assert.equal(await expireAwaitingPaymentReservations(built.pool, 10), 1);
  const expiredRow = await built.pool.query(
    `SELECT status, payment_due_at FROM reservations WHERE id = $1`,
    [pending.json.id],
  );
  assert.equal(expiredRow.rows[0].status, "expired");
  assert.equal(expiredRow.rows[0].payment_due_at, null);
  auditRows = await built.pool.query(
    `SELECT detail FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.offline_hold_expired'`,
    [pending.json.id],
  );
  assert.equal(auditRows.rowCount, 1);
  assert.equal(auditRows.rows[0].detail.from, "pending");
  assert.equal(auditRows.rows[0].detail.to, "expired");

  // The freed room can be booked again, and that pending offline booking
  // can then be confirmed with its balance under pay-at-property.
  r = await createOffline({ ...competing, clientRequestId: randomUUID() });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const rebookedId = r.json.id;
  r = await req("PATCH", `/api/admin/reservations/${rebookedId}/status`, {
    body: { status: "confirmed" },
    cookie: staffCookie,
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.paymentDueAt, null, "confirmation clears the hold deadline");
  auditRows = await built.pool.query(
    `SELECT detail FROM audit_events
      WHERE subject_id = $1 AND action = 'reservation.status_changed'`,
    [rebookedId],
  );
  assert.equal(auditRows.rows[0].detail.paymentPolicy, "pay_at_property");
  assert.equal(auditRows.rows[0].detail.confirmedWithOutstandingBalance, true);
  assert.ok(auditRows.rows[0].detail.outstandingMinor > 0);
});
