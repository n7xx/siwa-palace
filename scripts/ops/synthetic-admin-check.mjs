#!/usr/bin/env node
// Synthetic admin verification prep: checks the admin email-outbox log
// with an operator-provided session cookie. Never prints the cookie or
// message contents, only status and row count. Staging/localhost only.
// Optional STAGING_ACCESS_PASSWORD adds Basic auth for private staging.
import { pathToFileURL } from "node:url";
import { stagingAuthorization } from "./health-check.mjs";
export function adminCheckUrl(raw = "https://staging.siwapalace.com") {
  const url = new URL(raw);
  const allowed =
    url.hostname === "staging.siwapalace.com" ||
    url.hostname === "localhost" ||
    url.hostname === "127.0.0.1";
  if (
    !allowed ||
    (url.protocol !== "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1")
  ) {
    throw new Error(`refusing non-staging admin check target: ${url.origin}`);
  }
  return new URL("/api/admin/ops/email-outbox?limit=1", url).toString();
}
async function main() {
  const cookie = process.env.ADMIN_SESSION_COOKIE?.trim();
  if (!cookie) {
    console.log(
      JSON.stringify({
        check: "synthetic_admin",
        ok: false,
        reason: "ADMIN_SESSION_COOKIE_not_set",
      }),
    );
    process.exitCode = 2;
    return;
  }
  const url = adminCheckUrl(process.env.STAGING_BASE_URL);
  const authorization = stagingAuthorization(url, process.env.STAGING_ACCESS_PASSWORD);
  const response = await fetch(url, {
    headers: {
      cookie,
      "user-agent": "siwa-palace-synthetic-admin-check",
      ...(authorization ? { authorization } : {}),
    },
    signal: AbortSignal.timeout(10_000),
  });
  let rows = null;
  if (response.ok) {
    const body = await response.json().catch(() => null);
    rows = Array.isArray(body?.emails)
      ? body.emails.length
      : Array.isArray(body?.items)
        ? body.items.length
        : null;
  }
  console.log(
    JSON.stringify({ check: "synthetic_admin", ok: response.ok, status: response.status, rows }),
  );
  process.exitCode = response.ok ? 0 : 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((e) => {
    console.error(
      JSON.stringify({ check: "synthetic_admin", ok: false, error: String(e.message || e) }),
    );
    process.exitCode = 1;
  });
