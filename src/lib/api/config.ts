/**
 * Same-origin API boundary configuration.
 *
 * Target architecture: the browser talks only to this site's own origin.
 * API calls use relative paths under a base path (default "/api"), and the
 * server-side proxy in the web tier (proxy.server.ts) forwards allowlisted
 * paths to the independent backend on its private network. The browser
 * never learns the backend address and never holds database credentials or
 * service keys. The base path must stay "/api" to match the proxy
 * allowlist and the backend routes.
 *
 * Nothing in the app calls this layer yet: the current Supabase data path
 * stays in place until the independent backend is verified and a reviewed
 * change switches callers over one surface at a time. Do not wire existing
 * Supabase flows through here as a shortcut.
 */

export const DEFAULT_API_BASE_PATH = "/api";

/**
 * Resolve the configured API base path, failing safe to the default.
 *
 * Only a same-origin absolute path is accepted (for example "/api" or
 * "/v1/api"). Anything that could point the browser at another origin or
 * smuggle a different URL shape -- a full URL, a protocol-relative
 * "//host" value, backslashes, whitespace/control characters, a query or
 * fragment, dot segments, or the site root "/" -- is rejected and the
 * default is used instead. A misconfigured build variable must degrade to
 * the known same-origin path, never to a cross-origin endpoint.
 */
export function resolveApiBasePath(raw?: string | null): string {
  if (raw == null) return DEFAULT_API_BASE_PATH;
  const value = raw.trim();
  if (value === "" || value === "/") return DEFAULT_API_BASE_PATH;
  if (!value.startsWith("/") || value.startsWith("//")) return DEFAULT_API_BASE_PATH;
  if (/[\s\\?#]/.test(value)) return DEFAULT_API_BASE_PATH;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) return DEFAULT_API_BASE_PATH;
  }
  const segments = value.split("/").filter((segment) => segment !== "");
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return DEFAULT_API_BASE_PATH;
  }
  return `/${segments.join("/")}`;
}

/**
 * The API base path baked into this build. VITE_API_BASE_PATH is a
 * publishable, non-secret value; it is validated on every read so a bad
 * build-time value cannot redirect API traffic off-origin.
 */
export function apiBasePath(): string {
  return resolveApiBasePath(import.meta.env["VITE_API_BASE_PATH"]);
}

/**
 * Join an API path onto the base path.
 *
 * `path` must be a same-origin absolute path such as "/bookings" or
 * "/rooms?checkIn=2027-01-01". Absolute URLs and protocol-relative values
 * throw: passing one is a programming error, and failing loudly here is
 * what keeps callers from accidentally bypassing the same-origin boundary.
 */
export function buildApiUrl(path: string, basePath: string = apiBasePath()): string {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) {
    throw new TypeError(
      `API path must be a same-origin absolute path starting with a single "/": ${path}`,
    );
  }
  return `${resolveApiBasePath(basePath)}${path}`;
}
