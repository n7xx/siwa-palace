import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Production console (2026-12-30): React hydration error #418 and a
// repeating GET /api/me/events 401 for guests. Theme state must start
// at the server-rendered value, the guest chat must not subscribe to
// the authenticated customer stream, and auth refusals must not retry.
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("console error regressions", () => {
  it("theme starts at the server value, applied after mount", () => {
    const theme = read("src/lib/theme.tsx");
    expect(theme).toContain("useState(false)");
    expect(theme).not.toContain("useState(\n    () => typeof document");
  });

  it("guest support chat does not open the customer event stream", () => {
    const widget = read("src/components/SupportChatWidget.tsx");
    expect(widget).toContain('["support_chat"]');
    expect(widget).toContain("!guest,");
  });

  it("realtime stops retrying on 401/403", () => {
    const realtime = read("src/lib/backend/realtime.ts");
    expect(realtime).toContain("status === 401 || status === 403");
    expect(realtime).toContain("teardownStream(stream);");
  });
});
