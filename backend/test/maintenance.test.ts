import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import type { BackendConfig, MaintenanceConfig } from "../src/config.js";
import { createPool, runMigrations } from "../src/db/index.js";
import { MaintenanceWorker } from "../src/maintenance.js";
import { StorageService } from "../src/storage.js";

/**
 * Maintenance scheduler integration tests on a disposable PostgreSQL 18
 * cluster with synthetic data only: bounded domain_events pruning through
 * the migration-0008 SECURITY DEFINER function (siwa_runtime still cannot
 * DELETE the append-only log directly), advisory-lock skip, idempotence,
 * and the scheduled storage sweep staying dry-run without the deletion
 * master switch.
 */
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-maintenance-test-runtime-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 20000 + ((process.pid + 7) % 40000);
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

const baseConfig: BackendConfig = {
  databaseUrl: "postgresql://postgres@/unused",
  authSecret: "synthetic-test-secret-at-least-32-characters",
  appOrigin: "https://app.siwa.test",
  host: "127.0.0.1",
  port: 3001,
  nodeEnv: "test",
  appEnv: "development",
  secureCookies: true,
  storageRoot: join(ROOT, "storage"),
  storageSweepDeleteEnabled: false,
};

const maintenanceConfig: MaintenanceConfig = {
  enabled: true,
  intervalMs: 60_000,
  domainEventRetentionDays: 30,
  auditRetentionDays: 2555,
  domainEventBatchSize: 2,
  domainEventMaxBatchesPerTick: 10,
  storageSweepEnabled: true,
  storageSweepLimit: 100,
};

before(async () => {
  assert.ok(
    existsSync(join(BIN, "initdb")),
    `PostgreSQL binaries not found in ${BIN}; set TEST_PG_BIN`,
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
  asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_maintenance_test"]);
  pool = createPool(`postgresql://postgres@/siwa_maintenance_test?host=${SOCK}&port=${PORT}`, {
    max: 5,
  });
  await runMigrations(pool);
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

async function seedEvents(expired: number, recent: number): Promise<void> {
  for (let i = 0; i < expired; i += 1) {
    await pool.query(
      `INSERT INTO domain_events (audience, resource, action, subject_id, created_at)
       VALUES ('public', 'occupancy', 'changed', $1, now() - interval '90 days')`,
      [`expired-${i}`],
    );
  }
  for (let i = 0; i < recent; i += 1) {
    await pool.query(
      `INSERT INTO domain_events (audience, resource, action, subject_id, created_at)
       VALUES ('public', 'occupancy', 'changed', $1, now() - interval '1 day')`,
      [`recent-${i}`],
    );
  }
}

async function eventCount(subjectPrefix: string): Promise<number> {
  const result = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM domain_events WHERE subject_id LIKE $1`,
    [`${subjectPrefix}%`],
  );
  return result.rows[0]?.n ?? 0;
}

test("maintenance: tick prunes only expired events in bounded batches, idempotently", async () => {
  await seedEvents(5, 3);
  const storage = new StorageService(pool, baseConfig);
  await storage.init();
  const worker = new MaintenanceWorker(pool, storage, maintenanceConfig);

  const summary = await worker.tick();
  assert.equal(summary.ran, true);
  assert.deepEqual(summary.errors, []);
  assert.equal(summary.domainEventsPruned, 5);
  assert.equal(summary.domainEventBatches, 3, "batches of 2, 2, 1");
  assert.equal(await eventCount("expired-"), 0);
  assert.equal(await eventCount("recent-"), 3, "recent events preserved for SSE replay");

  const again = await worker.tick();
  assert.equal(again.domainEventsPruned, 0, "second tick is a no-op prune");
  assert.equal(await eventCount("recent-"), 3);

  const audits = await pool.query<{ detail: Record<string, unknown> }>(
    `SELECT detail FROM audit_events
      WHERE action = 'maintenance.tick_completed' AND actor_id = 'maintenance-worker'
      ORDER BY id`,
  );
  assert.equal(audits.rows.length, 2);
  assert.equal(audits.rows[0]?.detail.domainEventsPruned, 5);
  assert.equal(audits.rows[0]?.detail.storageSweepDryRun, true);
});

test("maintenance: runtime role still cannot delete domain_events directly", async () => {
  await pool.query(`ALTER ROLE siwa_runtime LOGIN`);
  const runtime = new Pool({
    connectionString: `postgresql://siwa_runtime@/siwa_maintenance_test?host=${SOCK}&port=${PORT}`,
    max: 2,
  });
  try {
    await seedEvents(2, 0);
    await assert.rejects(runtime.query(`DELETE FROM domain_events`), /permission/);
    await assert.rejects(
      runtime.query(`UPDATE domain_events SET action = 'changed'`),
      /permission/,
    );
    // The only path is the bounded definer function, with its own floors.
    await assert.rejects(runtime.query(`SELECT prune_domain_events(1, 10)`), /retention_days/);
    await assert.rejects(runtime.query(`SELECT prune_domain_events(30, 10001)`), /batch_size/);
    const pruned = await runtime.query<{ pruned: number }>(
      `SELECT prune_domain_events(30, 1) AS pruned`,
    );
    assert.equal(pruned.rows[0]?.pruned, 1, "batch bound honored for the runtime role");
    assert.equal(await eventCount("expired-"), 1);
    // Storage metadata: runtime keeps its normal DML grant (admin delete
    // endpoint depends on it); sweep deletion is gated in app config.
    const priv = await runtime.query<{ can_delete: boolean }>(
      `SELECT has_table_privilege('siwa_runtime', 'storage_objects', 'DELETE') AS can_delete`,
    );
    assert.equal(priv.rows[0]?.can_delete, true);
  } finally {
    await runtime.end();
  }
});

test("maintenance: tick skips while another session holds the advisory lock", async () => {
  const holder = await pool.connect();
  try {
    await holder.query(`SELECT pg_advisory_lock($1)`, [727_002]);
    const storage = new StorageService(pool, baseConfig);
    const worker = new MaintenanceWorker(pool, storage, maintenanceConfig);
    const summary = await worker.tick();
    assert.equal(summary.skippedLocked, true);
    assert.equal(summary.ran, false);
    assert.equal(await eventCount("expired-"), 1, "nothing pruned while locked out");
  } finally {
    await holder.query(`SELECT pg_advisory_unlock($1)`, [727_002]).catch(() => undefined);
    holder.release();
  }
});

test("maintenance: scheduled sweep is dry-run without master switch, deletes with both", async () => {
  const bucketDir = join(ROOT, "storage", "site-media");
  mkdirSync(bucketDir, { recursive: true });
  const orphanPath = join(bucketDir, "maintenance-orphan.jpg");
  writeFileSync(orphanPath, "synthetic");
  const old = new Date(Date.now() - 72 * 3600_000);
  utimesSync(orphanPath, old, old);

  const dryStorage = new StorageService(pool, { ...baseConfig, storageSweepDeleteEnabled: false });
  const dryWorker = new MaintenanceWorker(pool, dryStorage, maintenanceConfig);
  const dry = await dryWorker.tick();
  assert.equal(dry.storageSweepDryRun, true);
  assert.ok(dry.storageOrphanCandidates >= 1);
  assert.equal(dry.storageDeletedOrphanFiles, 0);
  assert.ok(existsSync(orphanPath), "dry-run scheduled sweep deletes nothing");

  const deleteStorage = new StorageService(pool, {
    ...baseConfig,
    storageSweepDeleteEnabled: true,
  });
  const deleteWorker = new MaintenanceWorker(pool, deleteStorage, maintenanceConfig);
  const real = await deleteWorker.tick();
  assert.equal(real.storageSweepDryRun, false);
  assert.equal(real.storageDeletedOrphanFiles, 1);
  assert.ok(!existsSync(orphanPath), "both switches on: candidate deleted");

  const sweepAudits = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM audit_events
      WHERE action = 'storage.sweep_completed' AND actor_id = 'maintenance-worker'`,
  );
  assert.equal(sweepAudits.rows[0]?.n, 1);
});
