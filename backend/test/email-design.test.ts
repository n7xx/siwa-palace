import assert from "node:assert/strict";
import test from "node:test";
import { createProviderAuthMailer } from "../src/auth.js";
import { EMAIL_BRAND, renderBrandedEmail } from "../src/email-design.js";
import { DISPATCHABLE_KINDS, MockOutboxMailer, renderOutboxEmail } from "../src/email.js";
import { verifyManageToken } from "../src/manage-link.js";

const payload = {
  reference: "SP-PREVIEW",
  guest_name: "<Nashaat>",
  name: "Nashaat",
  room_name: { en: "Palm Courtyard Room", ar: "غرفة فناء النخيل" },
  check_in: "2027-01-15",
  check_out: "2027-01-18",
  old_check_in: "2027-01-14",
  old_check_out: "2027-01-17",
  nights: 3,
  adults: 2,
  children: 0,
  rooms: 1,
  status: "confirmed",
  total_minor: 4500,
  paid_minor: 4500,
  balance_minor: 0,
  payment_method: "Card",
  guest_email: "guest@example.com",
  rate_plan_name: "Flexible rate",
  check_in_time: "14:00",
  check_out_time: "12:00",
  nightly_rate_minor: 1500,
  subtotal_minor: 4500,
  tax_minor: 0,
  fees_minor: 0,
  deposit_minor: 900,
  payment_status: "Deposit paid",
  cancellation_policy: "Flexible cancellation",
  contact_email: "no-reply@siwapalace.com",
  hotel_address: "Siwa Palace, Siwa Oasis, Egypt",
  old_total_minor: 4200,
  currency: "USD",
  source: "website",
  subject: "Hello <script>",
  message: "A <b>sample</b> message",
  secret_field: "must-not-appear",
};

test("email design: every dispatchable template uses Siwa identity", () => {
  for (const kind of DISPATCHABLE_KINDS) {
    const rendered = renderOutboxEmail(kind, payload, {
      siteUrl: "https://staging.siwapalace.com",
    });
    assert.ok(rendered, kind);
    assert.match(rendered.html, /Siwa Palace/);
    assert.match(rendered.html, /Siwa Oasis/);
    assert.match(rendered.html, /email-logo\.jpg/, kind);
    assert.ok(rendered.html.includes(EMAIL_BRAND.terracotta) || kind.startsWith("staff"), kind);
    assert.match(rendered.html, /role="presentation"/);
    assert.doesNotMatch(rendered.html, /<script>|must-not-appear/);
    assert.doesNotMatch(rendered.text, /must-not-appear/);
    assert.match(rendered.text, /SIWA PALACE/);
  }
});

test("email design: guest confirmation is bilingual with stay details and CTA", () => {
  const rendered = renderOutboxEmail("confirmed", payload, {
    siteUrl: "https://staging.siwapalace.com",
  });
  assert.ok(rendered);
  assert.match(rendered.subject, /SP-PREVIEW/);
  assert.match(rendered.html, /Your stay is confirmed/);
  assert.match(rendered.html, /dir="rtl" lang="ar"/);
  assert.match(rendered.html, /Palm Courtyard Room/);
  assert.match(rendered.html, /15 January 2027/);
  assert.match(rendered.html, /Manage your booking/);
  for (const detail of [
    "Booking details",
    "Guest email",
    "Rate plan",
    "Check-in time",
    "Adults",
    "Children",
    "Rooms",
    "Price per night",
    "Subtotal",
    "Taxes",
    "Service fees",
    "Total",
    "Amount paid",
    "Payment status",
    "Cancellation policy",
    "Hotel contact",
    "Address",
    "تفاصيل الحجز",
  ])
    assert.match(rendered.html, new RegExp(detail));
  assert.ok(rendered.html.indexOf("Booking details") < rendered.html.indexOf("What happens next"));
  assert.match(rendered.html, /https:\/\/staging\.siwapalace\.com\/manage\?ref=SP-PREVIEW/);
  assert.match(rendered.html, /&lt;Nashaat&gt;/);
});

test("email design: unsafe CTA schemes are dropped", () => {
  const rendered = renderBrandedEmail({
    preheader: "Preview",
    eyebrow: "Siwa Palace",
    title: "Hello",
    paragraphs: ["Welcome"],
    cta: { label: "Open", url: "javascript:alert(1)" },
  });
  assert.doesNotMatch(rendered.html, /javascript:/);
  assert.doesNotMatch(rendered.text, /javascript:/);
});

test("email design: auth mail uses branded bilingual layout without storing token", async () => {
  const mock = new MockOutboxMailer();
  const audits: unknown[][] = [];
  const pool = {
    query: async (_sql: string, values: unknown[]) => {
      audits.push(values);
    },
  };
  const mailer = createProviderAuthMailer(mock, "no-reply@siwapalace.com", pool as never);
  await mailer({
    kind: "verify-email",
    to: "guest@example.com",
    url: "https://staging.siwapalace.com/api/auth/verify-email?token=sekret&next=/account",
  });
  assert.equal(mock.sent.length, 1);
  assert.match(mock.sent[0]?.html ?? "", /Verify your email/);
  assert.match(mock.sent[0]?.html ?? "", /dir="rtl" lang="ar"/);
  assert.ok((mock.sent[0]?.html ?? "").includes(EMAIL_BRAND.earth));
  assert.match(mock.sent[0]?.html ?? "", /token=sekret&amp;next/);
  assert.doesNotMatch(JSON.stringify(audits), /sekret|token=/);
});

test("email design v2: logo hero arabic title next steps and payment receipt", () => {
  const confirmed = renderOutboxEmail("confirmed", payload, {
    siteUrl: "https://staging.siwapalace.com",
  });
  assert.ok(confirmed);
  assert.match(confirmed.html, /email-logo\.jpg/);
  assert.match(confirmed.html, /og-image\.jpg/);
  assert.match(confirmed.html, /background-image:linear-gradient/);
  assert.match(confirmed.html, /width="74" height="74"/);
  assert.match(confirmed.html, /golden light/);
  assert.match(confirmed.html, /تم تأكيد إقامتك/);
  assert.match(confirmed.html, /رقم الحجز/);
  assert.match(confirmed.html, /What happens next/);
  assert.doesNotMatch(confirmed.html, /◆|undefined|NaN|\[object/);
  const payment = renderOutboxEmail("payment_received", payload, {
    siteUrl: "https://staging.siwapalace.com",
  });
  assert.ok(payment);
  assert.match(payment.html, /Payment received/);
  assert.match(payment.html, /Amount paid/);
  assert.doesNotMatch(payment.html, /Balance due|Deposit due now|Remaining at the hotel/);
  assert.match(payment.html, /تم استلام الدفع/);
});

test("email locale: customer language localizes title labels cta subject", () => {
  const fr = renderOutboxEmail(
    "confirmed",
    { ...payload, locale: "fr" },
    { siteUrl: "https://staging.siwapalace.com" },
  );
  assert.ok(fr);
  assert.match(fr.subject, /Votre séjour/);
  assert.match(fr.html, /Référence/);
  assert.match(fr.html, /Gérer votre réservation/);
  const ja = renderOutboxEmail(
    "confirmed",
    { ...payload, locale: "ja" },
    { siteUrl: "https://staging.siwapalace.com" },
  );
  assert.ok(ja);
  assert.ok(ja.html.length > 1000);
});

test("email design: confirmation carries a signed direct manage link, staff mail does not", () => {
  const secret = "synthetic-manage-link-secret-at-least-32-chars";
  const rendered = renderOutboxEmail("confirmed", payload, {
    siteUrl: "https://staging.siwapalace.com",
    manageLinkSecret: secret,
  });
  assert.ok(rendered);
  const match = /\/manage\?ref=SP-PREVIEW(?:&amp;|&)t=([0-9]+\.[A-Za-z0-9_-]+)/.exec(rendered.html);
  assert.ok(match, "signed manage link present");
  const token = match[1] as string;
  const beforeCheckout = Math.floor(Date.parse("2027-01-18T00:00:00Z") / 1000);
  assert.equal(verifyManageToken(secret, "SP-PREVIEW", token, beforeCheckout), true);
  assert.match(rendered.text, /expires 30 days after checkout/);
  assert.match(rendered.text, /last 4 digits of your booking phone/);
  const staff = renderOutboxEmail("staff_new_booking", payload, {
    siteUrl: "https://staging.siwapalace.com",
    manageLinkSecret: secret,
  });
  assert.ok(staff);
  assert.doesNotMatch(staff.html, /\/manage\?ref=/);
});

test("email amounts: deposit booking shows paid 0, deposit due now and hotel remainder once", () => {
  const rendered = renderOutboxEmail("request_received", {
    reference: "SP-AMOUNTS",
    guest_name: "Synthetic Guest",
    guest_email: "guest@example.invalid",
    check_in: "2027-01-10",
    check_out: "2027-01-11",
    nights: 1,
    rooms: 1,
    adults: 1,
    children: 0,
    status: "awaiting_payment",
    total_minor: 3420,
    price: { totalMinor: 3420, depositMinor: 855, balanceMinor: 2565 },
    rate_plan_snapshot: { payment: "deposit", cancellation: "flexible" },
  });
  assert.ok(rendered);
  for (const line of [
    "Total: US$34.20",
    "Amount paid: US$0.00",
    "Deposit due now: US$8.55",
    "Remaining at the hotel: US$25.65",
  ])
    assert.ok(rendered.text.includes(line), line);
  assert.equal(rendered.text.match(/\$8\.55/g)?.length, 1);
  assert.doesNotMatch(rendered.text, /Balance due|^Deposit:/m);
  assert.match(rendered.html, /العربون المستحق الآن/);
  assert.match(rendered.html, /المتبقي في الفندق/);
});

test("email amounts: paid deposit is not requested again and full payment leaves no remainder", () => {
  const depositPaid = renderOutboxEmail("payment_received", {
    reference: "SP-AMOUNTS-2",
    status: "confirmed",
    total_minor: 3420,
    paid_minor: 855,
    balance_minor: 2565,
    price: { totalMinor: 3420, depositMinor: 855, balanceMinor: 2565 },
    rate_plan_snapshot: { payment: "deposit" },
  });
  assert.ok(depositPaid);
  assert.ok(depositPaid.text.includes("Amount paid: US$8.55"));
  assert.ok(depositPaid.text.includes("Remaining at the hotel: US$25.65"));
  assert.doesNotMatch(depositPaid.text, /Deposit due now/);

  const full = renderOutboxEmail("request_received", {
    reference: "SP-AMOUNTS-3",
    status: "awaiting_payment",
    total_minor: 3420,
    price: { totalMinor: 3420, depositMinor: 3420, balanceMinor: 0 },
    rate_plan_snapshot: { payment: "full_prepay" },
  });
  assert.ok(full);
  assert.ok(full.text.includes("Amount paid: US$0.00"));
  assert.ok(full.text.includes("Due now: US$34.20"));
  assert.doesNotMatch(full.text, /Remaining at the hotel|Deposit due now/);
});
