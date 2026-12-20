import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ALL_TABLES,
  applyManifest,
  buildPlan,
  canonicalJson,
  DELETION_ORDER,
  emptyApprovals,
  hasFakeSignal,
  manifestSha256,
  parseBackupManifest,
  type ContentResetManifest,
  type Row,
} from "../src/ops/content-reset.js";
import { parseArgs } from "../src/content-reset.js";

const NOW = new Date("2026-12-20T12:00:00Z");
const BACKUP_TEXT = [
  "created_at=2026-12-20T11:00:00Z",
  "format=siwa-backup-v1",
  "encryption=none",
  `file=database.dump sha256=${"a".repeat(64)} bytes=123`,
  `file=storage.tar.gz sha256=${"b".repeat(64)} bytes=456`,
  "",
].join("\n");

function baseManifest(overrides: Partial<ContentResetManifest> = {}): ContentResetManifest {
  const rows: Record<string, Row[]> = {};
  for (const table of ALL_TABLES) rows[table] = [];
  rows["user"] = [
    { id: "admin-1", name: "Owner", email: "nvshvvt@gmail.com" },
    { id: "admin-2", name: "Owner Two", email: "nashaatfathy878@gmail.com" },
    { id: "gmail-guest", name: "Real Guest", email: "real.guest@gmail.com" },
    { id: "fake-user", name: "Synthetic Probe", email: "probe@example.invalid" },
    { id: "team-user", name: "Desk", email: "desk@team.siwapalace.invalid" },
  ];
  rows["user_roles"] = [
    { user_id: "admin-1", role: "admin" },
    { user_id: "admin-2", role: "admin" },
    { user_id: "fake-user", role: "staff" },
  ];
  rows["session"] = [{ id: "s1", user_id: "fake-user" }];
  rows["room_categories"] = [
    {
      id: "cat-single",
      name: { en: "Single" },
      max_occupancy: 1,
      archived: false,
      is_test: false,
      photos: [],
    },
    {
      id: "cat-double",
      name: { en: "Double" },
      max_occupancy: 2,
      archived: false,
      is_test: false,
      photos: ["storage://11111111-1111-4111-8111-111111111111"],
    },
    {
      id: "cat-triple",
      name: { en: "Triple" },
      max_occupancy: 3,
      archived: false,
      is_test: false,
      photos: [],
    },
    {
      id: "cat-old",
      name: { en: "Family" },
      max_occupancy: 4,
      archived: true,
      is_test: false,
      photos: [],
    },
    {
      id: "cat-test",
      name: { en: "Test Double" },
      max_occupancy: 2,
      archived: true,
      is_test: true,
      photos: [],
    },
  ];
  rows["physical_rooms"] = [
    { id: "room-1", category_id: "cat-double", label: "101", photos: [] },
    { id: "room-2", category_id: "cat-old", label: "Old", photos: [] },
  ];
  rows["rate_plans"] = [
    { id: "plan-1", category_id: "cat-double", name: { en: "Standard" }, is_test: false },
    { id: "plan-test", category_id: "cat-test", name: { en: "Test" }, is_test: true },
  ];
  rows["reservations"] = [
    {
      id: "res-fake",
      reference: "TEST-1",
      category_id: "cat-test",
      room_id: "room-2",
      rate_plan_id: "plan-test",
      guest_name: "Synthetic",
      guest_email: "a@example.invalid",
      guest_user_id: "fake-user",
      status: "confirmed",
    },
  ];
  rows["payments"] = [
    {
      id: "pay-fake",
      reservation_id: "res-fake",
      kind: "payment",
      status: "succeeded",
      amount_minor: "1000",
      currency: "USD",
      note: "",
      external_reference: "",
      original_payment_id: null,
    },
  ];
  rows["gallery_items"] = [
    { id: "gal-1", storage_object_id: "22222222-2222-4222-8222-222222222222", url: null },
  ];
  rows["storage_objects"] = [
    { id: "11111111-1111-4111-8111-111111111111", bucket: "site-media", object_key: "a.jpg" },
    { id: "22222222-2222-4222-8222-222222222222", bucket: "site-media", object_key: "b.jpg" },
  ];
  rows["site_content"] = [
    { id: "content-draft", key: "hero", title: { en: "Draft" }, body: {}, status: "draft" },
    { id: "content-live", key: "about", title: { en: "About" }, body: {}, status: "published" },
  ];
  for (const table of ALL_TABLES) {
    rows[table]?.sort((a, b) => (canonicalJson(a) < canonicalJson(b) ? -1 : 1));
  }
  const counts: Record<string, number> = {};
  for (const table of ALL_TABLES) counts[table] = rows[table]?.length ?? 0;
  counts["audit_events"] = 10;
  return {
    schemaVersion: 1,
    tool: "content-reset",
    environment: "production",
    generatedAt: "2026-12-20T11:30:00Z",
    database: { name: "siwa", user: "siwa_migrator" },
    backup: parseBackupManifest(BACKUP_TEXT, "siwa-backup-test"),
    counts,
    approvals: emptyApprovals(),
    rows,
    ...overrides,
  };
}

const plan = (manifest: ContentResetManifest) => buildPlan(manifest, { now: NOW });

test("fake signal detection does not flag ordinary words containing test", () => {
  assert.equal(hasFakeSignal("latest guest"), false);
  assert.equal(hasFakeSignal("Synthetic Probe"), true);
  assert.equal(hasFakeSignal("x@example.invalid"), true);
  assert.equal(hasFakeSignal("real.guest@gmail.com"), false);
});

test("plan preserves known admins, other Gmail, and exactly three categories", () => {
  const result = plan(baseManifest());
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.preservedAdminEmails, ["nashaatfathy878@gmail.com", "nvshvvt@gmail.com"]);
  assert.deepEqual(Object.keys(result.preservedCategoryIds).sort(), ["double", "single", "triple"]);
  assert.equal(result.expectedCountsAfter["room_categories"], 3);
  assert.deepEqual(result.deleteIds["room_categories"], ["cat-old", "cat-test"]);
  // Other Gmail is preserved and flagged, never auto-deleted.
  assert.ok(!result.deleteIds["user"]?.includes("gmail-guest"));
  assert.ok(result.review.some((r) => r.id === "gmail-guest"));
  // Fake users and their children are candidates.
  assert.deepEqual(result.deleteIds["user"], ["fake-user", "team-user"]);
  assert.deepEqual(result.deleteIds["session"], ["s1"]);
  // Published content preserved, draft deleted, gallery emptied.
  assert.deepEqual(result.deleteIds["site_content"], ["content-draft"]);
  assert.deepEqual(result.deleteIds["gallery_items"], ["gal-1"]);
  assert.equal(result.storageObjectsToQuarantine.length, 2);
  assert.equal(result.expectedCountsAfter["audit_events"], 11);
  // One fresh domain event from the audit insert trigger.
  assert.equal(result.expectedCountsAfter["domain_events"], 1);
});

test("allowlisted Gmail leaves review; explicit Gmail deletion needs the id", () => {
  const manifest = baseManifest();
  manifest.approvals.keepUserEmails = ["real.guest@gmail.com"];
  const kept = plan(manifest);
  assert.ok(!kept.review.some((r) => r.id === "gmail-guest"));

  const manifest2 = baseManifest();
  manifest2.approvals.deleteUserIds = ["gmail-guest"];
  assert.ok(plan(manifest2).deleteIds["user"]?.includes("gmail-guest"));
});

test("plan refuses deleting a known admin or losing canonical categories", () => {
  const manifest = baseManifest();
  manifest.approvals.deleteUserIds = ["admin-1"];
  assert.ok(plan(manifest).errors.some((e) => e.includes("known production admin")));

  const manifest2 = baseManifest();
  manifest2.rows["room_categories"] = (manifest2.rows["room_categories"] ?? []).filter(
    (c) => c["id"] !== "cat-triple",
  );
  manifest2.counts["room_categories"] = manifest2.rows["room_categories"].length;
  assert.ok(plan(manifest2).errors.some((e) => e.includes("Triple")));
});

test("real reservation/payment need explicit ids, together", () => {
  const manifest = baseManifest();
  manifest.rows["reservations"]?.push({
    id: "res-real",
    reference: "SP-100",
    category_id: "cat-double",
    room_id: "room-1",
    rate_plan_id: "plan-1",
    guest_name: "Real Guest",
    guest_email: "real.guest@gmail.com",
    guest_user_id: "gmail-guest",
    status: "confirmed",
  });
  manifest.rows["payments"]?.push({
    id: "pay-real",
    reservation_id: "res-real",
    kind: "payment",
    status: "succeeded",
    amount_minor: "5000",
    currency: "USD",
    note: "",
    external_reference: "TAB-1",
    original_payment_id: null,
  });
  manifest.counts["reservations"] = 2;
  manifest.counts["payments"] = 2;

  // Preserved by default, but it blocks room/rate deletion: plan refuses.
  const blocked = plan(manifest);
  assert.ok(blocked.errors.some((e) => e.includes("SP-100")));
  assert.ok(!blocked.deleteIds["payments"]?.includes("pay-real"));

  // Explicit reservation alone still refuses implicit payment deletion.
  manifest.approvals.deleteReservationIds = ["res-real"];
  const implicit = plan(manifest);
  assert.ok(implicit.errors.some((e) => e.includes("pay-real")));

  manifest.approvals.deletePaymentIds = ["pay-real"];
  const approved = plan(manifest);
  assert.deepEqual(approved.errors, []);
  assert.ok(approved.deleteIds["reservations"]?.includes("res-real"));
  assert.ok(approved.deleteIds["payments"]?.includes("pay-real"));
});

test("plan refuses without backup, with stale manifest, or storage missing from backup", () => {
  const noBackup = baseManifest({ backup: null });
  assert.ok(plan(noBackup).errors.some((e) => e.includes("No backup")));

  const stale = baseManifest({ generatedAt: "2026-12-18T11:30:00Z" });
  assert.ok(plan(stale).errors.some((e) => e.includes("older than")));

  const noStorage = baseManifest();
  noStorage.backup = parseBackupManifest(
    BACKUP_TEXT.replace(/file=storage.*\n/, ""),
    "siwa-backup-test",
  );
  assert.ok(plan(noStorage).errors.some((e) => e.includes("storage.tar.gz")));
});

test("backup manifest parsing rejects tampered or incomplete manifests", () => {
  assert.throws(() => parseBackupManifest("format=other\n", "x"), /siwa-backup-v1/);
  assert.throws(
    () => parseBackupManifest(BACKUP_TEXT.replace("database.dump", "other.dump"), "x"),
    /database\.dump/,
  );
  const binding = parseBackupManifest(BACKUP_TEXT, "siwa-backup-test");
  assert.equal(binding.files.length, 2);
});

test("deletion order is dependency-safe", () => {
  const at = (table: string) => DELETION_ORDER.indexOf(table as never);
  assert.ok(at("tab_receipt_allocations") < at("tab_receipts"));
  assert.ok(at("tab_receipt_allocations") < at("payments"));
  assert.ok(at("payments") < at("reservations"));
  assert.ok(at("reservation_room_assignments") < at("physical_rooms"));
  assert.ok(at("inventory_holds") < at("rate_plans"));
  assert.ok(at("physical_rooms") < at("room_categories"));
  assert.ok(at("gallery_items") < at("storage_objects"));
  assert.ok(at("support_messages") < at("support_conversations"));
  assert.ok(at("session") < at("user"));
  assert.equal(DELETION_ORDER[DELETION_ORDER.length - 1], "user");
});

test("apply is dry-run without confirm and refuses wrong hash / missing gates", async () => {
  const manifest = baseManifest();
  const queries: string[] = [];
  const fakePool = {
    connect: async () => ({
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.includes("current_database"))
          return { rows: [{ db: "siwa", usr: "siwa_migrator" }], rowCount: 1 };
        if (sql.includes("count(*)")) {
          const table = /FROM "([^"]+)"/.exec(sql)?.[1] ?? "";
          return { rows: [{ n: String(manifest.counts[table] ?? 0) }], rowCount: 1 };
        }
        const table = /FROM "([^"]+)"/.exec(sql)?.[1] ?? "";
        const rows = [...(manifest.rows[table] ?? [])].sort((a, b) =>
          canonicalJson(a) < canonicalJson(b) ? -1 : 1,
        );
        return { rows, rowCount: rows.length };
      },
      release: () => undefined,
    }),
  } as never;

  const dry = await applyManifest(fakePool, manifest, { now: NOW });
  assert.equal(dry.dryRun, true);
  assert.ok(!queries.some((q) => q.startsWith("DELETE")));
  assert.ok(queries.some((q) => q.includes("READ ONLY")));

  await assert.rejects(
    applyManifest(fakePool, manifest, { now: NOW, confirm: "0".repeat(64) }),
    /Confirmation hash/,
  );
  await assert.rejects(
    applyManifest(fakePool, manifest, { now: NOW, confirm: manifestSha256(manifest) }),
    /backup-manifest is required/,
  );
  await assert.rejects(
    applyManifest(fakePool, manifest, {
      now: NOW,
      confirm: manifestSha256(manifest),
      backupManifestText: BACKUP_TEXT,
    }),
    /maintenance-confirmed/,
  );
});

test("apply refuses on count drift", async () => {
  const manifest = baseManifest();
  const fakePool = {
    connect: async () => ({
      query: async (sql: string) => {
        if (sql.includes("current_database"))
          return { rows: [{ db: "siwa", usr: "siwa_migrator" }], rowCount: 1 };
        if (sql.includes("count(*)")) return { rows: [{ n: "999" }], rowCount: 1 };
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined,
    }),
  } as never;
  await assert.rejects(applyManifest(fakePool, manifest, { now: NOW }), /drifted/);
});

test("CLI arg parsing keeps confirm explicit", () => {
  const args = parseArgs(["apply", "--manifest", "m.json"]);
  assert.equal(args.command, "apply");
  assert.equal(args.flags.get("confirm"), undefined);
  const confirmed = parseArgs([
    "apply",
    "--manifest=m.json",
    "--confirm",
    "abc",
    "--maintenance-confirmed",
  ]);
  assert.equal(confirmed.flags.get("confirm"), "abc");
  assert.equal(confirmed.flags.get("maintenance-confirmed"), true);
});
