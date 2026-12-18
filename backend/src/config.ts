export interface SocialProviderConfig {
  clientId: string;
  clientSecret: string;
}

export type AppEnv = "development" | "staging" | "production";

/**
 * Canonical public origin for each deployed environment. Staging and
 * production must never share an origin: invitation, auth and email links
 * are built from APP_ORIGIN, so a copied production value on staging would
 * silently send staging invitees to the production site (and vice versa).
 */
export const APP_ENV_ORIGINS = {
  staging: "https://staging.siwapalace.com",
  production: "https://siwapalace.com",
} as const;
export type TurnstileMode = "live" | "test";

export interface TurnstileConfig {
  /** Public site key (also exposed to the browser as VITE_TURNSTILE_SITE_KEY). */
  siteKey: string;
  /** Server-only secret. Never sent to the browser or logged. */
  secretKey: string;
  /** Hostnames accepted in a siteverify response; defaults to APP_ORIGIN's. */
  allowedHostnames: string[];
  /** Widget actions accepted by the legacy captcha adapter. */
  allowedActions: string[];
  /**
   * `test` is accepted only for the official Cloudflare dummy pair on an
   * explicit staging deployment. It is never a general captcha bypass.
   */
  mode: TurnstileMode;
}

/** Official Cloudflare Turnstile dummy pair (always passes). Public test values. */
export const TURNSTILE_TEST_SITE_KEY = "1x00000000000000000000AA";
export const TURNSTILE_TEST_SECRET_KEY = "1x0000000000000000000000000000000AA";
const TURNSTILE_DUMMY_SITE_KEYS = new Set([
  TURNSTILE_TEST_SITE_KEY,
  "2x00000000000000000000AB",
  "1x00000000000000000000BB",
  "2x00000000000000000000BB",
  "3x00000000000000000000FF",
]);
const TURNSTILE_DUMMY_SECRET_KEYS = new Set([
  TURNSTILE_TEST_SECRET_KEY,
  "2x0000000000000000000000000000000AA",
  "3x0000000000000000000000000000000AA",
]);

export type EmailProvider = "none" | "mock" | "resend";

export interface EmailConfig {
  /**
   * `none` (default) fails closed and outbox rows stay pending. `resend`
   * sends through Resend and requires an API key plus sender together.
   * `mock` records sends in memory and is refused in production.
   */
  provider: EmailProvider;
  from?: string;
  /** Server-only Resend credential. Never sent to the browser or logged. */
  resendApiKey?: string;
  /**
   * Resend webhook endpoint signing secret (`whsec_...`). Absent means the
   * webhook route fails closed (503) and no bounce is recorded live.
   */
  resendWebhookSecret?: string;
  /** Automatic outbox worker switch. Defaults to true when a provider is configured. */
  workerEnabled?: boolean;
  /** Poll interval for due outbox rows. */
  workerIntervalMs?: number;
  /** Maximum rows claimed per worker batch. */
  workerBatchSize?: number;
}

export interface MaintenanceConfig {
  /**
   * Master switch for the scheduled maintenance worker (domain_events
   * pruning + storage sweep). Default false: nothing runs on a timer
   * until an operator explicitly enables it (owner gate).
   */
  enabled: boolean;
  /** Delay between maintenance ticks; also the delay before the first. */
  intervalMs: number;
  /** Days a domain_events row is kept for SSE replay before pruning. */
  domainEventRetentionDays: number;
  auditRetentionDays: number;
  /** Maximum domain_events rows deleted per prune batch. */
  domainEventBatchSize: number;
  /** Maximum prune batches per tick, so one tick's work stays bounded. */
  domainEventMaxBatchesPerTick: number;
  /**
   * Include the storage sweep in each tick. Defaults to true, but the
   * sweep stays dry-run unless STORAGE_SWEEP_DELETE_ENABLED is also true.
   */
  storageSweepEnabled: boolean;
  /** Per-category candidate cap for the scheduled storage sweep. */
  storageSweepLimit: number;
}

export interface BackendConfig {
  databaseUrl: string;
  authSecret: string;
  appOrigin: string;
  host: string;
  port: number;
  nodeEnv: string;
  appEnv: AppEnv;
  secureCookies: boolean;
  google?: SocialProviderConfig;
  apple?: SocialProviderConfig;
  bootstrapTokenSha256?: string;
  /** Staging-only dashboard login hash; never set in production. */
  stagingAccessPasswordSha256?: string;
  /** Private filesystem root for storage binaries (never web-served directly). */
  storageRoot?: string;
  /** Optional dedicated HMAC key for signed storage URLs (32+ chars). */
  storageSigningSecret?: string;
  /** Minimum age before an on-disk file with no metadata row is an orphan. */
  storageOrphanMinAgeHours?: number;
  /** Days an unreferenced storage object is kept before sweep eligibility. */
  storageUnreferencedRetentionDays?: number;
  /**
   * Master switch for destructive storage sweeps. Default false: the sweep
   * endpoint is dry-run only until an operator explicitly enables deletion.
   */
  storageSweepDeleteEnabled?: boolean;
  /** Absent means captcha stays fail-closed (503 on public submissions). */
  turnstile?: TurnstileConfig;
  email?: EmailConfig;
  /** PostgreSQL pool ceiling (DB_POOL_MAX, default 8, cap 9). Two
   *  instances during a rolling restart must stay under the siwa_runtime
   *  CONNECTION LIMIT 20; scale-out must re-budget both together. */
  dbPoolMax?: number;
  /** Server-side statement timeout for runtime queries (ms). */
  dbStatementTimeoutMs?: number;
  /** Client-side query timeout for runtime queries (ms). */
  dbQueryTimeoutMs?: number;
  /** Kill transactions idle too long so locks/pool slots cannot leak. */
  dbIdleInTransactionTimeoutMs?: number;
  /** Bound lock waits so a queued writer fails instead of pinning a slot. */
  dbLockTimeoutMs?: number;
  /** Pino log level (LOG_LEVEL). */
  logLevel?: string;
  /** Scheduled maintenance worker; disabled unless explicitly enabled. */
  maintenance?: MaintenanceConfig;
}

export interface MigrationConfig {
  databaseUrl: string;
  bootstrapTokenSha256?: string;
}

function databaseUsername(databaseUrl: string): string {
  try {
    return decodeURIComponent(new URL(databaseUrl).username);
  } catch {
    // libpq socket URLs (postgresql://user@/db?host=/path) are valid for pg
    // but not for the WHATWG URL parser.
    return decodeURIComponent(/^postgres(?:ql)?:\/\/([^:@/?]+)/.exec(databaseUrl)?.[1] ?? "");
  }
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function optionalPair(
  env: NodeJS.ProcessEnv,
  idName: string,
  secretName: string,
): SocialProviderConfig | undefined {
  const clientId = env[idName]?.trim();
  const clientSecret = env[secretName]?.trim();
  if (!clientId && !clientSecret) return undefined;
  if (!clientId || !clientSecret) {
    throw new Error(`${idName} and ${secretName} must be set together or both left empty`);
  }
  return { clientId, clientSecret };
}

function optionalBoolean(env: NodeJS.ProcessEnv, name: string): boolean {
  const raw = env[name]?.trim().toLowerCase();
  if (!raw) return false;
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`${name} must be "true" or "false"`);
}

function boundedInteger(
  env: NodeJS.ProcessEnv,
  name: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

function csvList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Turnstile is all-or-nothing like the social providers: a half-configured
 * pair is a startup error, and no pair at all keeps public forms fail-closed
 * rather than silently unprotected.
 */
function appEnvConfig(env: NodeJS.ProcessEnv, nodeEnv: string): AppEnv {
  const raw = env.APP_ENV?.trim().toLowerCase();
  if (!raw) return nodeEnv === "production" ? "production" : "development";
  if (raw !== "development" && raw !== "staging" && raw !== "production") {
    throw new Error('APP_ENV must be "development", "staging", or "production"');
  }
  return raw;
}

function turnstileConfig(
  env: NodeJS.ProcessEnv,
  origin: URL,
  appEnv: AppEnv,
): TurnstileConfig | undefined {
  const modeRaw = env.TURNSTILE_MODE?.trim().toLowerCase() || "live";
  if (modeRaw !== "live" && modeRaw !== "test") {
    throw new Error('TURNSTILE_MODE must be "live" or "test"');
  }
  const mode = modeRaw as TurnstileMode;
  const siteKey = env.TURNSTILE_SITE_KEY?.trim();
  const secretKey = env.TURNSTILE_SECRET_KEY?.trim();
  if (!siteKey && !secretKey) {
    if (mode === "test") {
      throw new Error("TURNSTILE_MODE=test requires the official Cloudflare dummy key pair");
    }
    return undefined;
  }
  if (!siteKey || !secretKey) {
    throw new Error(
      "TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set together or both left empty",
    );
  }
  const allowedHostnames = csvList(env.TURNSTILE_ALLOWED_HOSTNAMES);
  for (const hostname of allowedHostnames) {
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(hostname)) {
      throw new Error("TURNSTILE_ALLOWED_HOSTNAMES must be comma-separated hostnames");
    }
  }
  const allowedActions = csvList(env.TURNSTILE_ALLOWED_ACTIONS);
  for (const action of allowedActions) {
    if (!/^[a-z0-9_-]{1,64}$/.test(action)) {
      throw new Error("TURNSTILE_ALLOWED_ACTIONS must be comma-separated action names");
    }
  }
  const dummySite = TURNSTILE_DUMMY_SITE_KEYS.has(siteKey);
  const dummySecret = TURNSTILE_DUMMY_SECRET_KEYS.has(secretKey);
  if (mode === "test") {
    const stagingHostname =
      origin.hostname === "staging.siwapalace.com" || origin.hostname.startsWith("staging.");
    if (appEnv !== "staging" || !stagingHostname) {
      throw new Error("TURNSTILE_MODE=test is only allowed on an explicit staging deployment");
    }
    if (siteKey !== TURNSTILE_TEST_SITE_KEY || secretKey !== TURNSTILE_TEST_SECRET_KEY) {
      throw new Error("TURNSTILE_MODE=test requires the official Cloudflare dummy key pair");
    }
  } else if (dummySite || dummySecret) {
    throw new Error(
      "Cloudflare Turnstile dummy keys are refused unless TURNSTILE_MODE=test on staging",
    );
  }
  return {
    siteKey,
    secretKey,
    allowedHostnames: allowedHostnames.length ? allowedHostnames : [origin.hostname],
    allowedActions: allowedActions.length ? allowedActions : ["booking", "contact"],
    mode,
  };
}

export const EMAIL_FROM_DISPLAY_NAME = "siwapalace.com-noreply";
export const EMAIL_FROM_ADDRESS = "no-reply@siwapalace.com";
export const EMAIL_FROM = `${EMAIL_FROM_DISPLAY_NAME} <${EMAIL_FROM_ADDRESS}>`;

export function normalizeEmailFrom(value: string): string {
  const trimmed = value.trim();
  const plain = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/;
  const named = /^([^<>\r\n]{1,80})\s*<([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>$/;
  const match = trimmed.match(named);
  const address = match?.[2] ?? trimmed;
  if (trimmed.length > 320 || (!plain.test(trimmed) && !match)) {
    throw new Error("EMAIL_FROM must be an email address or Name <email@example.com>");
  }
  if (address.toLowerCase() === EMAIL_FROM_ADDRESS) return EMAIL_FROM;
  return match ? `${match[1]!.trim()} <${address}>` : address;
}

function emailConfig(env: NodeJS.ProcessEnv, nodeEnv: string): EmailConfig {
  const providerRaw = env.EMAIL_PROVIDER?.trim().toLowerCase() || "none";
  if (providerRaw !== "none" && providerRaw !== "mock" && providerRaw !== "resend") {
    throw new Error('EMAIL_PROVIDER must be "none", "mock", or "resend"');
  }
  const provider = providerRaw as EmailProvider;
  if (provider === "mock" && nodeEnv === "production") {
    throw new Error("EMAIL_PROVIDER=mock is refused in production");
  }
  const rawFrom = env.EMAIL_FROM?.trim() || undefined;
  const from = rawFrom ? normalizeEmailFrom(rawFrom) : undefined;
  const resendApiKey = env.RESEND_API_KEY?.trim() || undefined;
  const resendWebhookSecret = env.RESEND_WEBHOOK_SECRET?.trim() || undefined;
  if (resendWebhookSecret && !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(resendWebhookSecret)) {
    throw new Error("RESEND_WEBHOOK_SECRET must be a whsec_ signing secret");
  }
  if (provider === "resend" && (!resendApiKey || !from)) {
    throw new Error("EMAIL_PROVIDER=resend requires RESEND_API_KEY and EMAIL_FROM together");
  }
  const workerEnabledRaw = env.EMAIL_WORKER_ENABLED?.trim().toLowerCase();
  if (workerEnabledRaw && workerEnabledRaw !== "true" && workerEnabledRaw !== "false") {
    throw new Error('EMAIL_WORKER_ENABLED must be "true" or "false"');
  }
  return {
    provider,
    ...(from ? { from } : {}),
    ...(resendApiKey ? { resendApiKey } : {}),
    ...(resendWebhookSecret ? { resendWebhookSecret } : {}),
    workerEnabled: workerEnabledRaw !== "false",
    workerIntervalMs: boundedInteger(env, "EMAIL_WORKER_INTERVAL_MS", 15_000, 1_000, 300_000),
    workerBatchSize: boundedInteger(env, "EMAIL_WORKER_BATCH_SIZE", 20, 1, 100),
  };
}

/**
 * Scheduled maintenance is opt-in and bounded on every axis. Empty env
 * (current staging) yields a disabled worker, so deploying this code
 * changes no runtime behavior until an operator sets MAINTENANCE_ENABLED.
 * The retention floor of 7 days protects SSE Last-Event-ID replay; the
 * prune function in migration 0008 enforces the same bounds in SQL, so a
 * misconfigured caller cannot prune recent events or delete unboundedly.
 */
function maintenanceConfig(env: NodeJS.ProcessEnv): MaintenanceConfig {
  const sweepRaw = env.MAINTENANCE_STORAGE_SWEEP_ENABLED?.trim().toLowerCase();
  if (sweepRaw && sweepRaw !== "true" && sweepRaw !== "false") {
    throw new Error('MAINTENANCE_STORAGE_SWEEP_ENABLED must be "true" or "false"');
  }
  return {
    enabled: optionalBoolean(env, "MAINTENANCE_ENABLED"),
    intervalMs: boundedInteger(env, "MAINTENANCE_INTERVAL_MS", 21_600_000, 60_000, 604_800_000),
    domainEventRetentionDays: boundedInteger(
      env,
      "MAINTENANCE_DOMAIN_EVENT_RETENTION_DAYS",
      30,
      7,
      3650,
    ),
    auditRetentionDays: boundedInteger(env, "MAINTENANCE_AUDIT_RETENTION_DAYS", 2555, 365, 3650),
    domainEventBatchSize: boundedInteger(
      env,
      "MAINTENANCE_DOMAIN_EVENT_BATCH_SIZE",
      1000,
      1,
      10_000,
    ),
    domainEventMaxBatchesPerTick: boundedInteger(
      env,
      "MAINTENANCE_DOMAIN_EVENT_MAX_BATCHES",
      10,
      1,
      100,
    ),
    storageSweepEnabled: sweepRaw !== "false",
    storageSweepLimit: boundedInteger(env, "MAINTENANCE_STORAGE_SWEEP_LIMIT", 100, 1, 500),
  };
}

const LOG_LEVELS = new Set(["fatal", "error", "warn", "info", "debug", "trace", "silent"]);

function logLevelConfig(env: NodeJS.ProcessEnv): string {
  const raw = env.LOG_LEVEL?.trim().toLowerCase() || "info";
  if (!LOG_LEVELS.has(raw)) {
    throw new Error("LOG_LEVEL must be one of fatal, error, warn, info, debug, trace, silent");
  }
  return raw;
}

/**
 * Fail-closed configuration. No secret has a default value; the server and the
 * migration runner refuse to start without an explicit DATABASE_URL and
 * BETTER_AUTH_SECRET supplied by the host environment / secret store.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): BackendConfig {
  const databaseUrl = required(env, "DATABASE_URL");
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    throw new Error("DATABASE_URL must be a postgres:// or postgresql:// URL");
  }
  const authSecret = required(env, "BETTER_AUTH_SECRET");
  if (authSecret.length < 32) {
    throw new Error("BETTER_AUTH_SECRET must be at least 32 characters");
  }
  const appOriginRaw = required(env, "APP_ORIGIN");
  let origin: URL;
  try {
    origin = new URL(appOriginRaw);
  } catch {
    throw new Error("APP_ORIGIN must be a valid URL origin, e.g. https://example.com");
  }
  if (origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("APP_ORIGIN must be an origin only (no path, query, or fragment)");
  }
  const nodeEnv = env.NODE_ENV?.trim() || "development";
  const appEnv = appEnvConfig(env, nodeEnv);
  if (appEnv !== "development" && origin.origin !== APP_ENV_ORIGINS[appEnv]) {
    throw new Error(
      `APP_ORIGIN must be ${APP_ENV_ORIGINS[appEnv]} when APP_ENV=${appEnv}; ` +
        "staging and production origins are separate and must not be copied across environments",
    );
  }
  const secureCookies = origin.protocol === "https:";
  if (nodeEnv === "production" && !secureCookies) {
    throw new Error("APP_ORIGIN must use https in production (secure cookies are mandatory)");
  }
  const port = Number(env.PORT?.trim() || "3001");
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }
  const bootstrapTokenSha256 = env.BOOTSTRAP_TOKEN_SHA256?.trim().toLowerCase() || undefined;
  if (bootstrapTokenSha256 && !/^[0-9a-f]{64}$/.test(bootstrapTokenSha256)) {
    throw new Error("BOOTSTRAP_TOKEN_SHA256 must be a SHA-256 hex digest");
  }
  const stagingAccessPasswordSha256 =
    env.STAGING_ACCESS_PASSWORD_SHA256?.trim().toLowerCase() || undefined;
  if (stagingAccessPasswordSha256 && !/^[0-9a-f]{64}$/.test(stagingAccessPasswordSha256)) {
    throw new Error("STAGING_ACCESS_PASSWORD_SHA256 must be a SHA-256 hex digest");
  }
  if (stagingAccessPasswordSha256 && appEnv !== "staging") {
    throw new Error("STAGING_ACCESS_PASSWORD_SHA256 is only allowed when APP_ENV=staging");
  }
  // DB role separation: the API process must connect as the DML-only
  // siwa_runtime role in production, never as migrator/backup/superuser.
  if (nodeEnv === "production") {
    const dbUser = databaseUsername(databaseUrl);
    if (dbUser !== "siwa_runtime") {
      throw new Error("DATABASE_URL must use the siwa_runtime role in production");
    }
  }
  const storageSigningSecret = env.STORAGE_SIGNING_SECRET?.trim() || undefined;
  if (storageSigningSecret && storageSigningSecret.length < 32) {
    throw new Error("STORAGE_SIGNING_SECRET must be at least 32 characters");
  }
  const google = optionalPair(env, "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET");
  const apple = optionalPair(env, "APPLE_CLIENT_ID", "APPLE_CLIENT_SECRET");
  const turnstile = turnstileConfig(env, origin, appEnv);
  const dbStatementTimeoutMs = boundedInteger(
    env,
    "DB_STATEMENT_TIMEOUT_MS",
    15_000,
    1_000,
    60_000,
  );
  const dbQueryTimeoutMs = boundedInteger(env, "DB_QUERY_TIMEOUT_MS", 20_000, 1_000, 120_000);
  const dbIdleInTransactionTimeoutMs = boundedInteger(
    env,
    "DB_IDLE_IN_TRANSACTION_TIMEOUT_MS",
    30_000,
    1_000,
    300_000,
  );
  const dbLockTimeoutMs = boundedInteger(env, "DB_LOCK_TIMEOUT_MS", 5_000, 100, 30_000);
  // Timeout layers must nest: PostgreSQL cancels the statement first, the
  // client gives up second, and idle-in-transaction only reaps a transaction
  // that outlived both. Inverted values make the outer layer fire first and
  // turn a clean server cancellation into a torn-down connection.
  if (dbQueryTimeoutMs <= dbStatementTimeoutMs) {
    throw new Error("DB_QUERY_TIMEOUT_MS must be greater than DB_STATEMENT_TIMEOUT_MS");
  }
  if (dbIdleInTransactionTimeoutMs <= dbQueryTimeoutMs) {
    throw new Error("DB_IDLE_IN_TRANSACTION_TIMEOUT_MS must be greater than DB_QUERY_TIMEOUT_MS");
  }
  // Lock waits must expire before the statement budget does, otherwise the
  // statement timeout fires first and the lock bound never applies.
  if (dbLockTimeoutMs >= dbStatementTimeoutMs) {
    throw new Error("DB_LOCK_TIMEOUT_MS must be less than DB_STATEMENT_TIMEOUT_MS");
  }
  return {
    databaseUrl,
    authSecret,
    appOrigin: origin.origin,
    host: env.HOST?.trim() || "127.0.0.1",
    port,
    nodeEnv,
    appEnv,
    secureCookies,
    ...(google ? { google } : {}),
    ...(apple ? { apple } : {}),
    ...(bootstrapTokenSha256 ? { bootstrapTokenSha256 } : {}),
    ...(stagingAccessPasswordSha256 ? { stagingAccessPasswordSha256 } : {}),
    storageRoot: env.STORAGE_ROOT?.trim() || "storage-data",
    ...(storageSigningSecret ? { storageSigningSecret } : {}),
    storageOrphanMinAgeHours: boundedInteger(env, "STORAGE_ORPHAN_MIN_AGE_HOURS", 24, 1, 8760),
    storageUnreferencedRetentionDays: boundedInteger(
      env,
      "STORAGE_UNREFERENCED_RETENTION_DAYS",
      30,
      1,
      3650,
    ),
    storageSweepDeleteEnabled: optionalBoolean(env, "STORAGE_SWEEP_DELETE_ENABLED"),
    ...(turnstile ? { turnstile } : {}),
    email: emailConfig(env, nodeEnv),
    dbPoolMax: boundedInteger(env, "DB_POOL_MAX", 8, 1, 9),
    dbStatementTimeoutMs,
    dbQueryTimeoutMs,
    dbIdleInTransactionTimeoutMs,
    dbLockTimeoutMs,
    logLevel: logLevelConfig(env),
    maintenance: maintenanceConfig(env),
  };
}

/**
 * Migration runner configuration. Migrations run as siwa_migrator (the object
 * owner), never as the runtime role: MIGRATION_DATABASE_URL is preferred and
 * a runtime/backup DATABASE_URL is refused outright. No auth secret or app
 * origin is needed to migrate.
 */
export function loadMigrationConfig(env: NodeJS.ProcessEnv = process.env): MigrationConfig {
  const databaseUrl = env.MIGRATION_DATABASE_URL?.trim() || required(env, "DATABASE_URL");
  if (!/^postgres(ql)?:\/\//.test(databaseUrl)) {
    throw new Error("MIGRATION_DATABASE_URL must be a postgres:// or postgresql:// URL");
  }
  const dbUser = databaseUsername(databaseUrl);
  if (dbUser === "siwa_runtime" || dbUser === "siwa_backup") {
    throw new Error(`Migrations must not run as ${dbUser}; use the siwa_migrator role`);
  }
  if ((env.NODE_ENV?.trim() || "development") === "production" && dbUser !== "siwa_migrator") {
    throw new Error("MIGRATION_DATABASE_URL must use the siwa_migrator role in production");
  }
  const bootstrapTokenSha256 = env.BOOTSTRAP_TOKEN_SHA256?.trim().toLowerCase() || undefined;
  if (bootstrapTokenSha256 && !/^[0-9a-f]{64}$/.test(bootstrapTokenSha256)) {
    throw new Error("BOOTSTRAP_TOKEN_SHA256 must be a SHA-256 hex digest");
  }
  return {
    databaseUrl,
    ...(bootstrapTokenSha256 ? { bootstrapTokenSha256 } : {}),
  };
}
