#!/usr/bin/env node
/**
 * Bounded load smoke for the backend's read-only public surface.
 *
 * This is a smoke, not a capacity proof: it checks that /healthz and the
 * public projections stay fast and error-free under modest concurrency,
 * so regressions (unbounded queries, pool exhaustion) show up before
 * staging. Real capacity numbers need the staging stack under a proper
 * load tool (docs/ops-runbook.md).
 *
 * Safety: LOAD_BASE_URL is required, non-local targets need
 * LOAD_ALLOW_REMOTE=1, and request/concurrency counts are hard-capped.
 * Only GET endpoints are touched; nothing is written.
 *
 * Env: LOAD_BASE_URL, LOAD_REQUESTS (default 200, max 5000),
 *      LOAD_CONCURRENCY (default 10, max 50),
 *      LOAD_P95_BUDGET_MS (default 1000), LOAD_ALLOW_REMOTE=1.
 */
const base = process.env.LOAD_BASE_URL;
if (!base) {
  console.error("set LOAD_BASE_URL, e.g. http://127.0.0.1:3001");
  process.exit(2);
}
const url = new URL(base);
const isLocal = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
if (!isLocal && process.env.LOAD_ALLOW_REMOTE !== "1") {
  console.error(`refusing non-local target ${url.hostname} without LOAD_ALLOW_REMOTE=1`);
  process.exit(2);
}
const clamp = (value, fallback, max) =>
  Math.min(Math.max(Math.floor(Number(value)) || fallback, 1), max);
const requests = clamp(process.env.LOAD_REQUESTS, 200, 5_000);
const concurrency = clamp(process.env.LOAD_CONCURRENCY, 10, 50);
const p95Budget = clamp(process.env.LOAD_P95_BUDGET_MS, 1_000, 60_000);
const paths = ["/healthz", "/api/public/site", "/api/public/rooms"];

const latencies = [];
let errors = 0;
let next = 0;

async function worker() {
  while (next < requests) {
    const index = next++;
    const path = paths[index % paths.length];
    const started = performance.now();
    try {
      const response = await fetch(new URL(path, url), {
        signal: AbortSignal.timeout(10_000),
      });
      await response.arrayBuffer();
      if (!response.ok) errors += 1;
    } catch {
      errors += 1;
    }
    latencies.push(performance.now() - started);
  }
}

const startedAll = performance.now();
await Promise.all(Array.from({ length: concurrency }, () => worker()));
const elapsedMs = performance.now() - startedAll;
latencies.sort((a, b) => a - b);
const percentile = (p) =>
  latencies[Math.min(latencies.length - 1, Math.floor(p * latencies.length))];
const report = {
  base: url.origin,
  requests,
  concurrency,
  errors,
  elapsedMs: Math.round(elapsedMs),
  rps: Math.round((requests / elapsedMs) * 1000),
  p50Ms: Math.round(percentile(0.5)),
  p95Ms: Math.round(percentile(0.95)),
  p99Ms: Math.round(percentile(0.99)),
  maxMs: Math.round(latencies[latencies.length - 1]),
  p95BudgetMs: p95Budget,
};
console.log(JSON.stringify(report, null, 2));
if (errors > 0 || report.p95Ms > p95Budget) {
  console.error("load smoke FAILED");
  process.exit(1);
}
console.log("load smoke OK");
