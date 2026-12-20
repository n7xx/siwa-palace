import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidPhone, normalizePhone } from "../src/phone.js";

test("booking phone validation rejects short fragments", () => {
  assert.equal(isValidPhone("123"), false);
  assert.equal(isValidPhone("+20 123"), false);
  assert.equal(isValidPhone("call me"), false);
  assert.equal(isValidPhone("+0 1234567"), false);
  assert.equal(isValidPhone("+20+1207861308"), false);
});

test("booking phone validation accepts optional and dialable numbers", () => {
  assert.equal(isValidPhone(""), true);
  assert.equal(isValidPhone("+201207861308"), true);
  assert.equal(isValidPhone("+20 1207861308"), true);
  assert.equal(isValidPhone("00201207861308"), true);
  assert.equal(isValidPhone("+1 202 555 0123"), true);
  assert.equal(isValidPhone("01012345678"), true);
});

test("booking phone normalization stores E.164", () => {
  assert.equal(normalizePhone("+201207861308"), "+201207861308");
  assert.equal(normalizePhone("+20 120 786 1308"), "+201207861308");
  assert.equal(normalizePhone("+20 (120) 786-1308", "EG"), "+201207861308");
  assert.equal(normalizePhone("00201207861308"), "+201207861308");
  assert.equal(normalizePhone("201207861308", "EG"), "+201207861308");
  assert.equal(normalizePhone("201207861308"), "+201207861308");
  assert.equal(normalizePhone("01207861308", "EG"), "+201207861308");
  assert.equal(normalizePhone("01207861308"), "+201207861308");
  assert.equal(normalizePhone("1207861308", "EG"), "+201207861308");
  assert.equal(normalizePhone("+44 20 7123 4567", "GB"), "+442071234567");
  assert.equal(normalizePhone(""), "");
});

test("booking phone normalization never guesses a foreign local country", () => {
  // Unknown calling code for the guest country: digits are preserved for
  // staff to dial as supplied, not rewritten under a guessed code.
  assert.equal(normalizePhone("07123 456789", "GB"), "07123456789");
  assert.equal(normalizePhone("07123 456789"), "07123456789");
  assert.equal(normalizePhone("123"), null);
  assert.equal(normalizePhone("+20 123"), null);
});
