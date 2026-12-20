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

  it("shows delivered or account-seen popups through the one-toast gate", () => {
    const notifications = read("src/components/admin/AdminNotifications.tsx");
    // The synchronous gate collapses one action's event burst to a single
    // toast; a Tab delivery event still pops when it is that one toast.
    expect(notifications).toContain("toastGateRef.current.tryAcquire(notification)");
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

  it("keeps exact template and rejection reasons in the collapsed details", () => {
    const admin = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(admin).toContain('id="staging-tab-link-note"');
    expect(admin).toContain("https://book.tab.travel/&lt;advance-booking-link&gt;");
    expect(admin).toContain("مش لازم Gmail");
    expect(admin).toContain("حساب Siwa Palace");
    expect(admin).toContain("مهلة الدفع");
    const sendIndex = admin.indexOf('o("tabLinkSend")');
    const noteIndex = admin.indexOf('id="staging-tab-link-note"');
    expect(noteIndex).toBeGreaterThan(sendIndex);
  });
});

describe("Tab modal simplification", () => {
  it("front shows only amount, link and send; everything else is collapsed", () => {
    const admin = read("src/routes/_authenticated/admin.reservations.tsx");
    const section = admin.slice(admin.indexOf('id="reservation-tab-payment"'));
    const amountIndex = section.indexOf('o("tabAmountDue")');
    const inputIndex = section.indexOf('id="tab-payment-link"');
    const feedbackIndex = section.indexOf('id="tab-payment-link-feedback"');
    const sendIndex = section.indexOf('o("tabLinkSend")');
    const detailsIndex = section.indexOf("<details");
    expect(amountIndex).toBeGreaterThan(-1);
    expect(inputIndex).toBeGreaterThan(amountIndex);
    expect(feedbackIndex).toBeGreaterThan(inputIndex);
    expect(sendIndex).toBeGreaterThan(feedbackIndex);
    expect(detailsIndex).toBeGreaterThan(sendIndex);
    const front = section.slice(0, detailsIndex);
    expect(front).not.toContain('o("tabPaymentDeadline")');
    expect(front).not.toContain('o("tabCopyAll")');
    expect(front).not.toContain('o("tabVerify")');
    expect(section).toContain('o("tabPaymentDeadline")');
    expect(section).toContain('o("tabCopyAll")');
    expect(section).toContain('o("tabVerify")');
  });
});
