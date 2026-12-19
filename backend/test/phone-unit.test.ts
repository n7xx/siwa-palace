import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidPhone } from "../src/phone.js";

test("booking phone validation rejects short fragments", () => {
  assert.equal(isValidPhone("123"), false);
  assert.equal(isValidPhone("+20 123"), false);
  assert.equal(isValidPhone("call me"), false);
  assert.equal(isValidPhone("+0 1234567"), false);
});

test("booking phone validation accepts optional and dialable numbers", () => {
  assert.equal(isValidPhone(""), true);
  assert.equal(isValidPhone("+20 1207861308"), true);
  assert.equal(isValidPhone("+1 202 555 0123"), true);
  assert.equal(isValidPhone("01012345678"), true);
});
