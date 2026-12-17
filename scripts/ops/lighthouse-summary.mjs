// Summarize Lighthouse JSON reports (median of runs) for the manual
// staging workflow. The production gate is mobile performance strictly
// above 99; other categories are reported, not gated, here.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const PERFORMANCE_GATE = 99;
const CATEGORIES = ["performance", "accessibility", "best-practices", "seo"];
const AUDITS = [
  ["first-contentful-paint", "FCP ms"],
  ["largest-contentful-paint", "LCP ms"],
  ["total-blocking-time", "TBT ms"],
  ["cumulative-layout-shift", "CLS"],
  ["speed-index", "Speed Index ms"],
];

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) throw new Error("median of no values");
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function summarizeReports(reports) {
  if (!Array.isArray(reports) || reports.length === 0) {
    throw new Error("no Lighthouse reports");
  }
  const categories = {};
  for (const name of CATEGORIES) {
    const scores = reports.map((r) => {
      const score = r?.categories?.[name]?.score;
      if (typeof score !== "number") {
        throw new Error(`report missing ${name} score (runtime error?)`);
      }
      return score * 100;
    });
    categories[name] = { runs: scores, median: median(scores) };
  }
  const audits = {};
  for (const [id] of AUDITS) {
    const values = reports
      .map((r) => r?.audits?.[id]?.numericValue)
      .filter((v) => typeof v === "number");
    audits[id] = values.length ? median(values) : null;
  }
  return {
    url: reports[0]?.finalDisplayedUrl || reports[0]?.finalUrl || "unknown",
    lighthouseVersion: reports[0]?.lighthouseVersion || "unknown",
    runs: reports.length,
    categories,
    audits,
    pass: categories.performance.median > PERFORMANCE_GATE,
  };
}

export function formatSummary(summary) {
  const lines = [
    "## Lighthouse (staging, mobile)",
    "",
    `- URL: ${summary.url}`,
    `- Lighthouse: ${summary.lighthouseVersion}, runs: ${summary.runs} (median reported)`,
    `- Gate: median performance strictly above ${PERFORMANCE_GATE} -> ${summary.pass ? "PASS" : "FAIL"}`,
    "",
    "| Category | Runs | Median |",
    "| --- | --- | --- |",
  ];
  for (const name of CATEGORIES) {
    const c = summary.categories[name];
    lines.push(
      `| ${name} | ${c.runs.map((v) => v.toFixed(1)).join(", ")} | ${c.median.toFixed(1)} |`,
    );
  }
  lines.push("", "| Audit | Median |", "| --- | --- |");
  for (const [id, label] of AUDITS) {
    const v = summary.audits[id];
    lines.push(`| ${label} | ${v === null ? "n/a" : v.toFixed(id.includes("layout") ? 3 : 0)} |`);
  }
  return lines.join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("usage: lighthouse-summary.mjs <report.json> [...]");
    process.exit(2);
  }
  const reports = files.map((f) => JSON.parse(readFileSync(f, "utf8")));
  const summary = summarizeReports(reports);
  process.stdout.write(formatSummary(summary));
  process.exit(summary.pass ? 0 : 1);
}
