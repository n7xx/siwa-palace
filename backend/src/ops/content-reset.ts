import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

/**
 * Safe fake-data cleanup ("content reset") operations tool.
 *
 * The workflow is manifest-driven and dry-run by default:
 *   inventory -> operator edits approvals -> plan -> apply --confirm <sha256>
 *   -> verify
 *
 * Safety contract (see docs/content-reset.md):
 * - Nothing is deleted without an approved manifest whose SHA-256 the
 *   operator passes back with --confirm, plus a fresh verified backup
 *   manifest bound into that manifest.
 * - The two known production admins and exactly the Single/Double/Triple
 *   room categories are always preserved. Any plan that would delete them
 *   is refused.
 * - Other Gmail users are preserved and flagged unless explicitly
 *   allowlisted (keep) or explicitly listed by id (delete) in the manifest.
 * - Real-looking reservations/payments are preserved unless explicitly
 *   classified by id in the manifest approvals. If a preserved row depends
 *   on inventory scheduled for deletion, the plan is refused instead of
 *   silently cascading.
 * - Apply re-inventories inside one transaction under table locks and
 *   refuses on any count/row drift from the manifest.
 * - Audit history is retained; one cleanup audit event is appended.
 * - Storage binaries are never unlinked by the database transaction. Apply
 *   reports the exact object keys and optionally moves them to a quarantine
 *   directory after commit.
 */

export const KNOWN_ADMIN_EMAILS = ["nvshvvt@gmail.com", "nashaatfathy878@gmail.com"] as const;

export const CANONICAL_CATEGORIES = [
  { kind: "single", name: "Single", maxOccupancy: 1, sortOrder: 0 },
  { kind: "double", name: "Double", maxOccupancy: 2, sortOrder: 1 },
  { kind: "triple", name: "Triple", maxOccupancy: 3, sortOrder: 2 },
] as const;

export type EnvironmentName = "staging" | "production";
export type Classification = "preserve" | "review_preserve" | "delete_candidate";

export const ALL_TABLES = [
  "user",
  "session",
  "account",
  "verification",
  "user_roles",
  "profiles",
  "bootstrap_state",
  "invitations",
  "reauth_grants",
  "audit_events",
  "rate_limits",
  "room_categories",
  "physical_rooms",
  "rate_plans",
  "inventory_blocks",
  "booking_settings",
  "reservations",
  "payments",
  "site_content",
  "faqs",
  "gallery_items",
  "site_settings",
  "contact_messages",
  "notification_settings",
  "email_outbox",
  "used_captcha_tokens",
  "storage_objects",
  "inventory_holds",
  "domain_events",
  "tab_receipts",
  "tab_receipt_allocations",
  "reservation_room_assignments",
  "inventory_hold_room_assignments",
  "reservation_payment_links",
  "google_reauth_challenges",
  "support_conversations",
  "support_messages",
  "support_conversation_reads",
  "gallery_categories",
  "team_credentials",
  "reservation_change_requests",
  "email_change_requests",
  "sudo_sessions",
  "passkey",
  "passkey_stepup_challenges",
  "schema_migrations",
] as const;

export type TableName = (typeof ALL_TABLES)[number];

/** Dependency-safe deletion order. Children before parents, users last. */
export const DELETION_ORDER: readonly TableName[] = [
  "tab_receipt_allocations",
  "tab_receipts",
  "reservation_payment_links",
  "payments",
  "reservation_change_requests",
  "reservation_room_assignments",
  "inventory_hold_room_assignments",
  "inventory_holds",
  "reservations",
  "inventory_blocks",
  "rate_plans",
  "physical_rooms",
  "room_categories",
  "support_messages",
  "support_conversation_reads",
  "support_conversations",
  "contact_messages",
  "email_outbox",
  "domain_events",
  "gallery_items",
  "gallery_categories",
  "site_content",
  "faqs",
  "storage_objects",
  "invitations",
  "email_change_requests",
  "google_reauth_challenges",
  "passkey_stepup_challenges",
  "passkey",
  "sudo_sessions",
  "reauth_grants",
  "verification",
  "session",
  "account",
  "profiles",
  "user_roles",
  "team_credentials",
  "user",
];

export type Row = Record<string, unknown>;

export interface Approvals {
  keepUserEmails: string[];
  deleteUserIds: string[];
  deleteReservationIds: string[];
  deletePaymentIds: string[];
  deleteTabReceiptIds: string[];
  deleteHoldIds: string[];
  deleteContentIds: string[];
  deleteFaqIds: string[];
  deleteGalleryCategoryIds: string[];
  deleteContactMessageIds: string[];
  deleteSupportConversationIds: string[];
  deleteEmailOutboxIds: string[];
}

export const emptyApprovals = (): Approvals => ({
  keepUserEmails: [],
  deleteUserIds: [],
  deleteReservationIds: [],
  deletePaymentIds: [],
  deleteTabReceiptIds: [],
  deleteHoldIds: [],
  deleteContentIds: [],
  deleteFaqIds: [],
  deleteGalleryCategoryIds: [],
  deleteContactMessageIds: [],
  deleteSupportConversationIds: [],
  deleteEmailOutboxIds: [],
});

export interface BackupBinding {
  /** Operator-supplied identifier, e.g. the backup directory name. */
  id: string;
  /** SHA-256 of the backup.sh manifest.txt bound at inventory time. */
  manifestSha256: string;
  /** created_at parsed from that backup manifest. */
  createdAt: string;
  files: string[];
}

export interface ContentResetManifest {
  schemaVersion: 1;
  tool: "content-reset";
  environment: EnvironmentName;
  generatedAt: string;
  database: { name: string; user: string };
  backup: BackupBinding | null;
  counts: Record<string, number>;
  approvals: Approvals;
  /**
   * Reference-only row snapshots (ids, foreign keys, classification inputs).
   * No message bodies, tokens, passwords, or payment secrets are captured.
   */
  rows: Record<string, Row[]>;
}

export interface ClassifiedRow {
  id: string;
  classification: Classification;
  reasons: string[];
}

export interface ContentResetPlan {
  environment: EnvironmentName;
  manifestSha256: string;
  errors: string[];
  warnings: string[];
  /** Rows flagged for owner review; all of them are preserved. */
  review: { table: string; id: string; label: string; reasons: string[] }[];
  deleteCounts: Record<string, number>;
  expectedCountsAfter: Record<string, number>;
  deleteIds: Record<string, string[]>;
  preservedAdminEmails: string[];
  preservedCategoryIds: Record<string, string>;
  storageObjectsToQuarantine: { id: string; bucket: string; objectKey: string }[];
  deletionOrder: readonly TableName[];
}

export class ContentResetError extends Error {}

// ---------------------------------------------------------------------------
// Small pure helpers
// ---------------------------------------------------------------------------

export const normalizeEmail = (value: unknown): string =>
  typeof value === "string" ? value.trim().toLowerCase() : "";

export const isGmail = (email: string): boolean =>
  /@(gmail|googlemail)\.com$/.test(normalizeEmail(email));

const FAKE_TOKEN =
  /(^|[^a-z])(test|testing|synthetic|demo|sample|probe|fake|dummy|placeholder|qa|seed|fixture)([^a-z]|$)/;

/** Strong fake/test signal in a name, email, note, or reference. */
export function hasFakeSignal(...values: unknown[]): boolean {
  for (const value of values) {
    if (typeof value !== "string" || !value) continue;
    const text = value.toLowerCase();
    const email = normalizeEmail(text);
    if (
      email.endsWith(".invalid") ||
      email.endsWith(".example") ||
      email.endsWith(".test") ||
      /@(example\.(com|org|net)|[^@]*\.example\.(com|org|net))$/.test(email) ||
      email.includes("@team.siwapalace.invalid")
    ) {
      return true;
    }
    if (FAKE_TOKEN.test(text)) return true;
  }
  return false;
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export const sha256Hex = (text: string): string => createHash("sha256").update(text).digest("hex");

export const manifestSha256 = (manifest: ContentResetManifest): string =>
  sha256Hex(canonicalJson(manifest));

const str = (row: Row, key: string): string =>
  row[key] === null || row[key] === undefined ? "" : String(row[key]);
const bool = (row: Row, key: string): boolean => row[key] === true;
const idsOf = (rows: Row[], key = "id"): string[] => rows.map((r) => str(r, key)).filter(Boolean);
const sortedUnique = (values: Iterable<string>): string[] => [...new Set(values)].sort();

function englishName(row: Row): string {
  const name = row["name"];
  if (name && typeof name === "object" && !Array.isArray(name)) {
    const en = (name as Record<string, unknown>)["en"];
    return typeof en === "string" ? en.trim() : "";
  }
  return typeof name === "string" ? name.trim() : "";
}

const storageRefId = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const match = /^storage:\/\/([0-9a-fA-F-]{36})$/.exec(value.trim());
  return match?.[1]?.toLowerCase() ?? null;
};

function storageRefsInText(value: unknown, into: Set<string>): void {
  if (typeof value === "string") {
    for (const match of value.matchAll(
      /storage:\/\/([0-9a-fA-F-]{36})|\/api\/storage\/objects\/([0-9a-fA-F-]{36})\/download/g,
    )) {
      const id = (match[1] ?? match[2])?.toLowerCase();
      if (id) into.add(id);
    }
    return;
  }
  if (Array.isArray(value)) value.forEach((v) => storageRefsInText(v, into));
  else if (value && typeof value === "object") {
    Object.values(value as Record<string, unknown>).forEach((v) => storageRefsInText(v, into));
  }
}

// ---------------------------------------------------------------------------
// Backup manifest (scripts/ops/backup.sh output)
// ---------------------------------------------------------------------------

export function parseBackupManifest(text: string, backupId: string): BackupBinding {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const kv = new Map<string, string>();
  const files: string[] = [];
  for (const line of lines) {
    if (line.startsWith("file=")) {
      const match = /^file=(\S+) sha256=([0-9a-f]{64}) bytes=(\d+)$/.exec(line);
      if (!match) throw new ContentResetError(`Malformed backup manifest file line: ${line}`);
      files.push(match[1] as string);
    } else {
      const eq = line.indexOf("=");
      if (eq > 0) kv.set(line.slice(0, eq), line.slice(eq + 1));
    }
  }
  if (kv.get("format") !== "siwa-backup-v1") {
    throw new ContentResetError("Backup manifest format is not siwa-backup-v1");
  }
  const createdAt = kv.get("created_at") ?? "";
  if (!createdAt || Number.isNaN(Date.parse(createdAt))) {
    throw new ContentResetError("Backup manifest has no valid created_at");
  }
  if (!files.some((f) => /^database\.dump(\.(age|gpg))?$/.test(f))) {
    throw new ContentResetError("Backup manifest has no database.dump artifact");
  }
  if (!backupId.trim()) throw new ContentResetError("A backup id is required");
  return {
    id: backupId.trim(),
    manifestSha256: sha256Hex(text),
    createdAt: new Date(createdAt).toISOString(),
    files: files.sort(),
  };
}

// ---------------------------------------------------------------------------
// Plan builder (pure; authoritative classification from manifest rows)
// ---------------------------------------------------------------------------

export interface PlanOptions {
  now?: Date;
  maxManifestAgeHours?: number;
  /** Plan command may inspect a manifest before backup; apply may not. */
  requireBackup?: boolean;
}

export function buildPlan(
  manifest: ContentResetManifest,
  options: PlanOptions = {},
): ContentResetPlan {
  const errors: string[] = [];
  const warnings: string[] = [];
  const review: ContentResetPlan["review"] = [];
  const rows = (table: TableName): Row[] => manifest.rows[table] ?? [];
  const approvals = { ...emptyApprovals(), ...manifest.approvals };
  const keepEmails = new Set(approvals.keepUserEmails.map(normalizeEmail));
  const explicit = (list: string[]) => new Set(list);

  if (manifest.schemaVersion !== 1 || manifest.tool !== "content-reset") {
    errors.push("Manifest schemaVersion/tool is not recognized");
  }
  for (const table of ALL_TABLES) {
    if (typeof manifest.counts[table] !== "number") {
      errors.push(`Manifest is missing the count for table ${table}`);
    }
  }

  // Freshness + backup binding.
  const now = options.now ?? new Date();
  const generatedAt = Date.parse(manifest.generatedAt);
  const maxAgeMs = (options.maxManifestAgeHours ?? 24) * 3600_000;
  if (Number.isNaN(generatedAt)) errors.push("Manifest generatedAt is invalid");
  else if (now.getTime() - generatedAt > maxAgeMs) {
    errors.push(
      `Manifest is older than ${options.maxManifestAgeHours ?? 24}h; re-run inventory under a write freeze`,
    );
  } else if (generatedAt - now.getTime() > 3600_000) {
    errors.push("Manifest generatedAt is in the future");
  }
  if (!manifest.backup) {
    const message =
      "No backup is bound into the manifest; run backup.sh + verify-backup.sh, then inventory with --backup-manifest and --backup-id";
    if (options.requireBackup === false) warnings.push(message);
    else errors.push(message);
  } else {
    const backupAt = Date.parse(manifest.backup.createdAt);
    if (Number.isNaN(backupAt)) errors.push("Bound backup createdAt is invalid");
    else if (!Number.isNaN(generatedAt) && backupAt > generatedAt + 5 * 60_000) {
      errors.push("Bound backup was created after the inventory; inventory must follow the backup");
    } else if (!Number.isNaN(generatedAt) && generatedAt - backupAt > 24 * 3600_000) {
      errors.push("Bound backup is more than 24h older than the inventory; take a fresh backup");
    }
    if (
      (manifest.counts["storage_objects"] ?? 0) > 0 &&
      !manifest.backup.files.some((f) => /^storage\.tar\.gz(\.(age|gpg))?$/.test(f))
    ) {
      errors.push(
        "Storage objects exist but the bound backup has no storage.tar.gz artifact; back up the storage volume with the database",
      );
    }
  }

  // --- Users ---------------------------------------------------------------
  const users = rows("user");
  const rolesByUser = new Map<string, string[]>();
  for (const role of rows("user_roles")) {
    const list = rolesByUser.get(str(role, "user_id")) ?? [];
    list.push(str(role, "role"));
    rolesByUser.set(str(role, "user_id"), list);
  }
  const userById = new Map(users.map((u) => [str(u, "id"), u]));
  const deleteUserIds = new Set<string>();
  const preservedAdminEmails: string[] = [];

  for (const id of approvals.deleteUserIds) {
    if (!userById.has(id)) errors.push(`approvals.deleteUserIds contains unknown user id ${id}`);
  }
  for (const email of keepEmails) {
    if (!users.some((u) => normalizeEmail(u["email"]) === email)) {
      errors.push(`approvals.keepUserEmails contains unknown email ${email}`);
    }
  }

  for (const user of users) {
    const id = str(user, "id");
    const email = normalizeEmail(user["email"]);
    const knownAdmin = (KNOWN_ADMIN_EMAILS as readonly string[]).includes(email);
    if (knownAdmin) {
      preservedAdminEmails.push(email);
      if (approvals.deleteUserIds.includes(id)) {
        errors.push(`Refusing to delete known production admin ${email}`);
      }
      if (!(rolesByUser.get(id) ?? []).includes("admin")) {
        errors.push(`Known production admin ${email} does not hold the admin role`);
      }
      continue;
    }
    if (keepEmails.has(email)) {
      if (approvals.deleteUserIds.includes(id)) {
        errors.push(`User ${email} is both allowlisted to keep and listed for deletion`);
      }
      continue;
    }
    if (approvals.deleteUserIds.includes(id)) {
      deleteUserIds.add(id);
      continue;
    }
    if (isGmail(email)) {
      review.push({
        table: "user",
        id,
        label: email,
        reasons: ["gmail_not_allowlisted_preserved"],
      });
      continue;
    }
    if (hasFakeSignal(email, user["name"])) {
      deleteUserIds.add(id);
      continue;
    }
    review.push({ table: "user", id, label: email, reasons: ["ambiguous_user_preserved"] });
  }

  if (manifest.environment === "production") {
    for (const email of KNOWN_ADMIN_EMAILS) {
      if (!preservedAdminEmails.includes(email)) {
        errors.push(`Known production admin ${email} is missing from the production inventory`);
      }
    }
  }
  const remainingAdmins = users.filter(
    (u) =>
      !deleteUserIds.has(str(u, "id")) && (rolesByUser.get(str(u, "id")) ?? []).includes("admin"),
  );
  if (remainingAdmins.length === 0) {
    errors.push("Plan would leave no admin account; refusing");
  }

  // --- Room categories -------------------------------------------------------
  const categories = rows("room_categories");
  const preservedCategoryIds: Record<string, string> = {};
  const deleteCategoryIds = new Set<string>();
  for (const canonical of CANONICAL_CATEGORIES) {
    const matches = categories.filter(
      (c) =>
        englishName(c).toLowerCase() === canonical.kind &&
        Number(c["max_occupancy"]) === canonical.maxOccupancy &&
        !bool(c, "archived") &&
        !c["deleted_at"],
    );
    if (matches.length !== 1) {
      errors.push(
        `Expected exactly one unarchived ${canonical.name} category with max_occupancy ${canonical.maxOccupancy}, found ${matches.length}`,
      );
    } else {
      preservedCategoryIds[canonical.kind] = str(matches[0] as Row, "id");
    }
  }
  const preservedCategorySet = new Set(Object.values(preservedCategoryIds));
  for (const category of categories) {
    const id = str(category, "id");
    if (!preservedCategorySet.has(id)) deleteCategoryIds.add(id);
  }
  const testCategoryIds = new Set(
    categories.filter((c) => bool(c, "is_test")).map((c) => str(c, "id")),
  );

  // --- Inventory that is always replaced ------------------------------------
  const rooms = rows("physical_rooms");
  const deleteRoomIds = new Set(idsOf(rooms));
  const ratePlans = rows("rate_plans");
  const deleteRatePlanIds = new Set(idsOf(ratePlans));
  const testRatePlanIds = new Set(
    ratePlans.filter((p) => bool(p, "is_test")).map((p) => str(p, "id")),
  );

  // --- Reservations, payments, Tab ------------------------------------------
  const reservations = rows("reservations");
  const explicitReservations = explicit(approvals.deleteReservationIds);
  for (const id of explicitReservations) {
    if (!reservations.some((r) => str(r, "id") === id)) {
      errors.push(`approvals.deleteReservationIds contains unknown reservation id ${id}`);
    }
  }
  const deleteReservationIds = new Set<string>();
  for (const reservation of reservations) {
    const id = str(reservation, "id");
    const reasons: string[] = [];
    if (explicitReservations.has(id)) reasons.push("explicit_manifest_id");
    if (
      hasFakeSignal(reservation["guest_email"], reservation["guest_name"], reservation["reference"])
    )
      reasons.push("fake_signal");
    if (deleteUserIds.has(str(reservation, "guest_user_id"))) reasons.push("guest_user_deleted");
    if (testCategoryIds.has(str(reservation, "category_id"))) reasons.push("test_category");
    if (testRatePlanIds.has(str(reservation, "rate_plan_id"))) reasons.push("test_rate_plan");
    if (reasons.length > 0) deleteReservationIds.add(id);
    else {
      review.push({
        table: "reservations",
        id,
        label: str(reservation, "reference") || id,
        reasons: ["real_looking_reservation_preserved"],
      });
      // A preserved reservation must not depend on inventory being removed.
      const blockers: string[] = [];
      if (deleteCategoryIds.has(str(reservation, "category_id")))
        blockers.push("non-canonical category");
      if (deleteRoomIds.has(str(reservation, "room_id"))) blockers.push("physical room");
      if (deleteRatePlanIds.has(str(reservation, "rate_plan_id"))) blockers.push("rate plan");
      if (blockers.length > 0) {
        errors.push(
          `Preserved reservation ${str(reservation, "reference") || id} depends on ${blockers.join(", ")} scheduled for deletion; classify it explicitly in approvals.deleteReservationIds or resolve the dependency first`,
        );
      }
    }
  }

  const payments = rows("payments");
  const explicitPayments = explicit(approvals.deletePaymentIds);
  for (const id of explicitPayments) {
    if (!payments.some((p) => str(p, "id") === id)) {
      errors.push(`approvals.deletePaymentIds contains unknown payment id ${id}`);
    }
  }
  const deletePaymentIds = new Set<string>();
  for (const payment of payments) {
    const id = str(payment, "id");
    const reservationId = str(payment, "reservation_id");
    if (explicitPayments.has(id) || hasFakeSignal(payment["note"], payment["external_reference"])) {
      deletePaymentIds.add(id);
    } else if (deleteReservationIds.has(reservationId)) {
      if (explicitReservations.has(reservationId)) {
        errors.push(
          `Payment ${id} belongs to explicitly deleted reservation ${reservationId} but is not itself classified in approvals.deletePaymentIds; refusing to delete a real-looking payment implicitly`,
        );
      } else {
        deletePaymentIds.add(id);
      }
    } else {
      review.push({
        table: "payments",
        id,
        label: `${str(payment, "kind")} ${str(payment, "amount_minor")} ${str(payment, "currency")}`,
        reasons: ["real_looking_payment_preserved"],
      });
    }
  }
  // Refund rows reference their original payment; deleting one side only
  // would break the ledger chain.
  for (const payment of payments) {
    const original = str(payment, "original_payment_id");
    if (original && deletePaymentIds.has(str(payment, "id")) !== deletePaymentIds.has(original)) {
      errors.push(
        `Payment ${str(payment, "id")} and its original payment ${original} must be classified together`,
      );
    }
  }

  const allocations = rows("tab_receipt_allocations");
  const receipts = rows("tab_receipts");
  const explicitReceipts = explicit(approvals.deleteTabReceiptIds);
  for (const id of explicitReceipts) {
    if (!receipts.some((r) => str(r, "id") === id)) {
      errors.push(`approvals.deleteTabReceiptIds contains unknown receipt id ${id}`);
    }
  }
  const deleteReceiptIds = new Set<string>();
  for (const receipt of receipts) {
    const id = str(receipt, "id");
    const own = allocations.filter((a) => str(a, "receipt_id") === id);
    const allPaymentsDeleted =
      own.length > 0 && own.every((a) => deletePaymentIds.has(str(a, "payment_id")));
    if (
      explicitReceipts.has(id) ||
      hasFakeSignal(receipt["note"], receipt["external_reference"]) ||
      allPaymentsDeleted
    ) {
      deleteReceiptIds.add(id);
    } else if (own.some((a) => deletePaymentIds.has(str(a, "payment_id")))) {
      warnings.push(
        `Tab receipt ${id} is preserved but some of its allocations are deleted; its allocated total will change`,
      );
      review.push({ table: "tab_receipts", id, label: id, reasons: ["partial_allocation_delete"] });
    } else {
      review.push({
        table: "tab_receipts",
        id,
        label: id,
        reasons: ["real_looking_receipt_preserved"],
      });
    }
  }

  // --- Holds ------------------------------------------------------------------
  const holds = rows("inventory_holds");
  const explicitHolds = explicit(approvals.deleteHoldIds);
  const deleteHoldIds = new Set<string>();
  for (const hold of holds) {
    const id = str(hold, "id");
    if (
      explicitHolds.has(id) ||
      str(hold, "status") !== "active" ||
      hasFakeSignal(hold["guest_email"]) ||
      deleteUserIds.has(str(hold, "guest_user_id")) ||
      testCategoryIds.has(str(hold, "category_id")) ||
      testRatePlanIds.has(str(hold, "rate_plan_id"))
    ) {
      deleteHoldIds.add(id);
    } else {
      errors.push(
        `Active hold ${id} is preserved but depends on inventory scheduled for deletion; classify it in approvals.deleteHoldIds or let it expire first`,
      );
    }
  }

  // --- Content, gallery, messages ---------------------------------------------
  const classifyContent = (table: "site_content" | "faqs", explicitIds: string[]): Set<string> => {
    const set = new Set<string>();
    const explicitSet = explicit(explicitIds);
    for (const row of rows(table)) {
      const id = str(row, "id");
      const status = str(row, "status");
      if (
        explicitSet.has(id) ||
        status === "draft" ||
        status === "needs_verification" ||
        hasFakeSignal(row["key"], JSON.stringify(row["title"] ?? row["question"] ?? ""))
      ) {
        set.add(id);
      } else {
        review.push({
          table,
          id,
          label: str(row, "key") || id,
          reasons: [`${status || "unknown"}_content_preserved`],
        });
      }
    }
    for (const id of explicitSet) {
      if (!rows(table).some((r) => str(r, "id") === id)) {
        errors.push(`Approvals contain unknown ${table} id ${id}`);
      }
    }
    return set;
  };
  const deleteContentIds = classifyContent("site_content", approvals.deleteContentIds);
  const deleteFaqIds = classifyContent("faqs", approvals.deleteFaqIds);

  const galleryItems = rows("gallery_items");
  const deleteGalleryItemIds = new Set(idsOf(galleryItems));
  const galleryCategories = rows("gallery_categories");
  const deleteGalleryCategoryIds = new Set(
    approvals.deleteGalleryCategoryIds.filter((id) =>
      galleryCategories.some((c) => str(c, "id") === id),
    ),
  );
  for (const id of approvals.deleteGalleryCategoryIds) {
    if (!deleteGalleryCategoryIds.has(id)) {
      errors.push(`approvals.deleteGalleryCategoryIds contains unknown id ${id}`);
    }
  }

  const contactMessages = rows("contact_messages");
  const explicitContacts = explicit(approvals.deleteContactMessageIds);
  const deleteContactIds = new Set<string>();
  for (const message of contactMessages) {
    const id = str(message, "id");
    if (
      explicitContacts.has(id) ||
      hasFakeSignal(message["email"], message["name"], message["subject"])
    ) {
      deleteContactIds.add(id);
    } else {
      review.push({
        table: "contact_messages",
        id,
        label: str(message, "email") || id,
        reasons: ["real_looking_message_preserved"],
      });
    }
  }

  const conversations = rows("support_conversations");
  const explicitConversations = explicit(approvals.deleteSupportConversationIds);
  const deleteConversationIds = new Set<string>();
  for (const conversation of conversations) {
    const id = str(conversation, "id");
    if (
      explicitConversations.has(id) ||
      deleteUserIds.has(str(conversation, "customer_user_id")) ||
      hasFakeSignal(conversation["guest_email"], conversation["guest_name"])
    ) {
      deleteConversationIds.add(id);
    } else {
      review.push({
        table: "support_conversations",
        id,
        label: str(conversation, "guest_email") || str(conversation, "customer_user_id") || id,
        reasons: ["real_looking_conversation_preserved"],
      });
    }
  }
  const supportMessages = rows("support_messages");
  for (const message of supportMessages) {
    if (
      !deleteConversationIds.has(str(message, "conversation_id")) &&
      deleteUserIds.has(str(message, "sender_user_id"))
    ) {
      errors.push(
        `Preserved support conversation ${str(message, "conversation_id")} contains messages from user ${str(message, "sender_user_id")} scheduled for deletion; deleting that user would cascade-erase them. Classify the conversation explicitly or keep the user`,
      );
    }
  }

  const outbox = rows("email_outbox");
  const explicitOutbox = explicit(approvals.deleteEmailOutboxIds);
  const deleteOutboxIds = new Set<string>();
  for (const row of outbox) {
    const id = str(row, "id");
    if (
      explicitOutbox.has(id) ||
      deleteReservationIds.has(str(row, "reservation_id")) ||
      hasFakeSignal(row["to_email"])
    ) {
      deleteOutboxIds.add(id);
    }
  }

  // --- Storage ------------------------------------------------------------------
  const preservedStorageRefs = new Set<string>();
  const deletedStorageRefs = new Set<string>();
  const noteRefs = (value: unknown, deleted: boolean) =>
    storageRefsInText(value, deleted ? deletedStorageRefs : preservedStorageRefs);
  for (const category of categories) noteRefs(category["photos"], true); // canonical photos are cleared too
  for (const room of rooms) noteRefs(room["photos"], true);
  for (const item of galleryItems) {
    const ref = str(item, "storage_object_id").toLowerCase();
    if (ref) deletedStorageRefs.add(ref);
    noteRefs(item["url"], true);
  }
  for (const profile of rows("profiles")) {
    noteRefs(profile["avatar_url"], deleteUserIds.has(str(profile, "id")));
  }
  for (const user of users) noteRefs(user["image"], deleteUserIds.has(str(user, "id")));
  for (const row of rows("site_content")) {
    noteRefs(row["body"], deleteContentIds.has(str(row, "id")));
    noteRefs(row["title"], deleteContentIds.has(str(row, "id")));
  }
  for (const row of rows("faqs")) {
    noteRefs(row["answer"], deleteFaqIds.has(str(row, "id")));
    noteRefs(row["question"], deleteFaqIds.has(str(row, "id")));
  }
  const storageObjects = rows("storage_objects");
  const deleteStorageIds = new Set<string>();
  const storageObjectsToQuarantine: ContentResetPlan["storageObjectsToQuarantine"] = [];
  for (const object of storageObjects) {
    const id = str(object, "id").toLowerCase();
    if (preservedStorageRefs.has(id)) {
      review.push({
        table: "storage_objects",
        id,
        label: str(object, "object_key"),
        reasons: ["referenced_by_preserved_row"],
      });
    } else {
      deleteStorageIds.add(str(object, "id"));
      storageObjectsToQuarantine.push({
        id: str(object, "id"),
        bucket: str(object, "bucket"),
        objectKey: str(object, "object_key"),
      });
    }
  }

  // --- Child rows ---------------------------------------------------------------
  const byUser = (table: TableName): Set<string> =>
    new Set(
      rows(table)
        .filter((r) => deleteUserIds.has(str(r, "user_id")))
        .map((r) => str(r, "id") || str(r, "user_id")),
    );
  const deleteInvitationIds = new Set<string>();
  for (const invitation of rows("invitations")) {
    const id = str(invitation, "id");
    if (
      hasFakeSignal(invitation["email"]) ||
      deleteUserIds.has(str(invitation, "invited_by")) ||
      deleteUserIds.has(str(invitation, "intended_user_id")) ||
      deleteUserIds.has(str(invitation, "accepted_by")) ||
      ["expired", "revoked", "superseded"].includes(str(invitation, "status"))
    ) {
      deleteInvitationIds.add(id);
    } else {
      review.push({
        table: "invitations",
        id,
        label: str(invitation, "email"),
        reasons: ["pending_invitation_preserved"],
      });
    }
  }
  const deleteEmails = new Set(
    users.filter((u) => deleteUserIds.has(str(u, "id"))).map((u) => normalizeEmail(u["email"])),
  );
  const deleteVerificationIds = new Set(
    rows("verification")
      .filter(
        (r) => deleteEmails.has(normalizeEmail(r["identifier"])) || hasFakeSignal(r["identifier"]),
      )
      .map((r) => str(r, "id")),
  );
  const allDeleteSubjectIds = new Set<string>([
    ...deleteUserIds,
    ...deleteReservationIds,
    ...deletePaymentIds,
    ...deleteRoomIds,
    ...deleteCategoryIds,
    ...deleteGalleryItemIds,
    ...deleteStorageIds,
    ...deleteConversationIds,
    ...deleteContactIds,
  ]);
  const deleteDomainEventIds = new Set(
    rows("domain_events")
      .filter(
        (r) =>
          deleteUserIds.has(str(r, "recipient_user_id")) ||
          allDeleteSubjectIds.has(str(r, "subject_id")),
      )
      .map((r) => str(r, "id")),
  );

  const deleteIds: Record<string, string[]> = {
    user: sortedUnique(deleteUserIds),
    session: sortedUnique(byUser("session")),
    account: sortedUnique(byUser("account")),
    verification: sortedUnique(deleteVerificationIds),
    user_roles: sortedUnique(
      rows("user_roles")
        .filter((r) => deleteUserIds.has(str(r, "user_id")))
        .map((r) => `${str(r, "user_id")}:${str(r, "role")}`),
    ),
    profiles: sortedUnique(
      rows("profiles")
        .filter((r) => deleteUserIds.has(str(r, "id")))
        .map((r) => str(r, "id")),
    ),
    bootstrap_state: [],
    invitations: sortedUnique(deleteInvitationIds),
    reauth_grants: sortedUnique(byUser("reauth_grants")),
    audit_events: [],
    rate_limits: [],
    room_categories: sortedUnique(deleteCategoryIds),
    physical_rooms: sortedUnique(deleteRoomIds),
    rate_plans: sortedUnique(deleteRatePlanIds),
    inventory_blocks: sortedUnique(idsOf(rows("inventory_blocks"))),
    booking_settings: [],
    reservations: sortedUnique(deleteReservationIds),
    payments: sortedUnique(deletePaymentIds),
    site_content: sortedUnique(deleteContentIds),
    faqs: sortedUnique(deleteFaqIds),
    gallery_items: sortedUnique(deleteGalleryItemIds),
    site_settings: [],
    contact_messages: sortedUnique(deleteContactIds),
    notification_settings: [],
    email_outbox: sortedUnique(deleteOutboxIds),
    used_captcha_tokens: [],
    storage_objects: sortedUnique(deleteStorageIds),
    inventory_holds: sortedUnique(deleteHoldIds),
    domain_events: sortedUnique(deleteDomainEventIds),
    tab_receipts: sortedUnique(deleteReceiptIds),
    tab_receipt_allocations: sortedUnique(
      allocations
        .filter(
          (a) =>
            deleteReceiptIds.has(str(a, "receipt_id")) ||
            deletePaymentIds.has(str(a, "payment_id")),
        )
        .map((a) => `${str(a, "receipt_id")}:${str(a, "payment_id")}`),
    ),
    reservation_room_assignments: sortedUnique(
      rows("reservation_room_assignments")
        .filter((a) => deleteReservationIds.has(str(a, "reservation_id")))
        .map((a) => `${str(a, "reservation_id")}:${str(a, "room_id")}`),
    ),
    inventory_hold_room_assignments: sortedUnique(
      rows("inventory_hold_room_assignments")
        .filter((a) => deleteHoldIds.has(str(a, "hold_id")))
        .map((a) => `${str(a, "hold_id")}:${str(a, "room_id")}`),
    ),
    reservation_payment_links: sortedUnique(
      rows("reservation_payment_links")
        .filter((r) => deleteReservationIds.has(str(r, "reservation_id")))
        .map((r) => str(r, "id")),
    ),
    google_reauth_challenges: sortedUnique(byUser("google_reauth_challenges")),
    support_conversations: sortedUnique(deleteConversationIds),
    support_messages: sortedUnique(
      supportMessages
        .filter((m) => deleteConversationIds.has(str(m, "conversation_id")))
        .map((m) => str(m, "id")),
    ),
    support_conversation_reads: sortedUnique(
      rows("support_conversation_reads")
        .filter(
          (r) =>
            deleteConversationIds.has(str(r, "conversation_id")) ||
            deleteUserIds.has(str(r, "user_id")),
        )
        .map((r) => `${str(r, "conversation_id")}:${str(r, "user_id")}`),
    ),
    gallery_categories: sortedUnique(deleteGalleryCategoryIds),
    team_credentials: sortedUnique(
      rows("team_credentials")
        .filter((r) => deleteUserIds.has(str(r, "user_id")))
        .map((r) => str(r, "user_id")),
    ),
    reservation_change_requests: sortedUnique(
      rows("reservation_change_requests")
        .filter((r) => deleteReservationIds.has(str(r, "reservation_id")))
        .map((r) => str(r, "id")),
    ),
    email_change_requests: sortedUnique(byUser("email_change_requests")),
    sudo_sessions: sortedUnique(byUser("sudo_sessions")),
    passkey: sortedUnique(byUser("passkey")),
    passkey_stepup_challenges: sortedUnique(byUser("passkey_stepup_challenges")),
    schema_migrations: [],
  };

  // Preserved reservations with room assignments would lose the assignment
  // (RESTRICT) when rooms are deleted; refuse rather than guess.
  for (const assignment of rows("reservation_room_assignments")) {
    if (!deleteReservationIds.has(str(assignment, "reservation_id"))) {
      errors.push(
        `Preserved reservation ${str(assignment, "reservation_id")} has a room assignment to room ${str(assignment, "room_id")} scheduled for deletion`,
      );
    }
  }

  const deleteCounts: Record<string, number> = {};
  const expectedCountsAfter: Record<string, number> = {};
  for (const table of ALL_TABLES) {
    deleteCounts[table] = deleteIds[table]?.length ?? 0;
    // +1 audit event appended by apply, and +1 domain event its insert
    // trigger emits. Trigger events generated by the deletions themselves
    // are removed inside the same transaction.
    expectedCountsAfter[table] =
      (manifest.counts[table] ?? 0) -
      (deleteCounts[table] ?? 0) +
      (table === "audit_events" || table === "domain_events" ? 1 : 0);
    if ((expectedCountsAfter[table] ?? 0) < 0) {
      errors.push(`Plan deletes more ${table} rows than the manifest counted`);
    }
  }
  if (expectedCountsAfter["room_categories"] !== 3) {
    errors.push(
      `Plan must leave exactly 3 room categories, would leave ${expectedCountsAfter["room_categories"]}`,
    );
  }

  return {
    environment: manifest.environment,
    manifestSha256: manifestSha256(manifest),
    errors: sortedUnique(errors),
    warnings: sortedUnique(warnings),
    review,
    deleteCounts,
    expectedCountsAfter,
    deleteIds,
    preservedAdminEmails: sortedUnique(preservedAdminEmails),
    preservedCategoryIds,
    storageObjectsToQuarantine,
    deletionOrder: DELETION_ORDER,
  };
}

// ---------------------------------------------------------------------------
// Database inventory
// ---------------------------------------------------------------------------

/**
 * Reference-only columns captured per table. Deliberately excludes tokens,
 * passwords, message bodies, and provider payloads.
 */
const INVENTORY_COLUMNS: Partial<Record<TableName, string>> = {
  user: `id, name, email, email_verified, image, disabled_at, deleted_at`,
  session: `id, user_id`,
  account: `id, user_id, provider_id`,
  verification: `id, identifier`,
  user_roles: `user_id, role, granted_by`,
  profiles: `id, email, full_name, avatar_url`,
  bootstrap_state: `id, status, claimed_by`,
  invitations: `id, email, role, status, invited_by, intended_user_id, accepted_by`,
  reauth_grants: `id, user_id`,
  room_categories: `id, name, description, max_occupancy, beds, amenities, photos, active, archived, is_test, deleted_at, deposit_percent::text AS deposit_percent, sort_order`,
  physical_rooms: `id, category_id, label, status, active, photos`,
  rate_plans: `id, category_id, name, active, archived, is_test`,
  inventory_blocks: `id, room_id, category_id, scope`,
  booking_settings: `id`,
  reservations: `id, reference, category_id, room_id, rate_plan_id, guest_name, guest_email, guest_user_id, assigned_to, status, source, source_channel, archived_at`,
  payments: `id, reservation_id, kind, status, amount_minor::text AS amount_minor, currency, method, external_reference, note, original_payment_id, recorded_by`,
  site_content: `id, key, title, body, status`,
  faqs: `id, question, answer, status`,
  gallery_items: `id, url, type, category, category_id, storage_object_id::text AS storage_object_id, visible, is_placeholder`,
  site_settings: `id`,
  contact_messages: `id, name, email, subject, status`,
  notification_settings: `id`,
  email_outbox: `id, reservation_id, kind, to_email, status`,
  storage_objects: `id::text AS id, bucket, object_key, content_type, size_bytes::text AS size_bytes, sha256, uploaded_by`,
  inventory_holds: `id::text AS id, category_id, rate_plan_id, guest_email, guest_user_id, status, reservation_id, expires_at`,
  domain_events: `id::text AS id, audience, resource, action, subject_id, recipient_user_id`,
  tab_receipts: `id::text AS id, gross_amount_minor::text AS gross_amount_minor, currency, external_reference, note, recorded_by, voided_at`,
  tab_receipt_allocations: `receipt_id::text AS receipt_id, payment_id, amount_minor::text AS amount_minor`,
  reservation_room_assignments: `reservation_id, room_id`,
  inventory_hold_room_assignments: `hold_id::text AS hold_id, room_id`,
  reservation_payment_links: `id::text AS id, reservation_id`,
  google_reauth_challenges: `id::text AS id, user_id`,
  support_conversations: `id::text AS id, customer_user_id, guest_name, guest_email, status, deleted_at`,
  support_messages: `id::text AS id, conversation_id::text AS conversation_id, sender_user_id, sender_role`,
  support_conversation_reads: `conversation_id::text AS conversation_id, user_id`,
  gallery_categories: `id, slug, active`,
  team_credentials: `user_id, credential_kind, username, created_by`,
  reservation_change_requests: `id::text AS id, reservation_id, status, contact_message_id::text AS contact_message_id`,
  email_change_requests: `id::text AS id, user_id, new_email, status`,
  sudo_sessions: `id::text AS id, user_id, session_id`,
  passkey: `id, user_id`,
  passkey_stepup_challenges: `id::text AS id, user_id, session_id`,
  schema_migrations: `name`,
};

const quoteIdent = (table: string): string => `"${table.replace(/"/g, '""')}"`;

type Queryable = Pick<PoolClient, "query">;

async function tableCounts(db: Queryable): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const table of ALL_TABLES) {
    const result = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM ${quoteIdent(table)}`,
    );
    counts[table] = Number(result.rows[0]?.n ?? 0);
  }
  return counts;
}

async function inventoryRows(db: Queryable): Promise<Record<string, Row[]>> {
  const rows: Record<string, Row[]> = {};
  for (const table of ALL_TABLES) {
    const columns = INVENTORY_COLUMNS[table];
    if (!columns) {
      rows[table] = [];
      continue;
    }
    const result = await db.query<Row>(`SELECT ${columns} FROM ${quoteIdent(table)}`);
    rows[table] = result.rows.map((row) => normalizeRow(row)).sort(byCanonical);
  }
  return rows;
}

function normalizeRow(row: Row): Row {
  const out: Row = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
}

const byCanonical = (a: Row, b: Row): number => {
  const ka = canonicalJson(a);
  const kb = canonicalJson(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
};

export interface InventoryOptions {
  environment: EnvironmentName;
  backup: BackupBinding | null;
  approvals?: Approvals;
  now?: Date;
}

export async function inventory(
  pool: Pool,
  options: InventoryOptions,
): Promise<ContentResetManifest> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN TRANSACTION READ ONLY");
    const meta = await client.query<{ db: string; usr: string }>(
      `SELECT current_database() AS db, current_user AS usr`,
    );
    const counts = await tableCounts(client);
    const rows = await inventoryRows(client);
    await client.query("COMMIT");
    return {
      schemaVersion: 1,
      tool: "content-reset",
      environment: options.environment,
      generatedAt: (options.now ?? new Date()).toISOString(),
      database: { name: meta.rows[0]?.db ?? "", user: meta.rows[0]?.usr ?? "" },
      backup: options.backup,
      counts,
      approvals: options.approvals ?? emptyApprovals(),
      rows,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Apply (dry-run unless confirm hash + backup + maintenance gates pass)
// ---------------------------------------------------------------------------

export interface ApplyOptions {
  /** SHA-256 of the approved manifest; absent means dry-run. */
  confirm?: string;
  /** Re-read backup manifest text; its hash must match the bound backup. */
  backupManifestText?: string;
  maintenanceConfirmed?: boolean;
  now?: Date;
  maxManifestAgeHours?: number;
}

export interface ApplyResult {
  dryRun: boolean;
  plan: ContentResetPlan;
  deletedCounts: Record<string, number>;
  /** Domain events emitted by delete/update triggers, removed in-transaction. */
  triggerDomainEventsRemoved: number;
  countsAfter: Record<string, number> | null;
}

function assertApplyGates(manifest: ContentResetManifest, options: ApplyOptions): void {
  if (!options.confirm) return; // dry-run
  const expected = manifestSha256(manifest);
  if (options.confirm.trim().toLowerCase() !== expected) {
    throw new ContentResetError(
      `Confirmation hash does not match the manifest SHA-256 (${expected}); re-run plan and approve the exact manifest`,
    );
  }
  if (!manifest.backup) {
    throw new ContentResetError("Refusing to apply: no backup is bound into the manifest");
  }
  if (!options.backupManifestText) {
    throw new ContentResetError(
      "Refusing to apply: --backup-manifest is required so the bound backup can be re-verified",
    );
  }
  if (sha256Hex(options.backupManifestText) !== manifest.backup.manifestSha256) {
    throw new ContentResetError(
      "Refusing to apply: backup manifest file does not match the backup bound at inventory time",
    );
  }
  parseBackupManifest(options.backupManifestText, manifest.backup.id);
  if (manifest.environment === "production" && !options.maintenanceConfirmed) {
    throw new ContentResetError(
      "Refusing production apply without --maintenance-confirmed (writes frozen, maintenance window open)",
    );
  }
}

const DELETE_WHERE: Partial<Record<TableName, string>> = {
  user_roles: `user_id = ANY($1::text[])`,
  profiles: `id = ANY($1::text[])`,
  team_credentials: `user_id = ANY($1::text[])`,
  tab_receipt_allocations: `receipt_id::text = ANY($1::text[]) OR payment_id = ANY($2::text[])`,
  reservation_room_assignments: `reservation_id = ANY($1::text[])`,
  inventory_hold_room_assignments: `hold_id::text = ANY($1::text[])`,
  support_conversation_reads: `conversation_id::text = ANY($1::text[]) OR user_id = ANY($2::text[])`,
  domain_events: `id::text = ANY($1::text[])`,
};

function deleteParams(table: TableName, plan: ContentResetPlan): string[][] {
  switch (table) {
    case "user_roles":
    case "profiles":
    case "team_credentials":
      return [plan.deleteIds["user"] ?? []];
    case "tab_receipt_allocations":
      return [plan.deleteIds["tab_receipts"] ?? [], plan.deleteIds["payments"] ?? []];
    case "reservation_room_assignments":
      return [plan.deleteIds["reservations"] ?? []];
    case "inventory_hold_room_assignments":
      return [plan.deleteIds["inventory_holds"] ?? []];
    case "support_conversation_reads":
      return [plan.deleteIds["support_conversations"] ?? [], plan.deleteIds["user"] ?? []];
    default:
      return [plan.deleteIds[table] ?? []];
  }
}

export async function applyManifest(
  pool: Pool,
  manifest: ContentResetManifest,
  options: ApplyOptions = {},
): Promise<ApplyResult> {
  const dryRun = !options.confirm;
  assertApplyGates(manifest, options);
  const plan = buildPlan(manifest, {
    now: options.now ?? new Date(),
    ...(options.maxManifestAgeHours !== undefined
      ? { maxManifestAgeHours: options.maxManifestAgeHours }
      : {}),
    requireBackup: true,
  });
  if (plan.errors.length > 0) {
    throw new ContentResetError(`Plan refused:\n- ${plan.errors.join("\n- ")}`);
  }

  const client = await pool.connect();
  try {
    await client.query(dryRun ? "BEGIN TRANSACTION READ ONLY" : "BEGIN");
    await client.query(`SET LOCAL lock_timeout = '10s'`);
    await client.query(`SET LOCAL statement_timeout = '120s'`);
    if (!dryRun) {
      // Serialize against application writes for the whole transaction.
      const lockList = ALL_TABLES.map(quoteIdent).join(", ");
      await client.query(`LOCK TABLE ${lockList} IN SHARE ROW EXCLUSIVE MODE`);
    }
    const meta = await client.query<{ db: string; usr: string }>(
      `SELECT current_database() AS db, current_user AS usr`,
    );
    if (meta.rows[0]?.db !== manifest.database.name) {
      throw new ContentResetError(
        `Database drift: manifest was taken on ${manifest.database.name}, connected to ${meta.rows[0]?.db ?? "unknown"}`,
      );
    }
    if (!dryRun && meta.rows[0]?.usr === "siwa_backup") {
      throw new ContentResetError("Refusing to apply as the SELECT-only siwa_backup role");
    }
    if (!dryRun && meta.rows[0]?.usr === "siwa_runtime") {
      throw new ContentResetError(
        "Refusing to apply as siwa_runtime (append-only tables are not deletable by that role); use the migrator/operator role",
      );
    }

    // Drift check: exact counts and exact reference rows.
    const freshCounts = await tableCounts(client);
    const freshRows = await inventoryRows(client);
    const drift: string[] = [];
    for (const table of ALL_TABLES) {
      if (freshCounts[table] !== manifest.counts[table]) {
        drift.push(`${table} count ${manifest.counts[table]} -> ${freshCounts[table]}`);
      } else if (
        canonicalJson(freshRows[table] ?? []) !== canonicalJson(manifest.rows[table] ?? [])
      ) {
        drift.push(`${table} rows changed since inventory`);
      }
    }
    if (drift.length > 0) {
      throw new ContentResetError(
        `Refusing to apply, data drifted since inventory:\n- ${drift.join("\n- ")}\nRe-run backup + inventory + plan`,
      );
    }

    if (dryRun) {
      await client.query("ROLLBACK");
      return {
        dryRun: true,
        plan,
        deletedCounts: {},
        triggerDomainEventsRemoved: 0,
        countsAfter: null,
      };
    }

    const domainEventWatermark = await client.query<{ max_id: string }>(
      `SELECT coalesce(max(id), 0)::text AS max_id FROM domain_events`,
    );
    const deletedCounts: Record<string, number> = {};
    for (const table of DELETION_ORDER) {
      const expected = plan.deleteCounts[table] ?? 0;
      if (expected === 0) {
        deletedCounts[table] = 0;
        continue;
      }
      const where = DELETE_WHERE[table] ?? `id::text = ANY($1::text[])`;
      const params = deleteParams(table, plan);
      if (table === "payments") {
        // Refunds reference originals (RESTRICT); delete leaves first.
        let remaining = expected;
        for (let pass = 0; pass < 10 && remaining > 0; pass += 1) {
          const result = await client.query(
            `DELETE FROM payments WHERE id = ANY($1::text[])
               AND NOT EXISTS (SELECT 1 FROM payments child WHERE child.original_payment_id = payments.id)`,
            params,
          );
          remaining -= result.rowCount ?? 0;
          if ((result.rowCount ?? 0) === 0) break;
        }
        if (remaining !== 0) {
          throw new ContentResetError(`Payment deletion incomplete: ${remaining} rows remain`);
        }
        deletedCounts[table] = expected;
        continue;
      }
      const result = await client.query(`DELETE FROM ${quoteIdent(table)} WHERE ${where}`, params);
      if ((result.rowCount ?? 0) !== expected) {
        throw new ContentResetError(
          `Delete count mismatch on ${table}: planned ${expected}, deleted ${result.rowCount ?? 0}; rolling back`,
        );
      }
      deletedCounts[table] = result.rowCount ?? 0;
    }

    // Normalize the three preserved categories. Active flag and deposit
    // percent are operational policy and stay untouched.
    for (const canonical of CANONICAL_CATEGORIES) {
      const id = plan.preservedCategoryIds[canonical.kind];
      const result = await client.query(
        `UPDATE room_categories
            SET name = jsonb_set(coalesce(name, '{}'::jsonb), '{en}', to_jsonb($2::text)),
                description = '{}'::jsonb, beds = '', amenities = '{}', photos = '{}',
                max_occupancy = $3, archived = false, is_test = false,
                deleted_at = NULL, deleted_by = NULL,
                discount_percent = 0, discount_start_date = NULL, discount_end_date = NULL,
                sort_order = $4, updated_at = now()
          WHERE id = $1`,
        [id, canonical.name, canonical.maxOccupancy, canonical.sortOrder],
      );
      if ((result.rowCount ?? 0) !== 1) {
        throw new ContentResetError(`Canonical category ${canonical.name} (${id}) vanished`);
      }
    }

    // Delete/update triggers emit domain events for the rows just removed;
    // they describe fake data and must not survive the cleanup. Events that
    // existed before this transaction and were preserved stay. The audit
    // insert below emits one fresh domain event on purpose.
    const triggerCleanup = await client.query(`DELETE FROM domain_events WHERE id > $1::bigint`, [
      domainEventWatermark.rows[0]?.max_id ?? "0",
    ]);
    const triggerDomainEventsRemoved = triggerCleanup.rowCount ?? 0;

    const actor = await client.query<{ id: string }>(
      `SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]) ORDER BY email LIMIT 1`,
      [[...KNOWN_ADMIN_EMAILS]],
    );
    await client.query(
      `INSERT INTO audit_events (actor_id, action, subject_id, detail)
       VALUES ($1, 'ops.content_reset', $2, $3)`,
      [
        actor.rows[0]?.id ?? null,
        manifest.environment,
        JSON.stringify({
          manifestSha256: plan.manifestSha256,
          backupId: manifest.backup?.id ?? null,
          deletedCounts,
          preservedAdminEmails: plan.preservedAdminEmails,
          preservedCategoryIds: plan.preservedCategoryIds,
        }),
      ],
    );

    const countsAfter = await tableCounts(client);
    for (const table of ALL_TABLES) {
      if (countsAfter[table] !== plan.expectedCountsAfter[table]) {
        throw new ContentResetError(
          `Post-delete count mismatch on ${table}: expected ${plan.expectedCountsAfter[table]}, found ${countsAfter[table]}; rolling back`,
        );
      }
    }
    await client.query("COMMIT");
    return { dryRun: false, plan, deletedCounts, triggerDomainEventsRemoved, countsAfter };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Verify
// ---------------------------------------------------------------------------

export interface VerifyResult {
  ok: boolean;
  environment: EnvironmentName;
  counts: Record<string, number>;
  problems: string[];
  warnings: string[];
}

export async function verify(
  pool: Pool,
  environment: EnvironmentName,
  manifest?: ContentResetManifest,
): Promise<VerifyResult> {
  const problems: string[] = [];
  const warnings: string[] = [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN TRANSACTION READ ONLY");
    const counts = await tableCounts(client);
    const rows = await inventoryRows(client);
    await client.query("COMMIT");

    if (manifest) {
      if (manifest.environment !== environment) {
        problems.push(
          `Manifest environment ${manifest.environment} does not match --env ${environment}`,
        );
      }
      const plan = buildPlan(manifest, { requireBackup: false, maxManifestAgeHours: 24 * 365 });
      for (const table of ALL_TABLES) {
        if (counts[table] !== plan.expectedCountsAfter[table]) {
          problems.push(
            `${table} count is ${counts[table]}, manifest plan expected ${plan.expectedCountsAfter[table]} (verify must run immediately after apply, before new rooms/content are created)`,
          );
        }
      }
      const remainingUserIds = new Set(idsOf(rows["user"] ?? []));
      for (const id of plan.deleteIds["user"] ?? []) {
        if (remainingUserIds.has(id)) problems.push(`Deleted user ${id} is still present`);
      }
    }

    const categories = rows["room_categories"] ?? [];
    if (categories.length !== 3) {
      problems.push(`Expected exactly 3 room categories, found ${categories.length}`);
    }
    for (const canonical of CANONICAL_CATEGORIES) {
      const matches = categories.filter(
        (c) =>
          englishName(c).toLowerCase() === canonical.kind &&
          Number(c["max_occupancy"]) === canonical.maxOccupancy &&
          !bool(c, "archived") &&
          !bool(c, "is_test") &&
          !c["deleted_at"],
      );
      if (matches.length !== 1) {
        problems.push(
          `Expected exactly one clean ${canonical.name} category, found ${matches.length}`,
        );
      }
    }

    const users = rows["user"] ?? [];
    const roles = rows["user_roles"] ?? [];
    const adminIds = new Set(
      roles.filter((r) => str(r, "role") === "admin").map((r) => str(r, "user_id")),
    );
    for (const email of KNOWN_ADMIN_EMAILS) {
      const user = users.find((u) => normalizeEmail(u["email"]) === email);
      if (!user) {
        const message = `Known admin ${email} is missing`;
        if (environment === "production") problems.push(message);
        else warnings.push(message);
      } else if (!adminIds.has(str(user, "id"))) {
        problems.push(`Known admin ${email} no longer holds the admin role`);
      }
    }
    for (const user of users) {
      const email = normalizeEmail(user["email"]);
      if (
        !(KNOWN_ADMIN_EMAILS as readonly string[]).includes(email) &&
        hasFakeSignal(email, user["name"])
      ) {
        warnings.push(`Fake-looking user remains: ${email}`);
      } else if (isGmail(email) && !(KNOWN_ADMIN_EMAILS as readonly string[]).includes(email)) {
        warnings.push(`Non-allowlisted Gmail user preserved for review: ${email}`);
      }
    }
    return { ok: problems.length === 0, environment, counts, problems, warnings };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
