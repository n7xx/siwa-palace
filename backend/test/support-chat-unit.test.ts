import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SUPPORT_MESSAGE_MAX_CHARS,
  guestSupportMessageSchema,
  hashGuestSupportToken,
  supportMessageSchema,
} from "../src/routes/support-chat.js";

test("support message schema is text-only and bounded", () => {
  assert.equal(supportMessageSchema.parse({ body: "  hello\nworld\t" }).body, "hello\nworld");
  assert.equal(supportMessageSchema.safeParse({ body: "" }).success, false);
  assert.equal(supportMessageSchema.safeParse({ body: "   " }).success, false);
  assert.equal(
    supportMessageSchema.safeParse({ body: "x".repeat(SUPPORT_MESSAGE_MAX_CHARS) }).success,
    true,
  );
  assert.equal(
    supportMessageSchema.safeParse({ body: "x".repeat(SUPPORT_MESSAGE_MAX_CHARS + 1) }).success,
    false,
  );
  // No attachment/file fields can ride along: the schema is strict.
  assert.equal(
    supportMessageSchema.safeParse({ body: "hi", attachmentUrl: "https://x.invalid/a.png" })
      .success,
    false,
  );
  assert.equal(supportMessageSchema.safeParse({ body: "hi", file: {} }).success, false);
  // Control characters are refused; newline and tab stay allowed.
  assert.equal(supportMessageSchema.safeParse({ body: "a\u0000b" }).success, false);
  assert.equal(supportMessageSchema.safeParse({ body: "a\u001b[31mb" }).success, false);
  assert.equal(supportMessageSchema.safeParse({ body: "a\nb\tc" }).success, true);
  assert.equal(
    supportMessageSchema.safeParse({ body: "hi", clientRequestId: "not-a-uuid" }).success,
    false,
  );
});

test("guest support allows optional name/email and hashes its token", () => {
  assert.equal(guestSupportMessageSchema.safeParse({ body: "hi" }).success, true);
  assert.equal(
    guestSupportMessageSchema.safeParse({ body: "hi", name: "Guest", email: "g@example.com" })
      .success,
    true,
  );
  assert.equal(guestSupportMessageSchema.safeParse({ body: "hi", email: "bad" }).success, false);
  assert.equal(hashGuestSupportToken("secret-token").length, 64);
  assert.notEqual(hashGuestSupportToken("secret-token"), "secret-token");
});
