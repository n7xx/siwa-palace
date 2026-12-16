import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./db/index.js";

const config = loadConfig();
const built = buildApp(config, { logger: true });

// Seed the one-time bootstrap row from the operator-provided hash, if set.
// The raw token is never known to the server.
if (config.bootstrapTokenSha256) {
  await built.pool
    .query(
      `INSERT INTO bootstrap_state (id, status, token_hash) VALUES (1, 'unclaimed', $1)
     ON CONFLICT (id) DO NOTHING`,
      [config.bootstrapTokenSha256],
    )
    .catch(() => {
      built.app.log.warn("bootstrap_state not seeded; run migrations first");
    });
}

const shutdown = async (signal: string) => {
  built.app.log.info({ signal }, "shutting down");
  await built.close();
  process.exit(0);
};
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

if (process.env.RUN_MIGRATIONS_ON_BOOT === "1") {
  const result = await runMigrations(built.pool);
  built.app.log.info(result, "migrations");
}

await built.app.listen({ host: config.host, port: config.port });
