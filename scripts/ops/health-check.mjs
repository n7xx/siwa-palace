#!/usr/bin/env node
// Siwa Palace external health check.
//
// Probes staging URLs and reports one JSON object per check plus a
// summary line. Exit code 0 only when every check passes, so cron or
// any uptime monitor can alert on non-zero. No response bodies are
// printed. When STAGING_ACCESS_PASSWORD is set, the private-staging
// Basic credentials are sent to the staging host only, never elsewhere.
//
// Environment:
//   HEALTH_URLS            comma-separated URLs
//                          (default: staging homepage + public rooms API)
//   HEALTH_TIMEOUT_MS      per-request timeout (default 10000)
//   STAGING_ACCESS_PASSWORD  optional Basic password, staging host only
//   ALERT_EMAIL_TO + RESEND_API_KEY + EMAIL_FROM  Resend alert on
//                          down/recovery only (hourly repeat while down)
//   ALERT_STATE_FILE       transition state (default /tmp/...)
//   TLS_WARN_DAYS          warn when a certificate expires within this
//                          many days (default 14); expiry is a failure
//   HEALTH_INTERVAL_MS     --watch interval (default 300000, 1m..1h)
//   STAGING_ACCESS_PASSWORD  private-staging password (staging host only)
import tls from "node:tls";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_URLS = [
  "https://staging.siwapalace.com/",
  "https://staging.siwapalace.com/api/public/rooms",
];

// Basic header for the private staging gate, scoped to the staging host
// so the password can never leak to production or a stray target URL.
export function stagingAuthorization(url, password) {
  if (!password) return undefined;
  let hostname;
  try {
    hostname = new URL(url).hostname;
  } catch {
    return undefined;
  }
  if (hostname !== "staging.siwapalace.com") return undefined;
  return "Basic " + Buffer.from("staging:" + password).toString("base64");
}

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

export function parseIntervalMs(raw) {
  if (!raw) return 300_000;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 60_000 || value > 3_600_000) {
    throw new Error("HEALTH_INTERVAL_MS must be an integer between 60000 and 3600000");
  }
  return value;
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

/** Basic header for the private staging gate, staging host only. */
export function stagingAuthHeaders(url, password = process.env.STAGING_ACCESS_PASSWORD) {
  if (!password) return {};
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return {};
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "staging.siwapalace.com") return {};
  return { authorization: `Basic ${Buffer.from(`staging:${password}`).toString("base64")}` };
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
    const authorization = stagingAuthorization(
      url,
      process.env.STAGING_ACCESS_PASSWORD,
    );
    const response = await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "siwa-palace-health-check", ...stagingAuthHeaders(url) },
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

/** Alert only on down/recovery transitions, or hourly while still down. */
export function decideAlert(previous, ok, now = Date.now(), cooldownMs = 3_600_000) {
  if (ok) return previous?.state === "down" ? "recovered" : null;
  if (previous?.state !== "down") return "down";
  return now - (previous.lastAlertAt || 0) >= cooldownMs ? "still_down" : null;
}

export async function sendResendAlert(kind, results, env = process.env, fetchFn = fetch) {
  const to = env.ALERT_EMAIL_TO?.trim();
  const key = env.RESEND_API_KEY?.trim();
  const from = env.EMAIL_FROM?.trim();
  if (!to || !key || !from) return { sent: false, reason: "alert_not_configured" };
  const failed = results.filter((r) => !r.ok);
  const subject =
    kind === "recovered" ? "Siwa Palace health recovered" : "Siwa Palace health alert";
  const lines = results.map(
    (r) =>
      `${r.ok ? "OK" : "FAIL"} ${r.url} status=${r.status ?? "-"} error=${r.error ?? "-"} latencyMs=${r.latencyMs ?? "-"}`,
  );
  const response = await fetchFn("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject,
      text: lines.join("\n"),
      html: `<div style="background:#F1E7D7;padding:32px 16px;font-family:Arial,sans-serif;color:#3A2115"><div style="max-width:640px;margin:auto;background:#fff;border:1px solid #E3D3BE;border-radius:18px;overflow:hidden"><div style="height:6px;background:${kind === "recovered" ? "#5684B0" : "#C16630"}"></div><div style="padding:28px 36px;background:#531E0E;color:#fff"><div style="font-family:Georgia,serif;font-size:32px">Siwa Palace</div><div style="margin-top:6px;font-size:11px;letter-spacing:3px;color:#C3D1E6">SIWA OASIS · EGYPT</div></div><div style="padding:32px 36px"><div style="font-size:11px;font-weight:bold;letter-spacing:2px;color:#C16630">OPERATIONS ALERT</div><h1 style="font-family:Georgia,serif;color:#531E0E">${subject}</h1><pre style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:14px;line-height:1.65">${lines.join("\n").replace(/&/g, "&amp;").replace(/</g, "&lt;")}</pre></div></div></div>`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  return { sent: response.ok, status: response.status, failed: failed.length };
}

function readAlertState(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}
function writeAlertState(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(state) + "\n", { mode: 0o600 });
}

export function backupHeartbeatOk(raw, now = Date.now(), maxAgeMs = 93_600_000) {
  const at = Date.parse(String(raw || "").trim());
  return Number.isFinite(at) && now - at >= 0 && now - at <= maxAgeMs;
}

export async function runHealthCheck() {
  const urls = parseUrls(process.env.HEALTH_URLS);
  const timeoutMs = Number(process.env.HEALTH_TIMEOUT_MS || 10_000);
  const tlsWarnDays = Number(process.env.TLS_WARN_DAYS || 14);
  const results = [];
  for (const url of urls) {
    const result = await checkUrl(url, { timeoutMs, tlsWarnDays });
    results.push(result);
    console.log(JSON.stringify({ check: "health", ...result }));
  }
  if (process.env.BACKUP_HEARTBEAT_FILE) {
    let raw = "";
    try {
      raw = readFileSync(process.env.BACKUP_HEARTBEAT_FILE, "utf8");
    } catch {}
    const ok = backupHeartbeatOk(
      raw,
      Date.now(),
      Number(process.env.BACKUP_MAX_AGE_MS || 93_600_000),
    );
    results.push({
      url: "backup-heartbeat",
      ok,
      status: ok ? 200 : null,
      latencyMs: 0,
      tlsDaysRemaining: null,
      error: ok ? null : "backup_stale",
    });
  }
  const failed = results.filter((r) => !r.ok).length;
  const statePath = process.env.ALERT_STATE_FILE || "/tmp/siwa-palace-health-state.json";
  const previous = readAlertState(statePath);
  const kind = decideAlert(
    previous,
    failed === 0,
    Date.now(),
    Number(process.env.ALERT_COOLDOWN_MS || 3_600_000),
  );
  if (kind) {
    const alert = await sendResendAlert(kind, results).catch(() => ({
      sent: false,
      reason: "alert_send_failed",
    }));
    console.log(JSON.stringify({ check: "alert", kind, ...alert }));
    writeAlertState(statePath, {
      state: failed === 0 ? "up" : "down",
      lastAlertAt: alert.sent ? Date.now() : previous?.lastAlertAt || 0,
      updatedAt: new Date().toISOString(),
    });
  } else {
    writeAlertState(statePath, {
      state: failed === 0 ? "up" : "down",
      lastAlertAt: previous?.lastAlertAt || 0,
      updatedAt: new Date().toISOString(),
    });
  }
  console.log(
    JSON.stringify({ check: "summary", total: results.length, failed, ok: failed === 0 }),
  );
  return failed === 0;
}

async function main() {
  if (process.argv.includes("--watch")) {
    const intervalMs = parseIntervalMs(process.env.HEALTH_INTERVAL_MS);
    for (;;) {
      await runHealthCheck().catch((err) => {
        console.error(
          JSON.stringify({ check: "summary", ok: false, error: String(err.message || err) }),
        );
      });
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }
  process.exitCode = (await runHealthCheck()) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(
      JSON.stringify({ check: "summary", ok: false, error: String(err.message || err) }),
    );
    process.exitCode = 1;
  });
}
