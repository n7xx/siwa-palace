import assert from "node:assert/strict";
import test from "node:test";
import { createProviderAuthMailer } from "../src/auth.js";
import { EMAIL_BRAND, renderBrandedEmail } from "../src/email-design.js";
import { DISPATCHABLE_KINDS, MockOutboxMailer, renderOutboxEmail } from "../src/email.js";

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
  total_minor: 450000,
  old_total_minor: 420000,
  currency: "EGP",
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
    assert.match(rendered.html, /Siwa Oasis · Egypt/);
    assert.ok(rendered.html.includes(EMAIL_BRAND.earth), kind);
    assert.ok(rendered.html.includes(EMAIL_BRAND.sky), kind);
    assert.ok(rendered.html.includes(EMAIL_BRAND.terracotta), kind);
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
