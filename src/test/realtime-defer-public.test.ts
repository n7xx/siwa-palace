import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Production PageSpeed scored Best Practices 96 because the
// long-lived public SSE fetches logged ERR_TIMED_OUT during the audit
// window, and anonymous visitors also retried /api/admin/events with
// 401s. The public stream now waits for real engagement only (no
// idle timer), public booking tables never select the staff stream,
// and the staff stream itself stays immediate.
const realtime = readFileSync(join(process.cwd(), "src/lib/backend/realtime.ts"), "utf8");

describe("public live stream deferral", () => {
  it("defers only the public stream, on engagement only", () => {
    expect(realtime).toContain("if (!stream.staff) {");
    expect(realtime).toContain("await waitForEngagement();");
    expect(realtime).toContain('window.addEventListener("pointerdown", done');
    expect(realtime).toContain('window.addEventListener("keydown", done');
    expect(realtime).toContain('window.addEventListener("scroll", done');
    expect(realtime).not.toContain("setTimeout(done");
  });

  it("never sends public booking tables to the staff stream", () => {
    const staffList = realtime.slice(
      realtime.indexOf("const STAFF_RESOURCES = ["),
      realtime.indexOf("] as const;"),
    );
    expect(staffList).toContain('"reservations"');
    expect(staffList).toContain('"contact_messages"');
    expect(staffList).not.toContain('"physical_rooms"');
    expect(staffList).not.toContain('"inventory_blocks"');
    expect(staffList).not.toContain('"booking_settings"');
  });

  it("removes its listeners and respects disposal", () => {
    expect(realtime).toContain('window.removeEventListener("pointerdown", done)');
    expect(realtime).toContain('window.removeEventListener("scroll", done)');
    expect(realtime).toContain("if (stream.disposed) return;");
    expect(realtime).toContain("streams.get(url)");
  });
});
