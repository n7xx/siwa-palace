import { test } from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { runMigrations } from "../src/db/index.js";
import {
  applyManifest,
  buildPlan,
  inventory,
  manifestSha256,
  parseBackupManifest,
  verify,
} from "../src/ops/content-reset.js";

/**
 * End-to-end cleanup against a disposable database (CI provides
 * TEST_DATABASE_URL). Skipped when no test database is configured; the
 * guard/plan logic itself is covered by content-reset-unit.test.ts.
 */
const baseUrl = process.env.TEST_DATABASE_URL;
const backupText = [
  `created_at=${new Date(Date.now() - 60_000).toISOString().replace(/\.\d+Z$/, "Z")}`,
  "format=siwa-backup-v1",
  "encryption=none",
  `file=database.dump sha256=${"a".repeat(64)} bytes=123`,
  `file=storage.tar.gz sha256=${"b".repeat(64)} bytes=456`,
  "",
].join("\n");

test(
  "content reset inventory/plan/dry-run/apply/verify on a disposable database",
  { skip: baseUrl ? false : "TEST_DATABASE_URL not set" },
  async () => {
    const admin = new Pool({ connectionString: baseUrl });
    const dbName = "siwa_content_reset_test";
    await admin.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();

    const url = new URL(baseUrl as string);
    url.pathname = `/${dbName}`;
    const pool = new Pool({ connectionString: url.toString() });
    try {
      await runMigrations(pool);
      await pool.query(
        `INSERT INTO "user" (id, name, email, email_verified) VALUES
           ('admin-1', 'Owner', 'nvshvvt@gmail.com', true),
           ('admin-2', 'Owner Two', 'nashaatfathy878@gmail.com', true),
           ('gmail-guest', 'Real Guest', 'real.guest@gmail.com', true),
           ('fake-user', 'Synthetic Probe', 'probe@example.invalid', false)`,
      );
      await pool.query(
        `INSERT INTO user_roles (user_id, role) VALUES
           ('admin-1', 'admin'), ('admin-2', 'admin'), ('fake-user', 'staff')`,
      );
      await pool.query(
        `INSERT INTO session (id, expires_at, token, user_id)
         VALUES ('s1', now() + interval '1 day', 'token-1', 'fake-user')`,
      );
      await pool.query(
        `INSERT INTO room_categories (id, name, max_occupancy, archived, is_test, active) VALUES
           ('cat-single', '{"en":"Single"}', 1, false, false, true),
           ('cat-double', '{"en":"Double"}', 2, false, false, true),
           ('cat-triple', '{"en":"Triple"}', 3, false, false, true),
           ('cat-old', '{"en":"Family"}', 4, true, false, false)`,
      );
      await pool.query(
        `INSERT INTO physical_rooms (id, category_id, label) VALUES ('room-1', 'cat-double', '101')`,
      );
      await pool.query(
        `INSERT INTO rate_plans (id, category_id, name, nightly_rate_minor)
         VALUES ('plan-1', 'cat-double', '{"en":"Standard"}', 10000)`,
      );
      await pool.query(
        `INSERT INTO reservations
           (id, reference, category_id, room_id, rate_plan_id, check_in, check_out, nights,
            rooms, adults, guest_name, guest_email, guest_user_id, status, price, rate_plan_snapshot)
         VALUES ('res-fake', 'SP-TEST01', 'cat-double', 'room-1', 'plan-1',
                 '2027-01-01', '2027-01-02', 1, 1, 1, 'Synthetic', 'a@example.invalid',
                 'fake-user', 'confirmed', '{}', '{}')`,
      );
      await pool.query(
        `INSERT INTO payments
           (id, reservation_id, kind, amount_minor, currency, status, base_amount_minor, exchange_rate)
         VALUES ('pay-fake', 'res-fake', 'payment', 1000, 'USD', 'succeeded', 1000, 1)`,
      );
      const storage = await pool.query<{ id: string }>(
        `INSERT INTO storage_objects (bucket, object_key, content_type, size_bytes, sha256)
         VALUES ('site-media', 'fake.jpg', 'image/jpeg', 10, $1) RETURNING id::text AS id`,
        ["a".repeat(64)],
      );
      await pool.query(
        `INSERT INTO gallery_items (id, url, storage_object_id)
         VALUES ('gal-1', $2, $1)`,
        [storage.rows[0]?.id, `storage://${storage.rows[0]?.id}`],
      );

      const manifest = await inventory(pool, {
        environment: "production",
        backup: parseBackupManifest(backupText, "siwa-backup-test"),
      });
      manifest.approvals.keepUserEmails = ["real.guest@gmail.com"];
      const plan = buildPlan(manifest);
      assert.deepEqual(plan.errors, []);
      assert.equal(plan.expectedCountsAfter["room_categories"], 3);
      assert.equal(plan.expectedCountsAfter["user"], 3);

      const dry = await applyManifest(pool, manifest);
      assert.equal(dry.dryRun, true);
      const stillThere = await pool.query(`SELECT count(*)::int AS n FROM "user"`);
      assert.equal(stillThere.rows[0].n, 4);

      const applied = await applyManifest(pool, manifest, {
        confirm: manifestSha256(manifest),
        backupManifestText: backupText,
        maintenanceConfirmed: true,
      });
      assert.equal(applied.dryRun, false);
      assert.equal(applied.countsAfter?.["user"], 3);
      assert.equal(applied.countsAfter?.["room_categories"], 3);
      assert.equal(applied.countsAfter?.["physical_rooms"], 0);
      assert.equal(applied.countsAfter?.["reservations"], 0);
      assert.equal(applied.countsAfter?.["payments"], 0);
      assert.equal(applied.countsAfter?.["gallery_items"], 0);
      assert.equal(applied.countsAfter?.["storage_objects"], 0);

      const audit = await pool.query(
        `SELECT count(*)::int AS n FROM audit_events WHERE action = 'ops.content_reset'`,
      );
      assert.equal(audit.rows[0].n, 1);

      const verified = await verify(pool, "production", manifest);
      assert.deepEqual(verified.problems, []);
      assert.equal(verified.ok, true);
    } finally {
      await pool.end();
      const cleanup = new Pool({ connectionString: baseUrl });
      await cleanup.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
      await cleanup.end();
    }
  },
);
