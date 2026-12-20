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

describe("Tab payment link delivery notifications", () => {
  it("notifies staff when email is delivered and customer sees account link", () => {
    const notifications = read("src/components/admin/AdminNotifications.tsx");
    expect(notifications).toContain('item.resource === "tab_payment_link_delivery"');
    expect(notifications).toContain('copy("tabLinkEmailDelivered")');
    expect(notifications).toContain('copy("tabLinkAccountSeen")');
    const copy = read("src/lib/admin-notification-copy.ts");
    expect(copy).toContain("وصل لينك Tab لإيميل العميل");
    expect(copy).toContain("العميل شاف لينك Tab في حسابه");
    const history = read("src/components/GuestBookingHistory.tsx");
    expect(history).toContain("apiMarkTabPaymentLinkSeen");
    expect(history).toContain('document.visibilityState !== "visible"');
    expect(read("src/lib/api/proxy.server.ts")).toContain("tab-payment-link");
    expect(read("src/lib/admin-notifications.ts")).toContain(
      'tab_payment_link_delivery: "/admin/reservations"',
    );
  });
});

describe("Tab payment link staff popup", () => {
  it("shows send success inline exactly under the link input", () => {
    const admin = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(admin).toContain('setTabLinkFeedback({ id: Date.now(), kind: "success"');
    expect(admin).not.toContain('toast.success(o("tabLinkSent")');
    expect(admin).toContain('id="tab-payment-link-feedback"');
    expect(admin).toContain("10_000");
    const inputIndex = admin.indexOf('id="tab-payment-link"');
    const feedbackIndex = admin.indexOf('id="tab-payment-link-feedback"');
    const sendIndex = admin.indexOf('o("tabLinkSend")', feedbackIndex);
    expect(inputIndex).toBeGreaterThan(-1);
    expect(feedbackIndex).toBeGreaterThan(inputIndex);
    expect(sendIndex).toBeGreaterThan(feedbackIndex);
    expect(read("src/components/ui/sonner.tsx")).toContain("zIndex: 100");
  });

  it("does not suppress delivered or account-seen popups as duplicates", () => {
    const notifications = read("src/components/admin/AdminNotifications.tsx");
    expect(notifications).toContain("if (duplicate && !isTabDelivery) continue");
    expect(notifications).toContain("toast.success(title");
    expect(notifications).toContain("toast.error(title");
  });
});

describe("Staging-only Tab link note", () => {
  it("uses a build-time staging gate so production builds exclude the note", () => {
    const admin = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(admin).toContain('import.meta.env.VITE_APP_ENV === "staging"');
    expect(admin).toContain('import.meta.env.VITE_SITE_URL === "https://staging.siwapalace.com"');
    expect(admin).not.toContain("window.location.hostname");
    expect(read("docker-compose.staging.yml")).toContain("VITE_APP_ENV: staging");
    expect(read("docker-compose.production.yml")).toContain("VITE_APP_ENV: production");
    expect(read("docker-compose.production.yml")).toContain(
      "VITE_SITE_URL: https://siwapalace.com",
    );
  });

  it("shows exact template and rejection reasons under the input", () => {
    const admin = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(admin).toContain('id="staging-tab-link-note"');
    expect(admin).toContain("https://book.tab.travel/&lt;advance-booking-link&gt;");
    expect(admin).toContain("مش لازم Gmail");
    expect(admin).toContain("حساب Siwa Palace");
    expect(admin).toContain("مهلة الدفع");
    const inputIndex = admin.indexOf('id="tab-payment-link"');
    const noteIndex = admin.indexOf('id="staging-tab-link-note"');
    const feedbackIndex = admin.indexOf('id="tab-payment-link-feedback"');
    expect(noteIndex).toBeGreaterThan(inputIndex);
    expect(feedbackIndex).toBeGreaterThan(noteIndex);
  });
});

describe("Tab modal simplification", () => {
  it("keeps amount, deadline and status prominent and collapses instructions", () => {
    const admin = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(admin).toContain('o("tabAmountDue")}: <bdi>{price(tabRemainingMinor)}</bdi>');
    expect(admin).toContain("<details");
    expect(admin).toContain('id="tab-payment-link-feedback"');
  });
});
