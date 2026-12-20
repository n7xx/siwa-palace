import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PASSKEY_STEPUP_TTL_SECONDS,
  decodePasskeyPublicKey,
  evaluatePasskeyChallenge,
  parsePasskeyTransports,
  passkeyRpConfig,
  validPasskeyStepUpBinding,
  type PasskeyStepUpChallengeRow,
} from "../src/passkey.js";

test("passkey config: RP ID and origin derive from APP_ORIGIN per environment", () => {
  assert.deepEqual(passkeyRpConfig("https://siwapalace.com"), {
    rpID: "siwapalace.com",
    origin: "https://siwapalace.com",
    rpName: "Siwa Palace",
  });
  assert.deepEqual(passkeyRpConfig("https://staging.siwapalace.com"), {
    rpID: "staging.siwapalace.com",
    origin: "https://staging.siwapalace.com",
    rpName: "Siwa Palace",
  });
  assert.equal(passkeyRpConfig("http://localhost:3000").rpID, "localhost");
  assert.throws(() => passkeyRpConfig("http://siwapalace.com"), /https/);
  assert.equal(PASSKEY_STEPUP_TTL_SECONDS, 120);
});

test("passkey binding: one admin purpose, exact action/subject shapes", () => {
  // Opening Sudo Mode is the subjectless open_sudo admin action, the
  // same binding password/Google mint; there is no sudo purpose.
  assert.deepEqual(validPasskeyStepUpBinding({ purpose: "admin", action: "open_sudo" }), {
    purpose: "admin",
    action: "open_sudo",
    subjectId: null,
  });
  assert.equal(
    validPasskeyStepUpBinding({ purpose: "admin", action: "open_sudo", subjectId: "u1" }),
    null,
  );
  assert.equal(validPasskeyStepUpBinding({ purpose: "sudo", action: "open_sudo" }), null);
  assert.equal(validPasskeyStepUpBinding({ purpose: "sudo" }), null);
  assert.equal(
    validPasskeyStepUpBinding({ purpose: "sensitive", action: "change_email", subjectId: "u1" }),
    null,
  );
  // Admin-target actions bind to that exact admin, distinct from the
  // non-admin delete_user.
  for (const action of [
    "delete_user",
    "delete_admin_user",
    "permanent_delete_user",
    "restore_user",
  ]) {
    assert.deepEqual(validPasskeyStepUpBinding({ purpose: "admin", action, subjectId: "u9" }), {
      purpose: "admin",
      action,
      subjectId: "u9",
    });
    assert.equal(validPasskeyStepUpBinding({ purpose: "admin", action }), null);
  }
  assert.deepEqual(
    validPasskeyStepUpBinding({ purpose: "admin", action: "delete_user", subjectId: "u9" }),
    { purpose: "admin", action: "delete_user", subjectId: "u9" },
  );
  assert.equal(validPasskeyStepUpBinding({ purpose: "admin", action: "delete_user" }), null);
  assert.deepEqual(validPasskeyStepUpBinding({ purpose: "admin", action: "create_user" }), {
    purpose: "admin",
    action: "create_user",
    subjectId: null,
  });
  assert.equal(
    validPasskeyStepUpBinding({ purpose: "admin", action: "create_user", subjectId: "u1" }),
    null,
  );
  assert.equal(
    validPasskeyStepUpBinding({ purpose: "admin", action: "nope", subjectId: "u1" }),
    null,
  );
});

const NOW = new Date("2026-12-20T00:00:00Z");
function row(overrides: Partial<PasskeyStepUpChallengeRow> = {}): PasskeyStepUpChallengeRow {
  return {
    userId: "admin-1",
    sessionId: "session-1",
    purpose: "admin",
    action: "delete_user",
    subjectId: "target-1",
    expiresAt: new Date(NOW.getTime() + 60_000),
    usedAt: null,
    ...overrides,
  };
}
const caller = { userId: "admin-1", sessionId: "session-1" };

test("passkey challenge: bound admin and session may attempt exactly its binding", () => {
  assert.deepEqual(evaluatePasskeyChallenge(row(), caller, NOW), {
    ok: true,
    binding: { purpose: "admin", action: "delete_user", subjectId: "target-1" },
  });
  assert.deepEqual(
    evaluatePasskeyChallenge(
      row({ purpose: "admin", action: "open_sudo", subjectId: null }),
      caller,
      NOW,
    ),
    { ok: true, binding: { purpose: "admin", action: "open_sudo", subjectId: null } },
  );
});

test("passkey challenge: cross-user, cross-session, replay and expiry reject", () => {
  assert.deepEqual(
    evaluatePasskeyChallenge(row(), { userId: "admin-2", sessionId: "session-1" }, NOW),
    {
      ok: false,
      reason: "cross_user",
    },
  );
  assert.deepEqual(
    evaluatePasskeyChallenge(row(), { userId: "admin-1", sessionId: "session-2" }, NOW),
    {
      ok: false,
      reason: "cross_session",
    },
  );
  assert.deepEqual(evaluatePasskeyChallenge(row({ usedAt: NOW }), caller, NOW), {
    ok: false,
    reason: "already_used",
  });
  assert.deepEqual(
    evaluatePasskeyChallenge(row({ expiresAt: new Date(NOW.getTime() - 1) }), caller, NOW),
    { ok: false, reason: "expired" },
  );
  assert.deepEqual(evaluatePasskeyChallenge(row({ expiresAt: NOW }), caller, NOW), {
    ok: false,
    reason: "expired",
  });
  // A tampered binding shape in storage never evaluates as usable.
  assert.deepEqual(
    evaluatePasskeyChallenge(
      row({ purpose: "sudo", action: "open_sudo", subjectId: null }),
      caller,
      NOW,
    ),
    { ok: false, reason: "invalid_binding" },
  );
});

test("passkey stored values: public key decoding and transports are tolerant", () => {
  const bytes = Uint8Array.from([0xfb, 0xff, 0x00, 0x10]);
  assert.deepEqual(decodePasskeyPublicKey(Buffer.from(bytes).toString("base64")), bytes);
  assert.deepEqual(decodePasskeyPublicKey(Buffer.from(bytes).toString("base64url")), bytes);
  assert.deepEqual(parsePasskeyTransports("internal,hybrid"), ["internal", "hybrid"]);
  assert.deepEqual(parsePasskeyTransports("internal,evil,, usb "), ["internal", "usb"]);
  assert.deepEqual(parsePasskeyTransports(null), []);
  assert.deepEqual(parsePasskeyTransports(""), []);
});
