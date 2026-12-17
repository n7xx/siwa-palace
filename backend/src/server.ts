import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { installGracefulShutdown } from "./shutdown.js";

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

installGracefulShutdown({
  close: () => built.close(),
  log: (message) => built.app.log.info(message),
  exit: (code) => process.exit(code),
});

// Migrations are an explicit operator step as siwa_migrator
// (node dist/migrate.js); the runtime role has no DDL rights by design.
await built.storage.init().catch(() => {
  built.app.log.warn(
    "storage root not writable; uploads will fail until it is",
  );
});

// Ops posture at boot (booleans/names only, never secret values). The
// email outbox worker is the automatic consumer for booking/contact rows.
// The maintenance scheduler (domain_events pruning + storage sweep) is
// opt-in: it starts only when MAINTENANCE_ENABLED=true, and its storage
// sweep stays dry-run unless STORAGE_SWEEP_DELETE_ENABLED is also true.
built.app.log.info(
  {
    turnstileConfigured: Boolean(built.turnstile),
    emailProvider: built.emailOutbox.status().provider,
    emailDispatchConfigured: built.emailOutbox.status().configured,
    // Boolean only: proves RESEND_WEBHOOK_SECRET reached the backend
    // container (a stale Dokploy compose patch or a duplicate empty env
    // line shows up here as false) without ever logging the secret.
    resendWebhookConfigured: Boolean(config.email?.resendWebhookSecret),
    storageSweepDeleteEnabled: built.storage.sweepDeleteEnabled,
    maintenanceEnabled: built.maintenanceWorker.status().enabled,
  },
  "ops configuration",
);

const emailWorkerStarted =
  config.email?.workerEnabled !== false && built.emailWorker.start();
built.app.log.info({ emailWorkerStarted }, "email outbox worker");
const maintenanceWorkerStarted = built.maintenanceWorker.start();
built.app.log.info({ maintenanceWorkerStarted }, "maintenance worker");
await built.app.listen({ host: config.host, port: config.port });
