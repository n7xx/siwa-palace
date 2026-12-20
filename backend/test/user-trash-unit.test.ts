import { test } from "node:test";
import assert from "node:assert/strict";
import {
  USER_TRASH_RETENTION_DAYS,
  isTrashRestorable,
  permanentDeleteConfirmationMatches,
  trashPurgeAfter,
} from "../src/user-trash.js";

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
