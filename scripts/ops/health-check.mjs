#!/usr/bin/env node
// Siwa Palace external health check.
//
// Probes public URLs and reports one JSON object per check plus a
// summary line. Exit code 0 only when every check passes, so cron or
// any uptime monitor can alert on non-zero. No credentials are used
// and no response bodies are printed.
//
// Environment:
//   HEALTH_URLS            comma-separated URLs
//                          (default: staging homepage + public rooms API)
//   HEALTH_TIMEOUT_MS      per-request timeout (default 10000)
//   TLS_WARN_DAYS          warn when a certificate expires within this
//                          many days (default 14); expiry is a failure
import tls from "node:tls";
import { pathToFileURL } from "node:url";

export const DEFAULT_URLS = [
  "https://staging.siwapalace.com/",
  "https://staging.siwapalace.com/api/public/rooms",
];

export function parseUrls(raw) {
  if (!raw) return [...DEFAULT_URLS];
  return raw
    .split(",")
    .map((u) => u.trim())
    .filter(Boolean)
    .map((u) => {
      const url = new URL(u);
      if (
        url.protocol !== "https:" &&
        url.hostname !== "localhost" &&
        url.hostname !== "127.0.0.1"
      ) {
        throw new Error(`refusing non-https health URL: ${url.origin}`);
      }
      return url.toString();
    });
}

export function tlsDaysRemaining(validTo, now = new Date()) {
  const ms = new Date(validTo).getTime() - now.getTime();
  return Math.floor(ms / 86_400_000);
}

function checkTls(url, timeoutMs) {
  return new Promise((resolve) => {
    const { hostname, port } = new URL(url);
    const socket = tls.connect(
      { host: hostname, port: Number(port) || 443, servername: hostname, timeout: timeoutMs },
      () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        resolve(cert && cert.valid_to ? tlsDaysRemaining(cert.valid_to) : null);
      },
    );
    socket.on("timeout", () => {
      socket.destroy();
      resolve(null);
    });
    socket.on("error", () => resolve(null));
  });
}

export async function checkUrl(url, { timeoutMs = 10_000, tlsWarnDays = 14 } = {}) {
  const started = Date.now();
  const result = {
    url,
    ok: false,
    status: null,
    latencyMs: null,
    tlsDaysRemaining: null,
    error: null,
  };
  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "siwa-palace-health-check" },
    });
    result.status = response.status;
    result.latencyMs = Date.now() - started;
    // Drain nothing: the body is not needed and may be large.
    await response.body?.cancel().catch(() => {});
    result.ok = response.status >= 200 && response.status < 400;
    if (!result.ok) result.error = `http_${response.status}`;
  } catch (err) {
    result.latencyMs = Date.now() - started;
    result.error = err && err.name === "TimeoutError" ? "timeout" : "fetch_failed";
  }
  if (url.startsWith("https://")) {
    result.tlsDaysRemaining = await checkTls(url, timeoutMs);
    if (result.tlsDaysRemaining !== null && result.tlsDaysRemaining < 0) {
      result.ok = false;
      result.error = "tls_expired";
    } else if (result.tlsDaysRemaining !== null && result.tlsDaysRemaining <= tlsWarnDays) {
      result.warning = "tls_expiring_soon";
    } else if (result.tlsDaysRemaining === null) {
      // A probe that cannot read the certificate must not look like a
      // healthy TLS check. Warn loudly; HTTP result still decides ok.
      result.warning = "tls_check_failed";
    }
  }
  return result;
}

async function main() {
  const urls = parseUrls(process.env.HEALTH_URLS);
  const timeoutMs = Number(process.env.HEALTH_TIMEOUT_MS || 10_000);
  const tlsWarnDays = Number(process.env.TLS_WARN_DAYS || 14);
  const results = [];
  for (const url of urls) {
    const result = await checkUrl(url, { timeoutMs, tlsWarnDays });
    results.push(result);
    console.log(JSON.stringify({ check: "health", ...result }));
  }
  const failed = results.filter((r) => !r.ok).length;
  console.log(
    JSON.stringify({ check: "summary", total: results.length, failed, ok: failed === 0 }),
  );
  process.exitCode = failed === 0 ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(
      JSON.stringify({ check: "summary", ok: false, error: String(err.message || err) }),
    );
    process.exitCode = 1;
  });
}
