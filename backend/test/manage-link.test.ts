import assert from "node:assert/strict";
import test from "node:test";
import {
  manageLinkExpiry,
  phoneLast4Matches,
  signManageToken,
  verifyManageToken,
} from "../src/manage-link.js";

const SECRET = "synthetic-manage-link-secret-at-least-32-chars";

test("manage link: signed token verifies for its reference until checkout + 30 days", () => {
  const token = signManageToken(SECRET, "SP-ABC123", "2027-01-18");
  assert.ok(token);
  const expiry = manageLinkExpiry("2027-01-18");
  assert.ok(expiry);
  assert.equal(token.split(".")[0], String(expiry));
  assert.equal(verifyManageToken(SECRET, "SP-ABC123", token, expiry - 1), true);
  assert.equal(verifyManageToken(SECRET, "SP-ABC123", token, expiry + 1), false);
});

test("manage link: forged, cross-reference, and malformed tokens fail", () => {
  const token = signManageToken(SECRET, "SP-ABC123", "2027-01-18");
  assert.ok(token);
  const now = Math.floor(Date.parse("2027-01-01T00:00:00Z") / 1000);
  assert.equal(verifyManageToken(SECRET, "SP-XYZ789", token, now), false);
  assert.equal(
    verifyManageToken("another-secret-that-is-long-enough-1234", "SP-ABC123", token, now),
    false,
  );
  const [expiry, signature] = token.split(".");
  const flipped = `${expiry}.${signature?.startsWith("A") ? "B" : "A"}${signature?.slice(1)}`;
  assert.equal(verifyManageToken(SECRET, "SP-ABC123", flipped, now), false);
  for (const bad of ["", "abc", `${expiry}.short`, `${expiry}`, `9999999999.${signature}`]) {
    assert.equal(verifyManageToken(SECRET, "SP-ABC123", bad, now), false, bad);
  }
  assert.equal(signManageToken(SECRET, "SP-ABC123", "not-a-date"), null);
  assert.equal(signManageToken("", "SP-ABC123", "2027-01-18"), null);
});

test("manage link: phone last-4 matches digits only and needs a real number", () => {
  assert.equal(phoneLast4Matches("+20 100 123 4567", "4567"), true);
  assert.equal(phoneLast4Matches("+20 (100) 123-4567", "4567"), true);
  assert.equal(phoneLast4Matches("+201001234567", "4568"), false);
  assert.equal(phoneLast4Matches("", "4567"), false);
  // A stored number too short for the last 4 to be a partial proof.
  assert.equal(phoneLast4Matches("123456", "3456"), false);
  assert.equal(phoneLast4Matches("+201001234567", "567"), false);
  assert.equal(phoneLast4Matches("+201001234567", "45a7"), false);
});
