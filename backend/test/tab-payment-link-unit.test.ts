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

test("delivery proof publishes staff events for email delivered and account seen", () => {
  const email = readFileSync(new URL("../src/email.ts", import.meta.url), "utf8");
  assert.match(email, /row\.kind === "tab_payment_link"/);
  assert.match(email, /last_email_outbox_id = \$2/);
  assert.match(email, /'staff', 'tab_payment_link_delivery', \$1, \$2/);
  const account = readFileSync(new URL("../src/routes/account.ts", import.meta.url), "utf8");
  assert.match(account, /\/api\/me\/reservations\/:id\/tab-payment-link\/seen/);
  assert.match(account, /r\.guest_user_id = \$2/);
  assert.match(account, /'staff', 'tab_payment_link_delivery', 'seen', \$1/);
  assert.match(account, /account_seen_at IS NULL/);
  const migration = readFileSync(
    new URL("../migrations/0020_tab_payment_link_delivery.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /email_delivered_at/);
  assert.match(migration, /account_seen_at/);
  assert.match(migration, /'delivered', 'seen', 'failed'/);
});
