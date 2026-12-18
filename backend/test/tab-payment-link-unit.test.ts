import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderOutboxEmail } from "../src/email.js";
import { validTabPaymentUrl } from "../src/routes/admin.js";

test("Tab payment links only accept official HTTPS Tab hosts", () => {
  assert.equal(
    validTabPaymentUrl("https://book.tab.travel/pay/abc"),
    "https://book.tab.travel/pay/abc",
  );
  assert.equal(validTabPaymentUrl("https://tab.travel.evil.example/pay"), null);
  assert.equal(validTabPaymentUrl("http://book.tab.travel/pay/abc"), null);
  assert.equal(validTabPaymentUrl("https://user:pass@book.tab.travel/pay"), null);
});

test("Tab payment email has a direct Tab CTA and deadline", () => {
  const rendered = renderOutboxEmail("tab_payment_link", {
    reference: "SP-TEST",
    guest_name: "Synthetic Guest",
    guest_email: "guest@example.invalid",
    check_in: "2027-01-10",
    check_out: "2027-01-11",
    nights: 1,
    rooms: 1,
    adults: 2,
    children: 0,
    status: "awaiting_payment",
    total_minor: 13680,
    deposit_minor: 3420,
    payment_due_at: "2026-12-19T12:00:00.000Z",
    payment_link_url: "https://book.tab.travel/pay/abc",
    price: { totalMinor: 13680, depositMinor: 3420 },
  });
  assert.ok(rendered);
  assert.match(rendered.subject, /Complete your reservation payment/);
  assert.match(rendered.html, /https:\/\/book\.tab\.travel\/pay\/abc/);
  assert.match(rendered.text, /2026-12-19T12:00:00\.000Z/);
  assert.match(rendered.text, /not confirmed until Siwa Palace verifies/);
});

test("send transaction writes link, email outbox and customer event together", () => {
  const admin = readFileSync(new URL("../src/routes/admin.ts", import.meta.url), "utf8");
  const start = admin.indexOf("/tab-payment-link/send");
  const end = admin.indexOf("/tab-payment-verified", start);
  const route = admin.slice(start, end);
  assert.match(route, /INSERT INTO email_outbox/);
  assert.match(route, /INSERT INTO reservation_payment_links/);
  assert.match(route, /'customer', 'tab_payment_link', 'sent'/);
  assert.match(route, /recipient_user_id/);
  assert.match(route, /await client\.query\("COMMIT"\)/);
});
