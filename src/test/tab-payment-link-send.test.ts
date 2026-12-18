import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("Tab payment link send flow", () => {
  it("shows a clear admin field that sends to email and account together", () => {
    const admin = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(admin).toContain('id="tab-payment-link"');
    expect(admin).toContain('o("tabLinkSend")');
    expect(admin).toContain("apiSendTabPaymentLink");
    expect(read("src/lib/tuple-copy/ar.ts")).toContain("لإيميل حساب العميل وحسابه");
  });

  it("shows the link in the customer account with realtime notification", () => {
    const history = read("src/components/GuestBookingHistory.tsx");
    expect(history).toContain('useTableChanges(["tab_payment_link"]');
    expect(history).toContain("وصل لينك دفع Tab");
    expect(history).toContain("reservation.tabPaymentLinkUrl");
    expect(history).toContain("toast(title");
    expect(read("src/lib/backend/realtime.ts")).toContain('"/api/me/events"');
    expect(read("src/lib/api/proxy.server.ts")).toContain('"GET /api/me/events"');
    expect(read("src/lib/api/proxy.server.ts")).toContain("tab-payment-link\\/send");
  });
});
