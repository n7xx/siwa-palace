import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCOUNT_STATUSES, deriveAccountStatus, isAccountStatus } from "../src/account-status.js";

test("account status has exactly four clear values", () => {
  assert.deepEqual([...ACCOUNT_STATUSES], ["active", "disabled", "invited", "unverified"]);
  for (const status of ACCOUNT_STATUSES) assert.equal(isAccountStatus(status), true);
  assert.equal(isAccountStatus("banned"), false);
  assert.equal(isAccountStatus(""), false);
  assert.equal(isAccountStatus(null), false);
});

test("deriveAccountStatus: disabled wins over every other signal", () => {
  assert.equal(
    deriveAccountStatus({
      disabledAt: new Date(),
      hasPendingInvitation: true,
      emailVerified: true,
      hasTeamCredential: true,
    }),
    "disabled",
  );
});

test("deriveAccountStatus: pending invitation beats active and unverified", () => {
  assert.equal(
    deriveAccountStatus({
      disabledAt: null,
      hasPendingInvitation: true,
      emailVerified: true,
      hasTeamCredential: false,
    }),
    "invited",
  );
  assert.equal(
    deriveAccountStatus({
      disabledAt: null,
      hasPendingInvitation: true,
      emailVerified: false,
      hasTeamCredential: false,
    }),
    "invited",
  );
});

test("deriveAccountStatus: verified mailbox or team credential is active", () => {
  assert.equal(
    deriveAccountStatus({
      disabledAt: null,
      hasPendingInvitation: false,
      emailVerified: true,
      hasTeamCredential: false,
    }),
    "active",
  );
  // Admin-created username/email team accounts sign in immediately even
  // before mailbox verification, so they read as active, not unverified.
  assert.equal(
    deriveAccountStatus({
      disabledAt: null,
      hasPendingInvitation: false,
      emailVerified: false,
      hasTeamCredential: true,
    }),
    "active",
  );
});

test("deriveAccountStatus: plain unverified registration", () => {
  assert.equal(
    deriveAccountStatus({
      disabledAt: null,
      hasPendingInvitation: false,
      emailVerified: false,
      hasTeamCredential: false,
    }),
    "unverified",
  );
});
