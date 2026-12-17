#!/usr/bin/env node
// Siwa Palace bounded read-only load test.
//
// GET requests only, against an allowlisted target, with hard caps on
// concurrency and total requests so a typo cannot turn this into a
// denial-of-service tool. Production hostnames are refused unless
// LOAD_ALLOW_PRODUCTION=1 is set explicitly by the owner for a planned
// window; staging and localhost are the intended targets.
//
// Environment:
//   LOAD_BASE_URL        default https://staging.siwapalace.com
//   LOAD_PATHS           comma-separated paths (default public pages/API)
//   LOAD_CONCURRENCY     parallel workers, 1..50 (default 10)
//   LOAD_REQUESTS        total requests, 1..2000 (default 200)
//   LOAD_TIMEOUT_MS      per-request timeout (default 10000)
//   LOAD_MAX_ERROR_RATE  fail above this 0..1 rate (default 0.01)
//   LOAD_MAX_P95_MS      fail above this p95 latency (default 2000)
import { pathToFileURL } from "node:url";

export const DEFAULT_PATHS = ["/", "/book", "/api/public/rooms", "/api/public/site"];

export function isAllowedTarget(baseUrl, allowProduction = false) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    return false;
  }
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return true;
  if (url.protocol !== "https:") return false;
  if (url.hostname === "staging.siwapalace.com") return true;
  return allowProduction === true;
}

export function percentile(sorted, p) {
  if (sorted.length === 0) return null;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(rank, sorted.length) - 1];
}

export function summarizeByPath(samples) {
  const byPath = {};
  for (const sample of samples) {
    const key = sample.path ?? "unknown";
    (byPath[key] ??= []).push(sample);
  }
  return Object.fromEntries(
    Object.entries(byPath).map(([path, group]) => [path, summarize(group)]),
  );
}

export function isOkStatus(status) {
  return status >= 200 && status < 400;
}

export function summarize(samples) {
  const latencies = samples.map((s) => s.latencyMs).sort((a, b) => a - b);
  const errors = samples.filter((s) => !s.ok).length;
  const statusCounts = {};
  const errorKinds = {};
  let bytes = 0;
  for (const sample of samples) {
    const key = sample.status ?? "network_error";
    statusCounts[key] = (statusCounts[key] ?? 0) + 1;
    bytes += sample.bytes ?? 0;
    if (!sample.ok) {
      const kind = sample.errorKind ?? (sample.status ? `http_${sample.status}` : "network_error");
      errorKinds[kind] = (errorKinds[kind] ?? 0) + 1;
    }
  }
  return {
    requests: samples.length,
    statusCounts,
    errorKinds,
    bytes,
    errors,
    errorRate: samples.length ? errors / samples.length : 0,
    minMs: latencies[0] ?? null,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: latencies[latencies.length - 1] ?? null,
  };
}

export function boundedNumber(raw, fallback, min, max, name) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${name} must be a number between ${min} and ${max}`);
  }
  return value;
}

function boundedInt(raw, fallback, min, max, name) {
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }
  return value;
}

async function main() {
  const baseUrl = process.env.LOAD_BASE_URL || "https://staging.siwapalace.com";
  if (!isAllowedTarget(baseUrl, process.env.LOAD_ALLOW_PRODUCTION === "1")) {
    throw new Error(
      `refusing load target ${baseUrl}: staging/localhost only unless LOAD_ALLOW_PRODUCTION=1`,
    );
  }
  const paths = (process.env.LOAD_PATHS || DEFAULT_PATHS.join(","))
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  for (const path of paths) {
    if (!path.startsWith("/") || path.startsWith("//")) {
      throw new Error(`LOAD_PATHS entries must be same-origin paths: ${path}`);
    }
  }
  const concurrency = boundedInt(process.env.LOAD_CONCURRENCY, 10, 1, 50, "LOAD_CONCURRENCY");
  const total = boundedInt(process.env.LOAD_REQUESTS, 200, 1, 2000, "LOAD_REQUESTS");
  const timeoutMs = boundedInt(process.env.LOAD_TIMEOUT_MS, 10_000, 100, 60_000, "LOAD_TIMEOUT_MS");
  if (paths.length === 0) throw new Error("LOAD_PATHS must contain at least one path");
  const maxErrorRate = boundedNumber(
    process.env.LOAD_MAX_ERROR_RATE,
    0.01,
    0,
    1,
    "LOAD_MAX_ERROR_RATE",
  );
  const maxP95Ms = boundedNumber(process.env.LOAD_MAX_P95_MS, 2000, 1, 600_000, "LOAD_MAX_P95_MS");

  const samples = [];
  let next = 0;
  const started = Date.now();
  async function worker() {
    while (next < total) {
      const index = next++;
      const path = paths[index % paths.length];
      const t0 = Date.now();
      try {
        const response = await fetch(new URL(path, baseUrl), {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(timeoutMs),
          headers: { "user-agent": "siwa-palace-load-test" },
        });
        const body = await response.arrayBuffer();
        samples.push({
          path,
          ok: isOkStatus(response.status),
          status: response.status,
          bytes: body.byteLength,
          latencyMs: Date.now() - t0,
        });
      } catch (err) {
        samples.push({
          path,
          ok: false,
          status: null,
          bytes: 0,
          errorKind:
            err?.name === "TimeoutError" || err?.name === "AbortError"
              ? "timeout"
              : "network_error",
          latencyMs: Date.now() - t0,
        });
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));
  const summary = summarize(samples);
  const durationMs = Date.now() - started;
  const pass = summary.errorRate <= maxErrorRate && (summary.p95Ms ?? Infinity) <= maxP95Ms;
  console.log(
    JSON.stringify({
      check: "load",
      baseUrl,
      paths,
      concurrency,
      durationMs,
      requestsPerSecond: Math.round((summary.requests / durationMs) * 1000 * 10) / 10,
      ...summary,
      byPath: summarizeByPath(samples),
      thresholds: { maxErrorRate, maxP95Ms },
      pass,
    }),
  );
  process.exitCode = pass ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(
      JSON.stringify({ check: "load", pass: false, error: String(err.message || err) }),
    );
    process.exitCode = 1;
  });
}
