export interface SocialProviderConfig {
  clientId: string;
  clientSecret: string;
}

export interface BackendConfig {
  databaseUrl: string;
  authSecret: string;
  appOrigin: string;
  host: string;
  port: number;
  nodeEnv: string;
  secureCookies: boolean;
  google?: SocialProviderConfig;
  apple?: SocialProviderConfig;
  bootstrapTokenSha256?: string;
  /** Private filesystem root for storage binaries (never web-served directly). */
  storageRoot?: string;
  /** Optional dedicated HMAC key for signed storage URLs (32+ chars). */
  storageSigningSecret?: string;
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
  return {
    databaseUrl,
    authSecret,
    appOrigin: origin.origin,
    host: env.HOST?.trim() || "127.0.0.1",
    port,
    nodeEnv,
    secureCookies,
    ...(google ? { google } : {}),
    ...(apple ? { apple } : {}),
    ...(bootstrapTokenSha256 ? { bootstrapTokenSha256 } : {}),
    storageRoot: env.STORAGE_ROOT?.trim() || "storage-data",
    ...(storageSigningSecret ? { storageSigningSecret } : {}),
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
