import { loadMigrationConfig } from "./config.js";
import { createPool, runMigrations } from "./db/index.js";

// Migrations run as siwa_migrator (object owner) via MIGRATION_DATABASE_URL,
// never as the DML-only runtime role. See db/bootstrap-roles.sql.
const config = loadMigrationConfig();
const pool = createPool(config.databaseUrl, {
  max: 2,
  statementTimeoutMs: 0,
  queryTimeoutMs: 0,
  idleInTransactionTimeoutMs: 0,
  // Advisory-lock acquisition is bounded by runMigrations itself; a pool
  // lock_timeout would also cut DDL lock waits the runner budgets at 5 s
  // per migration transaction.
  lockTimeoutMs: 0,
  applicationName: "siwa-migrator",
});
try {
  const result = await runMigrations(pool);
  console.log(JSON.stringify(result));
  if (config.bootstrapTokenSha256) {
    await pool.query(
      `INSERT INTO bootstrap_state (id, status, token_hash) VALUES (1, 'unclaimed', $1)
       ON CONFLICT (id) DO NOTHING`,
      [config.bootstrapTokenSha256],
    );
    console.log("bootstrap_state seeded (unclaimed) if it did not exist");
  }
} finally {
  await pool.end();
}
