import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SUDO_SCOPE,
  SUDO_TTL_SECONDS,
  USER_TRASH_RETENTION_DAYS,
  isSudoScope,
  isTrashRestorable,
  permanentDeleteConfirmationMatches,
  sudoStatusFromRow,
  trashPurgeAfter,
  type SudoSessionRow,
} from "../src/sudo.js";

test("sudo scope is fixed to user-management and TTL is ten minutes", () => {
  assert.equal(SUDO_SCOPE, "user-management");
  assert.equal(SUDO_TTL_SECONDS, 600);
  assert.equal(isSudoScope("user-management"), true);
  assert.equal(isSudoScope("payments"), false);
  assert.equal(isSudoScope(""), false);
  assert.equal(isSudoScope(undefined), false);
  assert.equal(isSudoScope(null), false);
});

test("sudoStatusFromRow reports remaining seconds and expiry", () => {
  const opened = new Date("2026-12-20T00:00:00Z");
  const row: SudoSessionRow = {
    id: "sudo-1",
    user_id: "admin-1",
    session_id: "session-1",
    scope: SUDO_SCOPE,
    auth_method: "google",
    opened_at: opened,
    expires_at: new Date(opened.getTime() + SUDO_TTL_SECONDS * 1000),
    last_used_at: null,
  };
  const active = sudoStatusFromRow(row, new Date(opened.getTime() + 60_000));
  assert.equal(active.active, true);
  assert.equal(active.remainingSeconds, 540);
  assert.equal(active.authMethod, "google");
  assert.equal(active.expiresAt?.toISOString(), "2026-12-20T00:10:00.000Z");

  const expired = sudoStatusFromRow(row, new Date(opened.getTime() + 600_000));
  assert.equal(expired.active, false);
  assert.equal(expired.remainingSeconds, 0);
  assert.equal(expired.expiresAt, null);
  assert.equal(sudoStatusFromRow(null).active, false);
});

test("trash retention is 30 days and restore closes at purge_after", () => {
  assert.equal(USER_TRASH_RETENTION_DAYS, 30);
  const deleted = new Date("2026-12-20T00:00:00Z");
  const purge = trashPurgeAfter(deleted);
  assert.equal(purge.toISOString(), "2027-01-19T00:00:00.000Z");
  assert.equal(isTrashRestorable(deleted, purge, new Date(purge.getTime() - 1)), true);
  assert.equal(isTrashRestorable(deleted, purge, purge), false);
  assert.equal(isTrashRestorable(null, purge), false);
  assert.equal(isTrashRestorable(deleted, null), false);
});

test("permanent delete confirmation must type the exact identifier", () => {
  assert.equal(permanentDeleteConfirmationMatches("desk1", "desk1"), true);
  assert.equal(permanentDeleteConfirmationMatches("  Desk1 ", "desk1"), true);
  assert.equal(permanentDeleteConfirmationMatches("Staff@Siwa.Test", "staff@siwa.test"), true);
  assert.equal(permanentDeleteConfirmationMatches("desk2", "desk1"), false);
  assert.equal(permanentDeleteConfirmationMatches("", "desk1"), false);
  assert.equal(permanentDeleteConfirmationMatches("DELETE", "desk1"), false);
});
