import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { auditDetailLines, plainAuditAction } from "@/lib/audit-logs";
import { headlineNightlyRateMinor } from "@/lib/booking/engine";
import type { RoomCategory } from "@/lib/booking/types";

const category = {
  discountPercent: 25,
  discountStartDate: "2026-12-19",
  discountEndDate: "2026-12-31",
} as RoomCategory;

describe("discount card and Egyptian audit details", () => {
  it("headline price is discounted only while the discount is active", () => {
    expect(headlineNightlyRateMinor(category, 200, "2026-12-18")).toBe(200);
    expect(headlineNightlyRateMinor(category, 200, "2026-12-19")).toBe(150);
    expect(headlineNightlyRateMinor(category, 200, "2027-01-01")).toBe(200);
    const card = readFileSync("src/components/RoomPriceSummary.tsx", "utf8");
    expect(card).toContain("showPrices={false}");
    expect(card).toContain("headlineNightlyRateMinor");
    expect(card).not.toContain("formatMoney(room.baseRateUSD, lang)");
  });

  it("invitation email audit details are plain Egyptian Arabic", () => {
    const lines = auditDetailLines(
      {
        role: "staff",
        email: "4crevtive@gmail.com",
        origin: "https://staging.siwapalace.com",
        environment: "staging",
        providerMessageId: "01a28ed9-b618-7932-936d-361ee16ddddc",
      },
      "ar",
    );
    const text = lines.map((line) => `${line.label}: ${line.value}`).join("\n");
    expect(plainAuditAction("invitation.email_sent", "ar")).toBe("اتبعت إيميل الدعوة");
    expect(text).toContain("الدور: موظف");
    expect(text).toContain("الإيميل: 4crevtive@gmail.com");
    expect(text).toContain("مصدر رابط الدعوة: https://staging.siwapalace.com");
    expect(text).toContain("بيئة التشغيل: بيئة التجربة");
    expect(text).toContain("معرف رسالة مزود الإيميل:");
    expect(text).not.toContain("invitation.email_sent");
    expect(text).not.toContain("providerMessageId");
    expect(text).not.toContain("environment:");
    expect(text).not.toContain("origin:");
  });
});
