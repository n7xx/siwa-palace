import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderOutboxEmail } from "../src/email.js";

test("contact reply email carries the exact reply text and account note", () => {
  const rendered = renderOutboxEmail("contact_message_reply", {
    guest_name: "Raphaël Martin",
    subject: "Excursions Siwa",
    reply_body: "Hello Raphaël,\nThe safari is 1300 EGP per person shared.",
    reference: "SP-9Y7NZW",
    account_linked: true,
  });
  assert.ok(rendered);
  assert.match(rendered.subject, /Re: Excursions Siwa/);
  assert.match(rendered.subject, /SP-9Y7NZW/);
  assert.match(rendered.text, /safari is 1300 EGP per person shared/);
  assert.match(rendered.text, /account chat/);
  assert.match(rendered.html, /Open your Siwa Palace account/);
});

test("contact reply endpoint links account chat, booking and email in one route", () => {
  const route = readFileSync(new URL("../src/routes/support-chat.ts", import.meta.url), "utf8");
  assert.match(route, /contact-messages\/:id\/reply/);
  assert.match(route, /email_verified = true/);
  assert.match(route, /insertMessage\(/);
  assert.match(route, /contact_message_reply/);
  assert.match(route, /emitEvent\(\s*client,\s*"customer",\s*"support_chat"/);
});

test("contact reply history is durable, backfilled and listed in order", () => {
  const migration = readFileSync(
    new URL("../migrations/0054_contact_message_replies.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /CREATE TABLE IF NOT EXISTS contact_message_replies/);
  // Replies sent before the table existed are recovered from the email
  // outbox payload with the sender from the audit event.
  assert.match(migration, /INSERT INTO contact_message_replies/);
  assert.match(migration, /e\.payload->>'reply_body'/);
  assert.match(migration, /contact_message\.replied/);

  const route = readFileSync(new URL("../src/routes/support-chat.ts", import.meta.url), "utf8");
  assert.match(route, /INSERT INTO contact_message_replies/);

  const admin = readFileSync(new URL("../src/routes/admin.ts", import.meta.url), "utf8");
  assert.match(admin, /FROM contact_message_replies r/);
  assert.match(admin, /ORDER BY r\.created_at ASC, r\.id ASC/);
  assert.match(admin, /'sender_name', r\.sender_name/);
  assert.match(admin, /'email_status', e\.status/);
});
