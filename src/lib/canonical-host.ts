/**
 * Production has exactly one auth origin: the apex. The backend's
 * APP_ORIGIN and Better Auth trustedOrigins are https://siwapalace.com,
 * and Google's registered callback is on that host, so a page served
 * from www would start Google sign-in with an untrusted Origin and an
 * untrusted callbackURL and be rejected. www therefore canonicalizes
 * to the apex before any auth flow starts. Staging is a different
 * environment with its own origin and is never redirected here.
 */
export const CANONICAL_PRODUCTION_ORIGIN = "https://siwapalace.com";
const WWW_PRODUCTION_HOST = "www.siwapalace.com";

function isWwwProductionUrl(input: string | URL): URL | null {
  try {
    const url = typeof input === "string" ? new URL(input) : input;
    return url.hostname.toLowerCase() === WWW_PRODUCTION_HOST ? url : null;
  } catch {
    return null;
  }
}

/** Apex equivalent of a www production URL, or null for any other host. */
export function canonicalApexUrl(input: string | URL): string | null {
  const url = isWwwProductionUrl(input);
  if (!url) return null;
  return `${CANONICAL_PRODUCTION_ORIGIN}${url.pathname}${url.search}${url.hash}`;
}

/**
 * Where a social sign-in started on www must restart: the same auth
 * page on the apex, carrying the validated return target in the query
 * because sessionStorage does not cross origins. Null on every other
 * host (apex, staging, local), where sign-in proceeds in place.
 */
export function canonicalSocialSignInRedirect(
  currentUrl: string | URL,
  next?: string,
): string | null {
  if (!isWwwProductionUrl(currentUrl)) return null;
  // No explicit next: restart plain, so post-sign-in defaults (staff to
  // the dashboard) still apply instead of an invented /account target.
  return next
    ? `${CANONICAL_PRODUCTION_ORIGIN}/auth?next=${encodeURIComponent(next)}`
    : `${CANONICAL_PRODUCTION_ORIGIN}/auth`;
}
