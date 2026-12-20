import { test } from "node:test";
import assert from "node:assert/strict";
import type { MaintenanceConfig } from "../src/config.js";
import { MaintenanceWorker } from "../src/maintenance.js";
import type { StorageSweepResult } from "../src/storage.js";

/**
 * Maintenance scheduler unit tests with fake pool/storage: disabled means
 * zero side effects, overlap and cross-replica lock skips are clean, the
 * scheduled sweep is dry-run without the deletion master switch, and
 * stop() drains an in-flight tick. Real pruning/locking against
 * PostgreSQL is covered in maintenance.test.ts.
 */

const enabledConfig: MaintenanceConfig = {
  enabled: true,
  intervalMs: 60_000,
  domainEventRetentionDays: 30,
  auditRetentionDays: 2555,
  domainEventBatchSize: 2,
  domainEventMaxBatchesPerTick: 3,
  storageSweepEnabled: true,
  storageSweepLimit: 10,
};

function sweepResult(overrides: Partial<StorageSweepResult> = {}): StorageSweepResult {
  return {
    dryRun: true,
    deleteEnabled: false,
    bucket: "site-media",
    bucketMissing: false,
    scannedFiles: 0,
    scannedObjects: 0,
    referencedObjects: 0,
    orphanFiles: [],
    tempFiles: [],
    youngOrphanFiles: 0,
    unreferencedObjects: [],
    missingFiles: [],
    skippedEntries: 0,
    truncated: false,
    deletedOrphanFiles: 0,
    deletedTempFiles: 0,
    deletedUnreferencedObjects: 0,
    errors: [],
    ...overrides,
  };
}

interface FakePool {
  queries: string[];
  connectCalls: number;
  pool: never;
}

function fakePool(options: { lockAcquired?: boolean; pruneCounts?: number[] } = {}): FakePool {
  const queries: string[] = [];
  const pruneCounts = [...(options.pruneCounts ?? [0])];
  const client = {
    query: async (sql: string) => {
      queries.push(sql);
      if (sql.includes("pg_try_advisory_lock")) {
        return { rows: [{ acquired: options.lockAcquired ?? true }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };
  const pool = {
    connect: async () => {
      fake.connectCalls += 1;
      return client;
    },
    query: async (sql: string) => {
      queries.push(sql);
      if (sql.includes("prune_domain_events")) {
        return { rows: [{ pruned: pruneCounts.shift() ?? 0 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    },
  };
  const fake: FakePool = { queries, connectCalls: 0, pool: pool as never };
  return fake;
}

test("maintenance: disabled worker does nothing and never touches pool or storage", async () => {
  const fake = fakePool();
  let sweepCalls = 0;
  const worker = new MaintenanceWorker(
    fake.pool,
    {
      sweepDeleteEnabled: true,
      runSweep: async () => {
        sweepCalls += 1;
        return sweepResult();
      },
    },
    { ...enabledConfig, enabled: false },
  );
  assert.equal(worker.start(), false);
  assert.equal(worker.running, false);
  const summary = await worker.tick();
  assert.equal(summary.ran, false);
  assert.equal(fake.connectCalls, 0);
  assert.equal(fake.queries.length, 0);
  assert.equal(sweepCalls, 0);
  assert.equal(worker.status().enabled, false);
  await worker.stop();
});

test("maintenance: absent config defaults to disabled", async () => {
  const fake = fakePool();
  const worker = new MaintenanceWorker(
    fake.pool,
    { sweepDeleteEnabled: false, runSweep: async () => sweepResult() },
    undefined,
  );
  assert.equal(worker.status().enabled, false);
  assert.equal(worker.start(), false);
  assert.equal((await worker.tick()).ran, false);
  assert.equal(fake.connectCalls, 0);
});

test("maintenance: enabled tick prunes in bounded batches and audits counts", async () => {
  const fake = fakePool({ pruneCounts: [2, 2, 1] });
  const sweepOptions: unknown[] = [];
  const worker = new MaintenanceWorker(
    fake.pool,
    {
      sweepDeleteEnabled: false,
      runSweep: async (options) => {
        sweepOptions.push(options);
        return sweepResult({
          orphanFiles: [{ name: "x.jpg", sizeBytes: 1, modifiedAt: "2026-01-01T00:00:00Z" }],
        });
      },
    },
    enabledConfig,
  );
  const summary = await worker.tick();
  assert.equal(summary.ran, true);
  assert.equal(summary.domainEventsPruned, 5);
  assert.equal(summary.trashUsersPurged, 0);
  assert.equal(summary.domainEventBatches, 3);
  assert.equal(summary.domainEventPruneTruncated, false);
  assert.equal(summary.storageSweepRan, true);
  assert.equal(summary.storageSweepDryRun, true, "no master switch means dry-run");
  assert.equal(summary.storageOrphanCandidates, 1);
  assert.equal(summary.storageDeletedOrphanFiles, 0);
  assert.deepEqual(sweepOptions, [{ dryRun: true, limit: 10, actorId: "maintenance-worker" }]);
  assert.ok(fake.queries.some((sql) => sql.includes("INSERT INTO audit_events")));
  assert.ok(fake.queries.some((sql) => sql.includes("pg_advisory_unlock")));
  assert.equal(worker.status().lastSummary?.domainEventsPruned, 5);
});

test("maintenance: batch cap truncates and reports it", async () => {
  const fake = fakePool({ pruneCounts: [2, 2, 2, 2] });
  const worker = new MaintenanceWorker(
    fake.pool,
    { sweepDeleteEnabled: false, runSweep: async () => sweepResult() },
    enabledConfig,
  );
  const summary = await worker.tick();
  assert.equal(summary.domainEventsPruned, 6, "3 batches of 2, then stop");
  assert.equal(summary.domainEventPruneTruncated, true);
});

test("maintenance: deleting sweep only when master switch is on", async () => {
  const fake = fakePool();
  const sweepOptions: { dryRun?: boolean }[] = [];
  const worker = new MaintenanceWorker(
    fake.pool,
    {
      sweepDeleteEnabled: true,
      runSweep: async (options) => {
        sweepOptions.push(options ?? {});
        return sweepResult({ dryRun: false, deleteEnabled: true, deletedOrphanFiles: 1 });
      },
    },
    enabledConfig,
  );
  const summary = await worker.tick();
  assert.equal(sweepOptions[0]?.dryRun, false);
  assert.equal(summary.storageSweepDryRun, false);
  assert.equal(summary.storageDeletedOrphanFiles, 1);
  assert.equal(worker.status().storageSweepDryRun, false);
});

test("maintenance: sweep can be opted out while pruning still runs", async () => {
  const fake = fakePool({ pruneCounts: [1] });
  let sweepCalls = 0;
  const worker = new MaintenanceWorker(
    fake.pool,
    {
      sweepDeleteEnabled: true,
      runSweep: async () => {
        sweepCalls += 1;
        return sweepResult();
      },
    },
    { ...enabledConfig, storageSweepEnabled: false },
  );
  const summary = await worker.tick();
  assert.equal(summary.domainEventsPruned, 1);
  assert.equal(summary.storageSweepRan, false);
  assert.equal(sweepCalls, 0);
});

test("maintenance: losing the advisory lock skips the tick cleanly", async () => {
  const fake = fakePool({ lockAcquired: false });
  let sweepCalls = 0;
  const worker = new MaintenanceWorker(
    fake.pool,
    {
      sweepDeleteEnabled: true,
      runSweep: async () => {
        sweepCalls += 1;
        return sweepResult();
      },
    },
    enabledConfig,
  );
  const summary = await worker.tick();
  assert.equal(summary.ran, false);
  assert.equal(summary.skippedLocked, true);
  assert.equal(sweepCalls, 0);
  assert.ok(!fake.queries.some((sql) => sql.includes("prune_domain_events")));
  assert.ok(!fake.queries.some((sql) => sql.includes("pg_advisory_unlock")));
});

test("maintenance: overlapping tick is skipped and stop drains in-flight", async () => {
  const fake = fakePool({ pruneCounts: [0] });
  let releaseSweep: (() => void) | undefined;
  const gate = new Promise<void>((resolve) => {
    releaseSweep = resolve;
  });
  const worker = new MaintenanceWorker(
    fake.pool,
    {
      sweepDeleteEnabled: false,
      runSweep: async () => {
        await gate;
        return sweepResult();
      },
    },
    enabledConfig,
  );
  const first = worker.tick();
  // Let the first tick reach the sweep gate.
  await new Promise((resolve) => setTimeout(resolve, 10));
  const overlap = await worker.tick();
  assert.equal(overlap.skippedOverlap, true);
  assert.equal(overlap.ran, false);
  let stopped = false;
  const stopping = worker.stop().then(() => {
    stopped = true;
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(stopped, false, "stop waits for the in-flight tick");
  releaseSweep?.();
  assert.equal((await first).ran, true);
  await stopping;
  assert.equal(stopped, true);
});

test("maintenance: section failures are coded, not fatal, and sweep still runs", async () => {
  const queries: string[] = [];
  const client = {
    query: async (sql: string) => {
      queries.push(sql);
      if (sql.includes("pg_try_advisory_lock")) {
        return { rows: [{ acquired: true }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  };
  const pool = {
    connect: async () => client,
    query: async (sql: string) => {
      queries.push(sql);
      if (sql.includes("prune_domain_events")) {
        throw Object.assign(new Error("permission denied for table"), { code: "42501" });
      }
      return { rows: [], rowCount: 1 };
    },
  };
  let sweepCalls = 0;
  const worker = new MaintenanceWorker(
    pool as never,
    {
      sweepDeleteEnabled: false,
      runSweep: async () => {
        sweepCalls += 1;
        return sweepResult();
      },
    },
    enabledConfig,
  );
  const summary = await worker.tick();
  assert.equal(summary.ran, true);
  assert.deepEqual(summary.errors, [{ section: "prune", code: "42501" }]);
  assert.equal(sweepCalls, 1);
  assert.ok(queries.some((sql) => sql.includes("INSERT INTO audit_events")));
});
