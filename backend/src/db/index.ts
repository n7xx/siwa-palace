import { Pool, type PoolConfig } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { schema } from "./schema.js";

export type Db = NodePgDatabase<typeof schema>;

export interface PoolOptions {
  max?: number;
  statementTimeoutMs?: number;
  queryTimeoutMs?: number;
  idleInTransactionTimeoutMs?: number;
  lockTimeoutMs?: number;
  applicationName?: string;
}

/**
 * Runtime pool defaults. Every wait is bounded so a dead or saturated
 * database fails requests fast instead of piling up sockets behind it:
 * connect 5 s, lock wait 5 s (a transaction queued behind another writer
 * must fail visibly instead of holding its pool slot for the full statement
 * budget), server statement 15 s, client query 20 s, idle-in-transaction
 * 30 s (a leaked transaction must not hold locks or a pool slot forever).
 * The SSE LISTEN client is the one deliberate exception: it holds no
 * transaction, so idle-in-transaction does not apply to it. It does occupy
 * one pool slot for the life of the process, so usable query concurrency
 * is max - 1 while any SSE client is connected.
 *
 * Sizing: max 8 against the siwa_runtime CONNECTION LIMIT 20
 * (bootstrap-roles.sql) keeps two instances during a rolling restart at
 * 16 connections, leaving headroom instead of saturating the role limit
 * exactly (the previous default of 10 did saturate it: 2 x 10 = 20, so
 * the next connection was refused by PostgreSQL rather than queued in
 * the pool). loadConfig caps DB_POOL_MAX at 9 for the same reason;
 * raising it further requires raising the role limit first.
 */
export function poolConfig(databaseUrl: string, options: PoolOptions = {}): PoolConfig {
  return {
    connectionString: databaseUrl,
    max: options.max ?? 8,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    // Recycle clients periodically so a silently broken socket or a
    // changed server-side setting cannot pin a connection forever.
    maxUses: 7_500,
    statement_timeout: options.statementTimeoutMs ?? 15_000,
    query_timeout: options.queryTimeoutMs ?? 20_000,
    idle_in_transaction_session_timeout: options.idleInTransactionTimeoutMs ?? 30_000,
    lock_timeout: options.lockTimeoutMs ?? 5_000,
    application_name: options.applicationName ?? "siwa-backend",
  };
}

const POOL_ERROR_HANDLER = Symbol.for("siwa.poolErrorHandler");

/**
 * An idle-client error (database restart, network drop) is emitted on the
 * pool; with no listener Node treats it as an uncaught exception and the
 * process dies. Log the error class only (messages can carry connection
 * details) and let the pool replace the client on the next checkout.
 */
export function attachPoolErrorHandler(
  pool: Pool,
  log: (message: string) => void = (message) => console.error(message),
): void {
  const marked = pool as Pool & Record<symbol, boolean>;
  if (marked[POOL_ERROR_HANDLER]) return;
  marked[POOL_ERROR_HANDLER] = true;
  pool.on("error", (error: Error & { code?: string }) => {
    log(`postgres pool idle-client error code=${error.code ?? "unknown"}`);
  });
}

export function createPool(databaseUrl: string, options: PoolOptions = {}): Pool {
  const pool = new Pool(poolConfig(databaseUrl, options));
  attachPoolErrorHandler(pool);
  return pool;
}

export function createDb(pool: Pool): Db {
  return drizzle(pool, { schema });
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "migrations");

export interface MigrationResult {
  applied: string[];
  alreadyApplied: string[];
}

const MIGRATION_FILE = /^(\d{4})_[a-z0-9_]+\.sql$/;

/**
 * Validate the migration set before touching the database: names must be
 * NNNN_name.sql and prefixes unique, so ordering is unambiguous and a
 * stray .sql file cannot silently become a migration.
 */
export function validateMigrationFiles(files: string[]): string[] {
  const sorted = [...files].sort();
  const seen = new Set<string>();
  for (const [index, file] of sorted.entries()) {
    const match = MIGRATION_FILE.exec(file);
    if (!match) {
      throw new Error(`Migration file ${file} does not match NNNN_name.sql; refusing to run`);
    }
    if (seen.has(match[1] as string)) {
      throw new Error(`Duplicate migration prefix ${match[1]}; refusing to run`);
    }
    seen.add(match[1] as string);
    // Contiguous from 0001: a gap means a migration file was deleted or
    // renamed after later files shipped, which would silently skip schema
    // steps on a fresh database while existing databases look fine.
    const expected = String(index + 1).padStart(4, "0");
    if (match[1] !== expected) {
      throw new Error(
        `Migration sequence gap: expected prefix ${expected}, found ${match[1]} (${file}); refusing to run`,
      );
    }
  }
  return sorted;
}

/**
 * Forward-only SQL migrations. Each file runs in its own transaction under
 * an advisory lock; applied files are recorded with a SHA-256 checksum and
 * a changed checksum aborts the run instead of silently drifting.
 *
 * Timeouts: acquiring the advisory lock is bounded (10 s) so a stuck
 * migrator fails the deploy step visibly instead of hanging it. Inside a
 * migration transaction, lock_timeout is 5 s (fail rather than queue
 * behind application traffic holding ACCESS SHARE) while statement_timeout
 * is disabled, because a legitimate index build on a grown table may run
 * longer than the runtime budget. That also means CREATE INDEX here takes
 * a write lock for its duration: on large production tables, add indexes
 * CONCURRENTLY in a separately reviewed operator step instead (see
 * docs/database-review.md).
 */
export async function runMigrations(
  pool: Pool,
  dir: string = MIGRATIONS_DIR,
): Promise<MigrationResult> {
  const files = validateMigrationFiles((await readdir(dir)).filter((f) => f.endsWith(".sql")));
  const client = await pool.connect();
  const applied: string[] = [];
  const alreadyApplied: string[] = [];
  let locked = false;
  try {
    await client.query("SET statement_timeout = '10s'");
    await client.query("SELECT pg_advisory_lock($1)", [727_001]);
    locked = true;
    await client.query("SET statement_timeout = '0'");
    await client.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name text PRIMARY KEY,
         checksum text NOT NULL,
         applied_at timestamptz NOT NULL DEFAULT now()
       )`,
    );
    // An applied migration missing from disk means this build is older than
    // the database (or a file was deleted). Running anyway would let new
    // code start against a schema it does not know; refuse instead.
    const appliedRows = await client.query<{ name: string }>(
      "SELECT name FROM schema_migrations ORDER BY name",
    );
    const known = new Set(files);
    for (const row of appliedRows.rows) {
      if (!known.has(row.name)) {
        throw new Error(
          `Database has applied migration ${row.name} that is not in this build; refusing to run`,
        );
      }
    }
    for (const file of files) {
      const sql = await readFile(join(dir, file), "utf8");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const existing = await client.query<{ checksum: string }>(
        "SELECT checksum FROM schema_migrations WHERE name = $1",
        [file],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].checksum !== checksum) {
          throw new Error(
            `Migration ${file} was already applied with a different checksum; refusing to continue`,
          );
        }
        alreadyApplied.push(file);
        continue;
      }
      await client.query("BEGIN");
      try {
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '0'");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [
          file,
          checksum,
        ]);
        await client.query("COMMIT");
        applied.push(file);
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw new Error(
          `Migration ${file} failed and was rolled back: ${(error as Error).message}`,
        );
      }
    }
  } finally {
    if (locked) {
      await client.query("SELECT pg_advisory_unlock($1)", [727_001]).catch(() => undefined);
    }
    client.release();
  }
  return { applied, alreadyApplied };
}
