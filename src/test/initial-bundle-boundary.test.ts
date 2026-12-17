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

  it("keeps non-public English tuple surfaces out of the main bundle", () => {
    const tupleCopy = read("lib/tuple-copy.ts");
    // Only interface and site English ship to every visitor; the other
    // surfaces are imported by their own copy modules and register as
    // the English fallback, so they ride only in chunks that use them.
    expect(tupleCopy).toContain(
      'import { interfaceData as enInterface, siteData as enSite } from "./tuple-copy/en";',
    );
    for (const surface of [
      "dashboardData",
      "guestData",
      "opsData",
      "exchangeData",
      "reservationData",
      "listingData",
    ]) {
      expect(tupleCopy).not.toContain(`${surface} as`);
    }
    const surfaces: Array<[string, string, string]> = [
      ["lib/dashboard-copy.ts", "dashboardData", "en-dashboard"],
      ["lib/guest-copy.ts", "guestData", "en-guest"],
      ["lib/ops-copy.ts", "opsData", "en-ops"],
      ["lib/exchange-copy.ts", "exchangeData", "en-exchange"],
      ["lib/booking/reservation-copy.ts", "reservationData", "en-reservation"],
      ["lib/booking-listing-copy.ts", "listingData", "en-listing"],
    ];
    for (const [path, kind, file] of surfaces) {
      const text = read(path);
      expect(text, path).toContain(`registerEnglishTuple("${kind}"`);
      expect(text, path).toContain(`tuple-copy/${file}`);
    }
  });
});
