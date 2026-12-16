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
  };
}
