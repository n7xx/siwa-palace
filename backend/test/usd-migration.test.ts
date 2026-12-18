import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { createPool } from "../src/db/index.js";

const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-usd-migration-test-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 20000 + ((process.pid + 19) % 40000);
let BIN =
  process.env.TEST_PG_BIN ??
  join(homedir(), "workspace/siwa-palace-audit/phase1c4a10b-runtime-18.7/prefix/bin");
let pool: Pool;
let pgStarted = false;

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
  assert.ok(existsSync(join(BIN, "initdb")), `PostgreSQL binaries not found in ${BIN}`);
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
  asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_usd_test"]);
  pool = createPool(`postgresql://postgres@/siwa_usd_test?host=${SOCK}&port=${PORT}`, { max: 5 });

  await pool.query(
    `CREATE TABLE schema_migrations (
       name text PRIMARY KEY,
       checksum text NOT NULL,
       applied_at timestamptz NOT NULL DEFAULT now()
     )`,
  );
  const dir = join(process.cwd(), "migrations");
  const files = readdirSync(dir)
    .filter((file) => file.endsWith(".sql") && file < "0014_")
    .sort();
  for (const file of files) {
    await pool.query(readFileSync(join(dir, file), "utf8"));
  }
});

after(async () => {
  await pool?.end().catch(() => undefined);
  if (pgStarted) {
    try {
      asPgUser("pg_ctl", ["-D", DATA, "-m", "immediate", "stop"]);
    } catch {
      // Cluster already stopped.
    }
  }
  rmSync(ROOT, { recursive: true, force: true });
});

test("0014 converts legacy EGP operations to USD and preserves exact USD payments", async () => {
  await pool.query(
    `UPDATE site_settings SET display_rates = '{"EGP":1,"USD":0.02}'::jsonb WHERE id = true`,
  );
  await pool.query(`UPDATE booking_settings SET service_fee_minor = 5000 WHERE id = true`);
  await pool.query(`INSERT INTO room_categories (id, name) VALUES ('cat-usd', '{"en":"Room"}')`);
  await pool.query(
    `INSERT INTO rate_plans
       (id, category_id, name, nightly_rate_minor, payment, deposit_percent, seasonal_rates)
     VALUES
       ('plan-usd', 'cat-usd', '{"en":"Flexible"}', 180000, 'deposit', 30,
        '[{"start":"2027-01-01","end":"2027-01-10","nightlyRateMinor":200000}]'::jsonb)`,
  );
  const price = {
    currency: "EGP",
    nightly: [
      { date: "2027-02-01", rateMinor: 180000 },
      { date: "2027-02-02", rateMinor: 180000 },
    ],
    subtotalMinor: 720000,
    taxPercent: 14,
    taxMinor: 100800,
    feesMinor: 5000,
    totalMinor: 825800,
    depositMinor: 247740,
    balanceMinor: 578060,
  };
  await pool.query(
    `INSERT INTO reservations
       (id, reference, category_id, rate_plan_id, check_in, check_out, nights, rooms, adults,
        guest_name, guest_email, status, price, rate_plan_snapshot)
     VALUES
       ('res-usd', 'SP-USD001', 'cat-usd', 'plan-usd', '2027-02-01', '2027-02-03', 2, 2, 2,
        'Guest', 'guest@example.test', 'confirmed', $1::jsonb, '{"payment":"deposit"}'::jsonb)`,
    [JSON.stringify(price)],
  );
  await pool.query(
    `INSERT INTO inventory_holds
       (category_id, rate_plan_id, check_in, check_out, nights, rooms, adults, guest_email,
        token_hash, client_request_id, request_fingerprint, price, rate_plan_snapshot, expires_at)
     VALUES
       ('cat-usd', 'plan-usd', '2027-03-01', '2027-03-03', 2, 1, 2, 'guest@example.test',
        repeat('a', 64), gen_random_uuid(), repeat('b', 64), $1::jsonb,
        '{"payment":"deposit"}'::jsonb, now() + interval '1 day')`,
    [
      JSON.stringify({
        ...price,
        nightly: price.nightly,
        subtotalMinor: 360000,
        taxMinor: 50400,
        totalMinor: 415400,
        depositMinor: 124620,
        balanceMinor: 290780,
      }),
    ],
  );
  const payments = await pool.query<{ id: string }>(
    `INSERT INTO payments
       (reservation_id, kind, amount_minor, currency, status, base_amount_minor, exchange_rate)
     VALUES
       ('res-usd', 'payment', 600, 'USD', 'succeeded', 30000, 0.02),
       ('res-usd', 'payment', 1260, 'EUR', 'succeeded', 70000, 0.018),
       ('res-usd', 'payment', 50000, 'EGP', 'pending', 50000, 1),
       ('res-usd', 'payment', 1050, 'GBP', 'failed', 70000, 0.015)
     RETURNING id`,
  );
  await pool.query(
    `INSERT INTO payments
       (reservation_id, kind, amount_minor, currency, status, base_amount_minor, exchange_rate,
        original_payment_id)
     VALUES ('res-usd', 'refund', 630, 'EUR', 'refund_completed', 35000, 0.018, $1)`,
    [payments.rows[1]?.id],
  );
  await pool.query(
    `INSERT INTO email_outbox (reservation_id, kind, dedupe_key, to_email, status, payload)
     VALUES
       ('res-usd', 'confirmed', 'usd-pending', 'guest@example.test', 'pending', $1::jsonb),
       ('res-usd', 'confirmed', 'usd-sent', 'guest@example.test', 'sent', $1::jsonb)`,
    [
      JSON.stringify({
        currency: "EGP",
        paid_currency: "USD",
        total_minor: 825800,
        old_total_minor: 800000,
        paid_minor: 600,
        rooms: 2,
        price,
      }),
    ],
  );

  await pool.query(readFileSync(join(process.cwd(), "migrations/0014_usd_only.sql"), "utf8"));

  const plan = await pool.query<{ nightly_rate_minor: string; seasonal_rates: unknown }>(
    `SELECT nightly_rate_minor::text, seasonal_rates FROM rate_plans WHERE id = 'plan-usd'`,
  );
  assert.equal(plan.rows[0]?.nightly_rate_minor, "3600");
  assert.deepEqual(plan.rows[0]?.seasonal_rates, [
    { start: "2027-01-01", end: "2027-01-10", nightlyRateMinor: 4000 },
  ]);

  const settings = await pool.query<{ service_fee_minor: string }>(
    `SELECT service_fee_minor::text FROM booking_settings WHERE id = true`,
  );
  assert.equal(settings.rows[0]?.service_fee_minor, "100");

  const reservation = await pool.query<{ price: Record<string, unknown> }>(
    `SELECT price FROM reservations WHERE id = 'res-usd'`,
  );
  assert.deepEqual(reservation.rows[0]?.price, {
    currency: "USD",
    nightly: [
      { date: "2027-02-01", rateMinor: 3600 },
      { date: "2027-02-02", rateMinor: 3600 },
    ],
    subtotalMinor: 14400,
    taxPercent: 14,
    taxMinor: 2016,
    feesMinor: 100,
    totalMinor: 16516,
    depositMinor: 4955,
    balanceMinor: 11561,
  });

  const hold = await pool.query<{ price: { currency: string; totalMinor: number } }>(
    `SELECT price FROM inventory_holds LIMIT 1`,
  );
  assert.equal(hold.rows[0]?.price.currency, "USD");
  assert.equal(hold.rows[0]?.price.totalMinor, 8308);

  const converted = await pool.query<{
    kind: string;
    amount_minor: string;
    currency: string;
    base_amount_minor: string;
    exchange_rate: string;
  }>(
    `SELECT kind, amount_minor::text, currency, base_amount_minor::text, exchange_rate::text
       FROM payments ORDER BY created_at, amount_minor`,
  );
  assert.ok(converted.rows.every((row) => row.currency === "USD"));
  assert.ok(converted.rows.every((row) => row.amount_minor === row.base_amount_minor));
  assert.ok(converted.rows.every((row) => Number(row.exchange_rate) === 1));
  assert.deepEqual(
    converted.rows.map((row) => Number(row.amount_minor)).sort((a, b) => a - b),
    [600, 700, 1000, 1400, 1400],
  );

  const emails = await pool.query<{ dedupe_key: string; payload: Record<string, unknown> }>(
    `SELECT dedupe_key, payload FROM email_outbox ORDER BY dedupe_key`,
  );
  const pending = emails.rows.find((row) => row.dedupe_key === "usd-pending")?.payload;
  const sent = emails.rows.find((row) => row.dedupe_key === "usd-sent")?.payload;
  assert.equal(pending?.currency, "USD");
  assert.equal(pending?.total_minor, 16516);
  assert.equal(pending?.old_total_minor, 16000);
  assert.equal(pending?.paid_minor, 600);
  assert.equal((pending?.price as { currency?: string } | undefined)?.currency, "USD");
  assert.equal(sent?.currency, "EGP");

  const displayRates = await pool.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'site_settings'
        AND column_name = 'display_rates'`,
  );
  assert.equal(displayRates.rowCount, 0);

  await assert.rejects(
    pool.query(
      `INSERT INTO payments
         (reservation_id, kind, amount_minor, currency, status, base_amount_minor, exchange_rate)
       VALUES ('res-usd', 'payment', 100, 'EGP', 'succeeded', 100, 1)`,
    ),
    /payments_currency_usd_only/,
  );
});
