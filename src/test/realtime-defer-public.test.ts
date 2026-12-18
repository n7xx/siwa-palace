import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Production PageSpeed scored Best Practices 96 only because the
// long-lived public SSE fetches logged ERR_TIMED_OUT during the audit
// window. The anonymous stream now waits for engagement or a short
// idle delay; the staff stream must stay immediate.
const realtime = readFileSync(
  join(process.cwd(), "src/lib/backend/realtime.ts"),
  "utf8",
);

describe("public live stream deferral", () => {
  it("defers only the public stream, on engagement or idle", () => {
    expect(realtime).toContain("if (!staffStream) {");
    expect(realtime).toContain('window.addEventListener("pointerdown", done');
    expect(realtime).toContain('window.addEventListener("keydown", done');
    expect(realtime).toContain('window.addEventListener("scroll", done');
    expect(realtime).toContain("setTimeout(done, 5_000)");
  });

  it("removes its listeners and respects disposal", () => {
    expect(realtime).toContain('window.removeEventListener("pointerdown", done)');
    expect(realtime).toContain('window.removeEventListener("scroll", done)');
    expect(realtime).toContain("if (disposed) return;");
  });
});
