import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACCOUNT_STATUSES, deriveAccountStatus, isAccountStatus } from "../src/account-status.js";

test("account status has exactly four clear values", () => {
  assert.deepEqual(
    [...ACCOUNT_STATUSES],
    ["active", "disabled", "must_change_password", "unverified"],
  );
  for (const status of ACCOUNT_STATUSES) assert.equal(isAccountStatus(status), true);
  assert.equal(isAccountStatus("banned"), false);
  assert.equal(isAccountStatus("invited"), false);
  assert.equal(isAccountStatus(""), false);
  assert.equal(isAccountStatus(null), false);
});

test("deriveAccountStatus: disabled wins over every other signal", () => {
  assert.equal(
    deriveAccountStatus({
      disabledAt: new Date(),
      mustChangePassword: true,
      emailVerified: true,
      hasTeamCredential: true,
    }),
    "disabled",
  );
});

test("deriveAccountStatus: pending password change beats active and unverified", () => {
  assert.equal(
    deriveAccountStatus({
      disabledAt: null,
      mustChangePassword: true,
      emailVerified: true,
      hasTeamCredential: true,
    }),
    "must_change_password",
  );
  // Username team accounts are unverified by mailbox yet dashboard
  // trusted; the forced change is still the status that matters.
  assert.equal(
    deriveAccountStatus({
      disabledAt: null,
      mustChangePassword: true,
      emailVerified: false,
      hasTeamCredential: true,
    }),
    "must_change_password",
  );
});

test("deriveAccountStatus: verified mailbox or team credential is active", () => {
  assert.equal(
    deriveAccountStatus({
      disabledAt: null,
      mustChangePassword: false,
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
      mustChangePassword: false,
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
      mustChangePassword: false,
      emailVerified: false,
      hasTeamCredential: false,
    }),
    "unverified",
  );
});

test("last-admin guards count only enabled admins (#61)", () => {
  const admin = readFileSync(new URL("../src/routes/admin.ts", import.meta.url), "utf8");
  // Disable, role revoke and delete all serialize on the same advisory
  // lock and count enabled admins only, so a disabled admin can never
  // be the one keeping the dashboard reachable.
  assert.ok((admin.match(/pg_advisory_xact_lock\(6002\)/g) ?? []).length >= 3);
  assert.ok((admin.match(/r\.role = 'admin' AND u\.disabled_at IS NULL/g) ?? []).length >= 3);
  const migration = readFileSync(
    new URL("../migrations/0031_account_disabled.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /guard_last_admin/);
  assert.match(migration, /disabled_at IS NULL/);
});
