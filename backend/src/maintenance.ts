import type { Pool, PoolClient } from "pg";
import type { MaintenanceConfig } from "./config.js";
import { audit } from "./identity.js";
import { expireAwaitingPaymentReservations } from "./booking.js";
import { purgeExpiredTrashedUsers } from "./user-trash.js";
import type { StorageService, StorageSweepResult } from "./storage.js";

/**
 * Opt-in maintenance scheduler: domain_events pruning plus the storage
 * retention/orphan sweep, on a timer.
 *
 * Safety posture (all defaults keep current staging behavior unchanged):
 * - Disabled unless MAINTENANCE_ENABLED=true. A disabled worker never
 *   touches the database or the filesystem and start() returns false.
 * - One tick at a time per process, and a PostgreSQL advisory lock across
 *   replicas: a second instance that loses the lock skips the tick.
 * - domain_events pruning goes through the bounded SECURITY DEFINER
 *   function from migration 0008. siwa_runtime still has no DELETE on the
 *   append-only log; the function enforces the retention floor and batch
 *   cap in SQL, and each tick runs at most maxBatches bounded batches.
 * - The scheduled storage sweep is dry-run unless BOTH this worker and
 *   the pre-existing STORAGE_SWEEP_DELETE_ENABLED master switch are on.
 *   runSweep rechecks the master switch itself, so this layer cannot
 *   delete on its own authority.
 * - Every completed tick writes one audit row with counts only (no file
 *   names, ids, or other PII) and reports the same summary to the log.
 */

export const MAINTENANCE_ACTOR = "maintenance-worker";

/** Advisory lock key for maintenance ticks (distinct from migrations). */
const MAINTENANCE_LOCK_KEY = 727_002;

export const DEFAULT_MAINTENANCE_CONFIG: MaintenanceConfig = {
  enabled: false,
  intervalMs: 21_600_000,
  domainEventRetentionDays: 30,
  auditRetentionDays: 2555,
  domainEventBatchSize: 1000,
  domainEventMaxBatchesPerTick: 10,
  storageSweepEnabled: true,
  storageSweepLimit: 100,
};

export interface MaintenanceTickSummary {
  /** False when the worker is disabled; nothing was touched. */
  ran: boolean;
  /** True when another replica held the advisory lock; tick skipped. */
  skippedLocked: boolean;
  /** True when a tick was already in flight in this process. */
  skippedOverlap: boolean;
  domainEventsPruned: number;
  auditEventsPruned: number;
  paymentDeadlinesExpired: number;
  /** Trash accounts hard-deleted after their 30-day retention (0042). */
  trashUsersPurged: number;
  trashPurgeSkippedLastAdmin: number;
  domainEventBatches: number;
  /** True when the batch cap was hit with a full final batch. */
  domainEventPruneTruncated: boolean;
  storageSweepRan: boolean;
  storageSweepDryRun: boolean;
  storageOrphanCandidates: number;
  storageTempCandidates: number;
  storageUnreferencedCandidates: number;
  storageDeletedOrphanFiles: number;
  storageDeletedTempFiles: number;
  storageDeletedUnreferencedObjects: number;
  storageSweepErrors: number;
  /** Section failures as machine codes only, never messages or PII. */
  errors: {
    section: "prune" | "sweep" | "audit" | "lock" | "payment_expiry" | "trash_purge";
    code: string;
  }[];
  startedAt: string;
  finishedAt: string;
}

export interface MaintenanceStatus {
  enabled: boolean;
  running: boolean;
  intervalMs: number;
  domainEventRetentionDays: number;
  auditRetentionDays: number;
  domainEventBatchSize: number;
  domainEventMaxBatchesPerTick: number;
  storageSweepEnabled: boolean;
  /** True while STORAGE_SWEEP_DELETE_ENABLED is off: sweep cannot delete. */
  storageSweepDryRun: boolean;
  lastTickAt: string | null;
  lastSummary: MaintenanceTickSummary | null;
}

export interface MaintenanceWorkerOptions {
  onSummary?: (summary: MaintenanceTickSummary) => void;
  onError?: (error: unknown) => void;
}

type SweepRunner = Pick<StorageService, "runSweep" | "sweepDeleteEnabled">;

function errorCode(error: unknown): string {
  const code = (error as { code?: unknown })?.code;
  if (typeof code === "string" && /^[A-Za-z0-9_]{1,64}$/.test(code)) return code;
  return error instanceof Error ? error.name : "unknown_error";
}

export class MaintenanceWorker {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<MaintenanceTickSummary> | null = null;
  private stopped = true;
  private lastSummary: MaintenanceTickSummary | null = null;
  readonly config: MaintenanceConfig;

  constructor(
    private readonly pool: Pool,
    private readonly storage: SweepRunner,
    config: MaintenanceConfig | undefined,
    private readonly options: MaintenanceWorkerOptions = {},
  ) {
    this.config = config ?? DEFAULT_MAINTENANCE_CONFIG;
  }

  get running(): boolean {
    return !this.stopped;
  }

  status(): MaintenanceStatus {
    return {
      enabled: this.config.enabled,
      running: this.running,
      intervalMs: this.config.intervalMs,
      domainEventRetentionDays: this.config.domainEventRetentionDays,
      auditRetentionDays: this.config.auditRetentionDays,
      domainEventBatchSize: this.config.domainEventBatchSize,
      domainEventMaxBatchesPerTick: this.config.domainEventMaxBatchesPerTick,
      storageSweepEnabled: this.config.storageSweepEnabled,
      storageSweepDryRun: !this.storage.sweepDeleteEnabled,
      lastTickAt: this.lastSummary?.finishedAt ?? null,
      lastSummary: this.lastSummary,
    };
  }

  /** Returns false when disabled; the first tick waits one full interval. */
  start(): boolean {
    if (!this.config.enabled) return false;
    if (!this.stopped) return true;
    this.stopped = false;
    this.schedule(this.config.intervalMs);
    return true;
  }

  /** Stop scheduling and wait for any in-flight tick to finish. */
  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.inFlight?.catch(() => undefined);
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.tick()
        .catch((error) => this.options.onError?.(error))
        .finally(() => this.schedule(this.config.intervalMs));
    }, delayMs);
    this.timer.unref?.();
  }

  /**
   * One bounded maintenance tick. Exposed for tests and operator
   * diagnostics. Disabled or overlapping calls are no-ops that report why;
   * a tick that loses the cross-replica advisory lock also skips cleanly.
   */
  async tick(): Promise<MaintenanceTickSummary> {
    const startedAt = new Date().toISOString();
    const blank = (): MaintenanceTickSummary => ({
      ran: false,
      skippedLocked: false,
      skippedOverlap: false,
      domainEventsPruned: 0,
      auditEventsPruned: 0,
      paymentDeadlinesExpired: 0,
      trashUsersPurged: 0,
      trashPurgeSkippedLastAdmin: 0,
      domainEventBatches: 0,
      domainEventPruneTruncated: false,
      storageSweepRan: false,
      storageSweepDryRun: !this.storage.sweepDeleteEnabled,
      storageOrphanCandidates: 0,
      storageTempCandidates: 0,
      storageUnreferencedCandidates: 0,
      storageDeletedOrphanFiles: 0,
      storageDeletedTempFiles: 0,
      storageDeletedUnreferencedObjects: 0,
      storageSweepErrors: 0,
      errors: [],
      startedAt,
      finishedAt: startedAt,
    });
    if (!this.config.enabled) return blank();
    if (this.inFlight) return { ...blank(), skippedOverlap: true };
    const run = this.runTick(blank());
    this.inFlight = run;
    try {
      const summary = await run;
      this.lastSummary = summary;
      this.options.onSummary?.(summary);
      return summary;
    } finally {
      if (this.inFlight === run) this.inFlight = null;
    }
  }

  private async runTick(summary: MaintenanceTickSummary): Promise<MaintenanceTickSummary> {
    let client: PoolClient | null = null;
    let locked = false;
    try {
      client = await this.pool.connect();
      const lock = await client.query<{ acquired: boolean }>(
        `SELECT pg_try_advisory_lock($1) AS acquired`,
        [MAINTENANCE_LOCK_KEY],
      );
      locked = lock.rows[0]?.acquired === true;
      if (!locked) {
        summary.skippedLocked = true;
        return summary;
      }
      summary.ran = true;
      await this.expirePaymentDeadlines(summary);
      await this.purgeTrash(summary);
      await this.pruneDomainEvents(summary);
      await this.pruneAuditEvents(summary);
      await this.runStorageSweep(summary);
      await this.writeAudit(summary);
      return summary;
    } catch (error) {
      // Lock acquisition itself failed (e.g. database down): report a
      // coded section error instead of crashing the scheduler loop.
      summary.errors.push({ section: "lock", code: errorCode(error) });
      return summary;
    } finally {
      summary.finishedAt = new Date().toISOString();
      if (client) {
        if (locked) {
          await client
            .query(`SELECT pg_advisory_unlock($1)`, [MAINTENANCE_LOCK_KEY])
            .catch(() => undefined);
        }
        client.release();
      }
    }
  }

  private async expirePaymentDeadlines(summary: MaintenanceTickSummary): Promise<void> {
    try {
      summary.paymentDeadlinesExpired = await expireAwaitingPaymentReservations(this.pool, 100);
    } catch (error) {
      summary.errors.push({ section: "payment_expiry", code: errorCode(error) });
    }
  }

  private async purgeTrash(summary: MaintenanceTickSummary): Promise<void> {
    try {
      const result = await purgeExpiredTrashedUsers(this.pool, {
        actorId: MAINTENANCE_ACTOR,
        trigger: "maintenance",
        limit: 50,
      });
      summary.trashUsersPurged = result.purged;
      summary.trashPurgeSkippedLastAdmin = result.skippedLastAdmin;
    } catch (error) {
      summary.errors.push({ section: "trash_purge", code: errorCode(error) });
    }
  }

  private async pruneDomainEvents(summary: MaintenanceTickSummary): Promise<void> {
    try {
      for (let batch = 0; batch < this.config.domainEventMaxBatchesPerTick; batch += 1) {
        const result = await this.pool.query<{ pruned: number }>(
          `SELECT prune_domain_events($1, $2) AS pruned`,
          [this.config.domainEventRetentionDays, this.config.domainEventBatchSize],
        );
        const pruned = Number(result.rows[0]?.pruned ?? 0);
        summary.domainEventsPruned += pruned;
        summary.domainEventBatches += 1;
        if (pruned < this.config.domainEventBatchSize) return;
      }
      summary.domainEventPruneTruncated = true;
    } catch (error) {
      summary.errors.push({ section: "prune", code: errorCode(error) });
    }
  }

  private async pruneAuditEvents(summary: MaintenanceTickSummary): Promise<void> {
    try {
      for (let batch = 0; batch < this.config.domainEventMaxBatchesPerTick; batch += 1) {
        const result = await this.pool.query<{ pruned: number }>(
          `SELECT prune_audit_events($1,$2) AS pruned`,
          [this.config.auditRetentionDays, this.config.domainEventBatchSize],
        );
        const pruned = Number(result.rows[0]?.pruned ?? 0);
        summary.auditEventsPruned += pruned;
        if (pruned < this.config.domainEventBatchSize) return;
      }
    } catch (error) {
      summary.errors.push({ section: "prune", code: errorCode(error) });
    }
  }
  private async runStorageSweep(summary: MaintenanceTickSummary): Promise<void> {
    if (!this.config.storageSweepEnabled) return;
    // Dry-run unless the pre-existing deletion master switch is on;
    // runSweep refuses a deleting run without it regardless of this flag.
    const dryRun = !this.storage.sweepDeleteEnabled;
    summary.storageSweepDryRun = dryRun;
    try {
      const result: StorageSweepResult = await this.storage.runSweep({
        dryRun,
        limit: this.config.storageSweepLimit,
        actorId: MAINTENANCE_ACTOR,
      });
      summary.storageSweepRan = true;
      summary.storageOrphanCandidates = result.orphanFiles.length;
      summary.storageTempCandidates = result.tempFiles.length;
      summary.storageUnreferencedCandidates = result.unreferencedObjects.length;
      summary.storageDeletedOrphanFiles = result.deletedOrphanFiles;
      summary.storageDeletedTempFiles = result.deletedTempFiles;
      summary.storageDeletedUnreferencedObjects = result.deletedUnreferencedObjects;
      summary.storageSweepErrors = result.errors.length;
    } catch (error) {
      summary.errors.push({ section: "sweep", code: errorCode(error) });
    }
  }

  private async writeAudit(summary: MaintenanceTickSummary): Promise<void> {
    try {
      await audit(this.pool, MAINTENANCE_ACTOR, "maintenance.tick_completed", null, {
        domainEventsPruned: summary.domainEventsPruned,
        auditEventsPruned: summary.auditEventsPruned,
        auditRetentionDays: this.config.auditRetentionDays,
        paymentDeadlinesExpired: summary.paymentDeadlinesExpired,
        trashUsersPurged: summary.trashUsersPurged,
        trashPurgeSkippedLastAdmin: summary.trashPurgeSkippedLastAdmin,
        domainEventBatches: summary.domainEventBatches,
        domainEventPruneTruncated: summary.domainEventPruneTruncated,
        domainEventRetentionDays: this.config.domainEventRetentionDays,
        storageSweepRan: summary.storageSweepRan,
        storageSweepDryRun: summary.storageSweepDryRun,
        storageOrphanCandidates: summary.storageOrphanCandidates,
        storageTempCandidates: summary.storageTempCandidates,
        storageUnreferencedCandidates: summary.storageUnreferencedCandidates,
        storageDeletedOrphanFiles: summary.storageDeletedOrphanFiles,
        storageDeletedTempFiles: summary.storageDeletedTempFiles,
        storageDeletedUnreferencedObjects: summary.storageDeletedUnreferencedObjects,
        storageSweepErrors: summary.storageSweepErrors,
        errors: summary.errors,
      });
    } catch (error) {
      summary.errors.push({ section: "audit", code: errorCode(error) });
    }
  }
}
