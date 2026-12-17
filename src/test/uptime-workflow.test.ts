import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Off-VPS monitoring guard (task 87): the compose monitor shares the
// VPS, so whole-host loss needs the scheduled GitHub Actions probe.
// These assertions keep that probe scheduled and limited to read
// access plus alert-issue writes, staging secret only.
const root = process.cwd();
const uptime = readFileSync(join(root, ".github/workflows/uptime.yml"), "utf8");
const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");

describe("off-VPS uptime workflow", () => {
  it("runs on a schedule and on demand", () => {
    expect(uptime).toMatch(/schedule:\s*\n\s*- cron: "\*\/15 \* \* \* \*"/);
    expect(uptime).toContain("workflow_dispatch:");
  });

  it("reuses the health check with retries, staging secret only", () => {
    expect(uptime).toContain("node scripts/ops/health-check.mjs");
    expect(uptime).toContain("for attempt in 1 2 3");
    expect(uptime).toContain("secrets.STAGING_ACCESS_PASSWORD");
    expect(uptime.match(/secrets\./g)).toHaveLength(1);
    expect(uptime).not.toMatch(/RESEND_API_KEY|ALERT_EMAIL_TO/);
  });

  it("only writes alert issues, nothing else", () => {
    expect(uptime).toMatch(/permissions:\s*\n\s*contents: read\s*\n\s*issues: write/);
    expect(uptime.match(/: write/g)).toHaveLength(1);
    expect(uptime).toContain("gh issue create");
    expect(uptime).toContain("gh issue close");
  });

  it("fails the run while staging is unreachable", () => {
    expect(uptime).toContain("steps.probe.outputs.healthy == 'false'");
    expect(uptime).toMatch(/exit 1/);
  });

  it("keeps the ops guard-rail tests inside CI", () => {
    expect(ci).toContain("node --test scripts/ops/ops.test.mjs");
  });
});
