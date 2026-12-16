import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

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

// Migrations are an explicit operator step as siwa_migrator
// (node dist/migrate.js); the runtime role has no DDL rights by design.
await built.storage.init().catch(() => {
  built.app.log.warn("storage root not writable; uploads will fail until it is");
});

// Ops posture at boot (booleans/names only, never secret values). The
// email outbox worker is the automatic consumer for booking/contact rows;
// storage sweep remains an explicit admin action.
built.app.log.info(
  {
    turnstileConfigured: Boolean(built.turnstile),
    emailProvider: built.emailOutbox.status().provider,
    emailDispatchConfigured: built.emailOutbox.status().configured,
    storageSweepDeleteEnabled: built.storage.sweepDeleteEnabled,
  },
  "ops configuration",
);

const emailWorkerStarted = config.email?.workerEnabled !== false && built.emailWorker.start();
built.app.log.info({ emailWorkerStarted }, "email outbox worker");
await built.app.listen({ host: config.host, port: config.port });
