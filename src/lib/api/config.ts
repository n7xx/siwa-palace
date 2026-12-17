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
 * Callers switch to this layer only behind the explicit cutover flag
 * below (independentApiEnabled). With the flag off, the legacy Supabase
 * path is untouched; with it on, switched surfaces talk only to this API
 * and surfaces the backend does not implement yet fail honestly instead
 * of writing to the legacy database. The flag is a build-time,
 * publishable value: flipping it is a deployment decision, and it must
 * only be enabled where the independent backend is actually running
 * behind the same-origin proxy.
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

/**
 * Cutover flag for the independent backend. Only the exact string "true"
 * enables it; anything else (unset, "1", "yes", a typo) keeps the legacy
 * Supabase path, so a misconfigured build can never half-switch identity
 * or data flows. There is deliberately no runtime or per-user toggle:
 * identity must come from exactly one system per deployment.
 */
export function resolveIndependentApiEnabled(raw?: string | null): boolean {
  return raw === "true";
}

export function independentApiEnabled(): boolean {
  return resolveIndependentApiEnabled(import.meta.env["VITE_BACKEND_API_ENABLED"]);
}

/**
 * Apple sign-in is skipped by owner decision until the Apple Developer
 * setup exists. In independent-API mode the Apple button and account
 * linking row stay hidden unless this publishable build flag is exactly
 * "true" (set it only together with backend APPLE_CLIENT_ID/SECRET).
 * Legacy mode is untouched. Anything else (unset, "1", a typo) hides it,
 * so a misconfigured build never offers a provider that cannot complete.
 */
export function resolveAppleSignInEnabled(independentMode: boolean, raw?: string | null): boolean {
  return !independentMode || raw === "true";
}

export function appleSignInEnabled(): boolean {
  return resolveAppleSignInEnabled(
    independentApiEnabled(),
    import.meta.env["VITE_APPLE_SIGNIN_ENABLED"],
  );
}
