import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(`src/${path}`, "utf8");

describe("initial bundle boundary", () => {
  it("keeps zod schemas out of the root auth provider imports", () => {
    const authContext = read("lib/auth-context.tsx");
    expect(authContext).toContain("@/lib/auth-navigation");
    expect(authContext).toContain("@/lib/booking/guest-draft-clear");
    expect(authContext).not.toContain("@/lib/auth-rules");
    expect(authContext).not.toContain('@/lib/booking/guest-draft"');
    expect(read("lib/auth-navigation.ts")).not.toContain('from "zod"');
    expect(read("lib/booking/guest-draft-clear.ts")).not.toContain('from "zod"');
  });
});
