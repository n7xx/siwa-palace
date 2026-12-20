import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  audit,
  deny,
  requireAdmin,
  requireDashboardRead,
  requireStaff,
  type Identity,
} from "../identity.js";
import { parseStorageRef } from "../storage.js";
import type { RouteContext } from "./context.js";
import { parsePagination } from "../pagination.js";
import { denyValidation, fieldDetail, parseBooleanFilter } from "../validation.js";
import {
  PAYABLE_RESERVATION_STATUSES,
  isConsistentConversion,
  ledgerTotals,
  paymentTransitionAllowed,
  refundRateMatchesOriginal,
  reservationTotalMinor,
} from "../payments.js";
import { todayUtc } from "../booking.js";
import { AUDIT_RETENTION_DAYS, auditCsv, auditWhere, parseAuditFilters } from "../audit-logs.js";
import { GALLERY_CATEGORY_SLUG_PATTERN, slugifyGalleryCategory } from "../gallery-categories.js";
import { deriveAccountStatus, isAccountStatus } from "../account-status.js";

/**
 * Admin CRUD for the domain tables (rooms, plans, blocks, content, gallery,
 * settings, payments) plus dashboard reads. Authorization follows the house
 * rule: staff manage reservation operations, inventory blocks, and messages,
 * but customer-supplied reservation data is read-only for staff; catalog
 * rows (room categories, physical rooms, rate plans) and payments are
 * staff-readable so the staff dashboard can render inventory and balances,
 * but every write to them stays admin-only, as does everything else. Every
 * write is allowlist-column, zod-strict, audited, and emits an SSE
 * invalidation through the domain_events triggers.
 */

const localized = z
  .record(z.string().min(2).max(16), z.string().max(4000))
  .refine((value) => Object.keys(value).length <= 50, "too many locales");
/** Localized owner text with a per-language length cap (name 60, description 300, policy 1000). */
const localizedMax = (max: number) =>
  z
    .record(z.string().min(2).max(16), z.string().max(max))
    .refine((value) => Object.keys(value).length <= 50, "too many locales");
/** Hard ceiling for one night: 100,000 USD in minor units. A typo can no longer publish a 999,999 USD plan. */
export const MAX_NIGHTLY_RATE_MINOR = 100_000 * 100;
const shortText = (max: number) => z.string().trim().max(max);
const idText = z.string().trim().min(1).max(128);
const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const mediaRef = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (value) => parseStorageRef(value) !== null || /^https:\/\//.test(value),
    "must be a storage:// reference or an https URL",
  );

export const CANONICAL_ROOM_CATEGORIES = {
  single: 1,
  double: 2,
  triple: 3,
} as const;
export type CanonicalRoomCategory = keyof typeof CANONICAL_ROOM_CATEGORIES;
export function canonicalRoomCategory(name: unknown): CanonicalRoomCategory | null {
  if (!name || typeof name !== "object" || Array.isArray(name)) return null;
  const en = (name as Record<string, unknown>).en;
  if (typeof en !== "string") return null;
  const kind = en.trim().toLowerCase();
  return kind === "single" || kind === "double" || kind === "triple" ? kind : null;
}

const realDate = dateText.refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "must be a real calendar date");

export const roomCategorySchema = z
  .object({
    name: localizedMax(60)
      .default({})
      .refine(
        (value) => Object.values(value).some((name) => name.trim().length > 0),
        "category name is required",
      ),
    description: localizedMax(300).default({}),
    maxOccupancy: z.number().int().min(1).max(20).default(2),
    minOccupancy: z.number().int().min(1).max(20).optional(),
    beds: shortText(200).default(""),
    amenities: z.array(shortText(120)).max(100).default([]),
    photos: z.array(mediaRef).max(100).default([]),
    depositPercent: z.number().min(0).max(100).default(0),
    // Discount window: percent applies to nights from start through end,
    // inclusive. Zero percent is "no discount" and carries no dates.
    discountPercent: z.number().min(0).max(100).default(0),
    discountStartDate: realDate.nullable().default(null),
    discountEndDate: realDate.nullable().default(null),
    active: z.boolean().default(true),
    archived: z.boolean().default(false),
    // Test data (0032): visible in the dashboard, excluded from every
    // public projection and refused by public quote/hold/booking.
    isTest: z.boolean().default(false),
    sortOrder: z.number().int().min(-10000).max(10000).default(0),
  })
  .strict()
  .refine(
    (value) =>
      value.discountPercent === 0
        ? value.discountStartDate === null && value.discountEndDate === null
        : value.discountStartDate !== null &&
          value.discountEndDate !== null &&
          value.discountEndDate >= value.discountStartDate,
    {
      message:
        "discount needs a percent above 0 with a start date on or before its end date, or 0 with no dates",
      path: ["discountPercent"],
    },
  )
  .refine(
    (value) => {
      const kind = canonicalRoomCategory(value.name);
      return (
        kind !== null &&
        value.maxOccupancy === CANONICAL_ROOM_CATEGORIES[kind] &&
        (value.minOccupancy ?? (kind === "triple" ? 2 : 1)) === (kind === "triple" ? 2 : 1)
      );
    },
    {
      message: "room category must be Single (1), Double (1-2) or Triple (2-3)",
      path: ["name.en"],
    },
  )
  .refine((value) => !value.archived || !value.active, {
    message: "An archived room category cannot be active.",
    path: ["archived"],
  })
  .transform((value) => ({
    ...value,
    minOccupancy: value.minOccupancy ?? (canonicalRoomCategory(value.name) === "triple" ? 2 : 1),
  }));

export const physicalRoomSchema = z
  .object({
    categoryId: idText,
    label: z.string().trim().min(1).max(120),
    description: localizedMax(1000).default({}),
    amenities: z.array(shortText(120)).max(100).default([]),
    photos: z.array(mediaRef).max(100).default([]),
    photoAlts: z.array(shortText(300)).max(100).default([]),
    beds: shortText(200).default(""),
    sizeSqm: z.number().positive().max(1000).nullable().default(null),
    floorLabel: shortText(80).default(""),
    viewLabel: shortText(120).default(""),
    status: z.enum(["in_service", "maintenance", "out_of_service"]).default("in_service"),
    notes: shortText(500).default(""),
    active: z.boolean().default(true),
  })
  .strict();

const occupancyRatesSchema = z
  .object({
    "1": z.number().int().min(0).max(MAX_NIGHTLY_RATE_MINOR).optional(),
    "2": z.number().int().min(0).max(MAX_NIGHTLY_RATE_MINOR).optional(),
    "3": z.number().int().min(0).max(MAX_NIGHTLY_RATE_MINOR).optional(),
  })
  .strict()
  .default({});

const seasonalRate = z
  .object({
    start: dateText,
    end: dateText,
    nightlyRateMinor: z.number().int().positive().max(MAX_NIGHTLY_RATE_MINOR),
    perPersonRateMinor: z.number().int().min(0).max(MAX_NIGHTLY_RATE_MINOR).optional(),
    occupancyRates: occupancyRatesSchema.optional(),
  })
  .strict()
  .refine((value) => value.end > value.start, "season end must be after start");

export const ratePlanSchema = z
  .object({
    categoryId: idText,
    name: localizedMax(60).default({}),
    nightlyRateMinor: z.number().int().min(0).max(MAX_NIGHTLY_RATE_MINOR).default(0),
    pricingMode: z.enum(["room", "per_person"]).default("room"),
    perPersonRateMinor: z.number().int().min(0).max(MAX_NIGHTLY_RATE_MINOR).default(0),
    occupancyRates: occupancyRatesSchema,
    cancellation: z.enum(["flexible", "non_refundable"]).default("flexible"),
    payment: z.enum(["pay_at_property", "deposit", "full_prepay"]).default("pay_at_property"),
    depositPercent: z.number().min(0).max(100).default(0),
    minNights: z.number().int().min(1).max(60).default(1),
    maxNights: z.number().int().min(1).max(60).default(60),
    seasonalRates: z.array(seasonalRate).max(50).default([]),
    active: z.boolean().default(true),
    // Soft archive: hidden from booking and the working list, restorable,
    // never a hard delete (reservations reference the plan).
    archived: z.boolean().default(false),
    // Test data (0032): see roomCategorySchema.isTest.
    isTest: z.boolean().default(false),
  })
  .strict()
  .refine((value) => value.maxNights >= value.minNights, {
    message: "Maximum stay must be at least the minimum stay.",
    path: ["maxNights"],
  })
  .refine(
    (value) =>
      !value.active ||
      value.nightlyRateMinor > 0 ||
      value.perPersonRateMinor > 0 ||
      Object.values(value.occupancyRates).some((rate) => (rate ?? 0) > 0),
    {
      message: "An active rate plan needs a room, per-person or occupancy nightly rate.",
      path: ["nightlyRateMinor"],
    },
  )
  .refine(
    (value) =>
      value.pricingMode !== "per_person" ||
      !value.active ||
      value.perPersonRateMinor > 0 ||
      Object.values(value.occupancyRates).some((rate) => (rate ?? 0) > 0),
    {
      message: "Per-person pricing needs a price per person or an occupancy price.",
      path: ["perPersonRateMinor"],
    },
  )
  .refine((value) => !value.archived || !value.active, {
    message: "An archived rate plan cannot be active.",
    path: ["archived"],
  });
// Deposit percent has one source: the room category (Room deposit in
// Rates). A deposit plan may carry 0 here when its category sets the
// percent; the rate-plans conflict check verifies one of them is set.

const inventoryBlockSchema = z
  .object({
    // Manual closure scope: one physical room, a whole category, or all
    // rooms. Closed nights are [startDate, endDate); endDate reopens.
    scope: z.enum(["room", "category", "all"]).default("room"),
    roomId: idText.nullable().default(null),
    categoryId: idText.nullable().default(null),
    startDate: realDate,
    endDate: realDate,
    reason: shortText(300).default(""),
  })
  .strict()
  .refine((value) => value.endDate > value.startDate, {
    message: "endDate (reopening date) must be after startDate",
    path: ["endDate"],
  })
  .refine(
    (value) =>
      (value.scope === "room" && value.roomId !== null && value.categoryId === null) ||
      (value.scope === "category" && value.roomId === null && value.categoryId !== null) ||
      (value.scope === "all" && value.roomId === null && value.categoryId === null),
    { message: "closure scope needs exactly its room or category target", path: ["scope"] },
  );

const contentStatus = z.enum(["draft", "needs_verification", "approved", "published"]);
const siteContentSchema = z
  .object({
    key: z.string().trim().min(1).max(120),
    title: localized.default({}),
    body: localized.default({}),
    status: contentStatus.default("draft"),
    sortOrder: z.number().int().min(-10000).max(10000).default(0),
  })
  .strict();

const faqSchema = z
  .object({
    question: localized.default({}),
    answer: localized.default({}),
    status: contentStatus.default("draft"),
    sortOrder: z.number().int().min(-10000).max(10000).default(0),
  })
  .strict();

const galleryCategoryName = localized
  .default({})
  .refine(
    (value) => Object.values(value).some((name) => name.trim().length > 0),
    "category name is required",
  )
  .refine(
    (value) => Object.values(value).every((name) => name.trim().length <= 120),
    "category name is too long",
  );
const galleryCategoryDescription = localized
  .default({})
  .refine(
    (value) => Object.values(value).every((text) => text.trim().length <= 500),
    "category description is too long",
  );

const galleryCategorySchema = z
  .object({
    // Optional at creation: derived from the English (or first Latin) name
    // when omitted. Immutable afterwards; media slots resolve through it.
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .max(60)
      .regex(GALLERY_CATEGORY_SLUG_PATTERN, "invalid slug")
      .optional(),
    name: galleryCategoryName,
    description: galleryCategoryDescription,
    active: z.boolean().default(true),
    sortOrder: z.number().int().min(-10000).max(10000).default(0),
  })
  .strict();

const galleryItemSchema = z
  .object({
    url: mediaRef.optional(),
    storageObjectId: z.string().uuid().optional(),
    type: z.enum(["image", "video"]).default("image"),
    // Assignment is by category id; `category` is the legacy slug mirror
    // kept for rollback compatibility. Either may be sent (older clients
    // send only the slug); prepare() resolves both to one assignment.
    categoryId: idText.nullable().optional(),
    category: shortText(60).optional(),
    caption: localized.default({}),
    alt: shortText(300).default(""),
    visible: z.boolean().default(true),
    sortOrder: z.number().int().min(-10000).max(10000).default(0),
    isPlaceholder: z.boolean().default(false),
  })
  .strict()
  .refine((value) => Boolean(value.url) !== Boolean(value.storageObjectId), {
    message: "exactly one of url or storageObjectId is required",
  });

interface Resource {
  path: string;
  table: string;
  auditName: string;
  /** Staff may read and write (inventory blocks). */
  staff?: boolean;
  /** Staff may read list/detail; writes remain admin-only. */
  staffRead?: boolean;
  createSchema: z.ZodType<Record<string, unknown>>;
  columns: Record<string, string>;
  filters?: Record<string, string>;
  orderBy: string;
  /** Extra columns set server-side on insert (never from the client). */
  insertExtra?: (identity: Identity, data: Record<string, unknown>) => Record<string, unknown>;
  /** Transform validated data before insert/update (e.g. gallery storage ref). */
  prepare?: (
    ctx: RouteContext,
    data: Record<string, unknown>,
    existing: Record<string, unknown> | null,
  ) => Promise<Record<string, unknown>>;
  /** Pre-write conflict check; return an error code to reject with 409. */
  conflictCheck?: (
    ctx: RouteContext,
    data: Record<string, unknown>,
    existingId: string | null,
  ) => Promise<string | { code: string; path: string } | null>;
  /** Pre-delete guard inside the delete transaction; return an error code. */
  deleteGuard?: (client: import("pg").PoolClient, id: string) => Promise<string | null>;
  /** Rows matching this SQL fragment are hidden from list/detail/update. */
  visibleWhere?: string;
  /**
   * Custom delete inside the audit transaction (room categories soft-delete
   * when historical references must be preserved). Return false for 404.
   */
  customDelete?: (
    client: import("pg").PoolClient,
    id: string,
    identity: Identity,
  ) => Promise<{ deleted: boolean; auditDetail?: Record<string, unknown> }>;
}

const RESOURCES: Resource[] = [
  {
    path: "room-categories",
    table: "room_categories",
    auditName: "room_category",
    staffRead: true,
    createSchema: roomCategorySchema,
    columns: {
      name: "name",
      description: "description",
      maxOccupancy: "max_occupancy",
      minOccupancy: "min_occupancy",
      beds: "beds",
      amenities: "amenities",
      photos: "photos",
      depositPercent: "deposit_percent",
      discountPercent: "discount_percent",
      discountStartDate: "discount_start_date",
      discountEndDate: "discount_end_date",
      active: "active",
      archived: "archived",
      isTest: "is_test",
      sortOrder: "sort_order",
    },
    filters: { active: "active", archived: "archived", isTest: "is_test" },
    visibleWhere: "deleted_at IS NULL",
    customDelete: async (client, id, identity) => {
      // Lock the category first so a room/plan/closure cannot attach to it
      // between the reference counts and the delete. Physical rooms are an
      // absolute stop: an archived category is only deletable when empty.
      const found = await client.query(
        `SELECT name, archived, active,
                (SELECT count(*)::int FROM physical_rooms WHERE category_id = $1) AS rooms,
                (SELECT count(*)::int FROM reservations WHERE category_id = $1) AS reservations,
                (SELECT count(*)::int FROM inventory_holds WHERE category_id = $1) AS holds,
                (SELECT count(*)::int FROM rate_plans WHERE category_id = $1) AS rate_plans,
                (SELECT count(*)::int FROM inventory_blocks WHERE category_id = $1) AS closures
           FROM room_categories
          WHERE id = $1 AND deleted_at IS NULL
          FOR UPDATE`,
        [id],
      );
      const category = found.rows[0] as
        | {
            name: Record<string, string>;
            archived: boolean;
            active: boolean;
            rooms: number;
            reservations: number;
            holds: number;
            rate_plans: number;
            closures: number;
          }
        | undefined;
      if (!category) return { deleted: false };
      if (category.rooms > 0) {
        throw Object.assign(new Error("category_has_rooms"), { status: 409 });
      }
      const references = {
        reservations: category.reservations,
        holds: category.holds,
        ratePlans: category.rate_plans,
        closures: category.closures,
      };
      const referenceCount =
        references.reservations + references.holds + references.ratePlans + references.closures;
      if (!category.archived) {
        // Working categories keep the old hard-delete contract: history
        // must be cleared first, never silently tombstoned.
        if (references.reservations > 0 || references.holds > 0) {
          throw Object.assign(new Error("category_has_bookings"), { status: 409 });
        }
        if (references.ratePlans > 0) {
          throw Object.assign(new Error("category_has_rate_plans"), { status: 409 });
        }
        if (references.closures > 0) {
          throw Object.assign(new Error("category_has_closures"), { status: 409 });
        }
      }
      // An empty archived category with history (for example "magy", whose
      // rooms now live in Double) is soft-deleted: it leaves the archive
      // and every dashboard/public surface, while reservations, holds,
      // rate plans and closures keep their historical reference. With no
      // references at all the row is hard-deleted.
      const mode = category.archived && referenceCount > 0 ? "soft" : "hard";
      if (mode === "soft") {
        await client.query(
          `UPDATE room_categories
              SET deleted_at = now(), deleted_by = $2, archived = true,
                  active = false, updated_at = now()
            WHERE id = $1`,
          [id, identity.userId],
        );
      } else {
        await client.query(`DELETE FROM room_categories WHERE id = $1`, [id]);
      }
      return {
        deleted: true,
        auditDetail: {
          name: category.name,
          archived: category.archived,
          mode,
          references,
        },
      };
    },
    orderBy: "sort_order, id",
    conflictCheck: async (ctx, data, existingId) => {
      const names = Object.entries((data.name ?? {}) as Record<string, unknown>)
        .map(
          ([locale, value]) =>
            [locale, typeof value === "string" ? value.trim().toLowerCase() : ""] as const,
        )
        .filter(([, value]) => value.length > 0);
      for (const [locale, normalized] of names) {
        const duplicate = await ctx.pool.query(
          `SELECT 1 FROM room_categories
            WHERE archived = false AND deleted_at IS NULL
              AND lower(btrim(name ->> $1)) = $2
              AND ($3::text IS NULL OR id <> $3)
            LIMIT 1`,
          [locale, normalized, existingId],
        );
        if (duplicate.rowCount) return { code: "duplicate_category_name", path: `name.${locale}` };
      }
      return null;
    },
  },
  {
    path: "physical-rooms",
    table: "physical_rooms",
    auditName: "physical_room",
    staffRead: true,
    createSchema: physicalRoomSchema,
    columns: {
      categoryId: "category_id",
      label: "label",
      description: "description",
      amenities: "amenities",
      photos: "photos",
      photoAlts: "photo_alts",
      beds: "beds",
      sizeSqm: "size_sqm",
      floorLabel: "floor_label",
      viewLabel: "view_label",
      status: "status",
      notes: "notes",
      active: "active",
    },
    filters: { categoryId: "category_id", status: "status", active: "active" },
    orderBy: "label, id",
    conflictCheck: async (ctx, data, existingId) => {
      const category = await ctx.pool.query(
        `SELECT 1 FROM room_categories
          WHERE id = $1 AND archived = false AND deleted_at IS NULL
            AND lower(btrim(coalesce(name ->> 'en', ''))) IN ('single', 'double', 'triple')
          LIMIT 1`,
        [data.categoryId],
      );
      if (!category.rowCount) return { code: "invalid_room_category", path: "categoryId" };
      const label = typeof data.label === "string" ? data.label.trim().toLowerCase() : "";
      if (!label) return null;
      const duplicate = await ctx.pool.query(
        `SELECT 1 FROM physical_rooms
          WHERE lower(btrim(label)) = $1
            AND ($2::text IS NULL OR id <> $2)
          LIMIT 1`,
        [label, existingId],
      );
      return duplicate.rowCount ? { code: "duplicate_room_label", path: "label" } : null;
    },
    deleteGuard: async (client, id) => {
      const active = await client.query(
        `SELECT 1 FROM reservations r
          WHERE r.status IN ('pending', 'awaiting_payment', 'confirmed')
            AND (r.room_id = $1 OR EXISTS (
              SELECT 1 FROM reservation_room_assignments a
               WHERE a.reservation_id = r.id AND a.room_id = $1))
         UNION ALL
         SELECT 1 FROM inventory_holds h
           JOIN inventory_hold_room_assignments a ON a.hold_id = h.id
          WHERE a.room_id = $1 AND h.status = 'active' AND h.expires_at > now()
         LIMIT 1`,
        [id],
      );
      if (active.rowCount) return "room_has_active_bookings";
      const history = await client.query(
        `SELECT 1 FROM reservation_room_assignments WHERE room_id = $1
         UNION ALL SELECT 1 FROM reservations WHERE room_id = $1 LIMIT 1`,
        [id],
      );
      return history.rowCount ? "room_has_booking_history" : null;
    },
  },
  {
    path: "rate-plans",
    table: "rate_plans",
    auditName: "rate_plan",
    staffRead: true,
    createSchema: ratePlanSchema,
    columns: {
      categoryId: "category_id",
      name: "name",
      nightlyRateMinor: "nightly_rate_minor",
      pricingMode: "pricing_mode",
      perPersonRateMinor: "per_person_rate_minor",
      occupancyRates: "occupancy_rates",
      cancellation: "cancellation",
      payment: "payment",
      depositPercent: "deposit_percent",
      minNights: "min_nights",
      maxNights: "max_nights",
      seasonalRates: "seasonal_rates",
      active: "active",
      archived: "archived",
      isTest: "is_test",
    },
    filters: {
      categoryId: "category_id",
      active: "active",
      archived: "archived",
      isTest: "is_test",
    },
    orderBy: "id",
    conflictCheck: async (ctx, data) => {
      const category = await ctx.pool.query(
        `SELECT deposit_percent FROM room_categories
          WHERE id = $1 AND archived = false AND deleted_at IS NULL
            AND lower(btrim(coalesce(name ->> 'en', ''))) IN ('single', 'double', 'triple')
          LIMIT 1`,
        [data.categoryId],
      );
      if (!category.rowCount) return { code: "invalid_room_category", path: "categoryId" };
      if (data.payment !== "deposit") return null;
      if (typeof data.depositPercent === "number" && data.depositPercent > 0) return null;
      const roomDeposit = Number(category.rows[0]?.deposit_percent ?? 0);
      return roomDeposit > 0 ? null : { code: "deposit_required", path: "depositPercent" };
    },
  },
  {
    path: "inventory-blocks",
    table: "inventory_blocks",
    auditName: "inventory_block",
    staff: true,
    createSchema: inventoryBlockSchema,
    columns: {
      scope: "scope",
      roomId: "room_id",
      categoryId: "category_id",
      startDate: "start_date",
      endDate: "end_date",
      reason: "reason",
    },
    filters: { roomId: "room_id", categoryId: "category_id", scope: "scope" },
    orderBy: "start_date, id",
    insertExtra: (identity) => ({ created_by: identity.userId }),
    conflictCheck: async (ctx, data, existingId) => {
      const scope = typeof data.scope === "string" ? data.scope : "room";
      const roomId = typeof data.roomId === "string" ? data.roomId : null;
      const categoryId = typeof data.categoryId === "string" ? data.categoryId : null;
      if (scope === "room") {
        const room = await ctx.pool.query(`SELECT 1 FROM physical_rooms WHERE id = $1`, [roomId]);
        if (!room.rowCount) return { code: "closure_room_not_found", path: "roomId" };
      }
      if (scope === "category") {
        const category = await ctx.pool.query(
          `SELECT 1 FROM room_categories WHERE id = $1 AND deleted_at IS NULL`,
          [categoryId],
        );
        if (!category.rowCount) return { code: "closure_category_not_found", path: "categoryId" };
      }
      // Refuse a closure over an active booking. Exact room assignments
      // decide room conflicts; category/all also catch unassigned active
      // reservations in the covered category.
      const bookingConflict = await ctx.pool.query(
        `SELECT 1 FROM reservations r
          WHERE r.status IN ('pending','awaiting_payment','confirmed')
            AND r.archived_at IS NULL
            AND r.check_in < $3::date AND r.check_out > $2::date
            AND (
              $4::text = 'all'
              OR ($4::text = 'category' AND r.category_id = $5)
              OR EXISTS (
                SELECT 1 FROM reservation_room_assignments a
                JOIN physical_rooms pr ON pr.id = a.room_id
                WHERE a.reservation_id = r.id
                  AND (($4::text = 'room' AND a.room_id = $1)
                    OR ($4::text = 'category' AND pr.category_id = $5))
              )
              OR ($4::text = 'room' AND r.room_id = $1)
            )
          LIMIT 1`,
        [roomId, data.startDate, data.endDate, scope, categoryId],
      );
      if (bookingConflict.rowCount) return "closure_booking_conflict";
      // Refuse a closure that overlaps an existing closure covering any of
      // the same rooms, so reopening one closure can never silently leave
      // another one the admin forgot about.
      const overlap = await ctx.pool.query(
        `SELECT 1 FROM inventory_blocks b
          WHERE b.start_date < $3::date AND b.end_date > $2::date
            AND ($4::text IS NULL OR b.id <> $4)
            AND (
              $5::text = 'all' OR b.scope = 'all'
              OR ($5::text = 'room' AND (
                    b.room_id = $1
                    OR (b.scope = 'category' AND b.category_id =
                          (SELECT category_id FROM physical_rooms WHERE id = $1))))
              OR ($5::text = 'category' AND (
                    b.category_id = $6
                    OR EXISTS (SELECT 1 FROM physical_rooms pr
                                WHERE pr.id = b.room_id AND pr.category_id = $6)))
            )
          LIMIT 1`,
        [roomId, data.startDate, data.endDate, existingId, scope, categoryId],
      );
      return overlap.rowCount ? "inventory_block_overlap" : null;
    },
  },
  {
    path: "site-content",
    table: "site_content",
    auditName: "site_content",
    createSchema: siteContentSchema,
    columns: {
      key: "key",
      title: "title",
      body: "body",
      status: "status",
      sortOrder: "sort_order",
    },
    filters: { status: "status", key: "key" },
    orderBy: "sort_order, key",
  },
  {
    path: "faqs",
    table: "faqs",
    auditName: "faq",
    createSchema: faqSchema,
    columns: {
      question: "question",
      answer: "answer",
      status: "status",
      sortOrder: "sort_order",
    },
    filters: { status: "status" },
    orderBy: "sort_order, id",
  },
  {
    path: "gallery-categories",
    table: "gallery_categories",
    auditName: "gallery_category",
    createSchema: galleryCategorySchema,
    columns: {
      slug: "slug",
      name: "name",
      description: "description",
      active: "active",
      sortOrder: "sort_order",
    },
    filters: { active: "active", slug: "slug" },
    orderBy: "sort_order, id",
    prepare: async (_ctx, data, existing) => {
      const next = { ...data };
      if (!existing && (typeof next.slug !== "string" || !next.slug)) {
        const names = (next.name ?? {}) as Record<string, unknown>;
        const source =
          (typeof names.en === "string" && names.en.trim()) ||
          Object.values(names).find(
            (value): value is string => typeof value === "string" && value.trim().length > 0,
          ) ||
          "category";
        next.slug = slugifyGalleryCategory(source);
      }
      return next;
    },
    conflictCheck: async (ctx, data, existingId) => {
      if (existingId) {
        const existing = await ctx.pool.query<{ slug: string }>(
          "SELECT slug FROM gallery_categories WHERE id = $1",
          [existingId],
        );
        if (existing.rows[0] && data.slug !== existing.rows[0].slug) {
          return { code: "gallery_category_slug_immutable", path: "slug" };
        }
      }
      if (typeof data.slug === "string" && data.slug) {
        const duplicateSlug = await ctx.pool.query(
          `SELECT 1 FROM gallery_categories
            WHERE slug = $1 AND ($2::text IS NULL OR id <> $2) LIMIT 1`,
          [data.slug, existingId],
        );
        if (duplicateSlug.rowCount) {
          return { code: "duplicate_gallery_category_slug", path: "slug" };
        }
      }
      const names = Object.entries((data.name ?? {}) as Record<string, unknown>)
        .map(
          ([locale, value]) =>
            [locale, typeof value === "string" ? value.trim().toLowerCase() : ""] as const,
        )
        .filter(([, value]) => value.length > 0);
      for (const [locale, normalized] of names) {
        const duplicate = await ctx.pool.query(
          `SELECT 1 FROM gallery_categories
            WHERE lower(btrim(name ->> $1)) = $2
              AND ($3::text IS NULL OR id <> $3)
            LIMIT 1`,
          [locale, normalized, existingId],
        );
        if (duplicate.rowCount) {
          return { code: "duplicate_gallery_category_name", path: `name.${locale}` };
        }
      }
      return null;
    },
  },
  {
    path: "gallery-items",
    table: "gallery_items",
    auditName: "gallery_item",
    createSchema: galleryItemSchema,
    columns: {
      url: "url",
      storageObjectId: "storage_object_id",
      type: "type",
      categoryId: "category_id",
      category: "category",
      caption: "caption",
      alt: "alt",
      visible: "visible",
      sortOrder: "sort_order",
      isPlaceholder: "is_placeholder",
    },
    filters: { visible: "visible", category: "category", categoryId: "category_id", type: "type" },
    orderBy: "sort_order, id",
    prepare: async (ctx, data, existing) => {
      const next = { ...data };
      const storageId =
        (typeof next.storageObjectId === "string" ? next.storageObjectId : null) ??
        parseStorageRef(next.url);
      if (storageId) {
        const object = await ctx.storage.getObject(storageId.toLowerCase());
        if (!object) throw Object.assign(new Error("storage_object_not_found"), { status: 409 });
        next.storageObjectId = object.id;
        next.url = `storage://${object.id}`;
      } else if (typeof next.url === "string") {
        next.storageObjectId = null;
      }
      // Resolve the category assignment to one source of truth. An explicit
      // categoryId (including null = uncategorized) wins; a legacy slug-only
      // write resolves through the category table and is refused when the
      // slug names no category, instead of silently inventing a group.
      const categoryNotFound = () =>
        Object.assign(new Error("gallery_category_not_found"), { status: 409 });
      const byId = async (id: string) => {
        const found = await ctx.pool.query<{ id: string; slug: string }>(
          "SELECT id, slug FROM gallery_categories WHERE id = $1",
          [id],
        );
        if (!found.rows[0]) throw categoryNotFound();
        next.categoryId = found.rows[0].id;
        next.category = found.rows[0].slug;
      };
      const bySlug = async (slug: string) => {
        const found = await ctx.pool.query<{ id: string; slug: string }>(
          "SELECT id, slug FROM gallery_categories WHERE slug = $1",
          [slug.trim().toLowerCase()],
        );
        if (!found.rows[0]) throw categoryNotFound();
        next.categoryId = found.rows[0].id;
        next.category = found.rows[0].slug;
      };
      const idChanged = existing !== null && next.categoryId !== existing.category_id;
      const slugChanged = existing !== null && next.category !== existing.category;
      if (next.categoryId === null) {
        next.category = "";
      } else if (
        typeof next.categoryId === "string" &&
        (existing === null || idChanged || !slugChanged)
      ) {
        await byId(next.categoryId);
      } else if (typeof next.category === "string" && next.category.trim()) {
        await bySlug(next.category);
      } else if (typeof next.categoryId === "string") {
        await byId(next.categoryId);
      } else {
        next.categoryId = null;
        next.category = "";
      }
      return next;
    },
  },
];

function pgErrorStatus(
  error: unknown,
): { status: number; code: string; fields?: { path: string; code: string }[] } | null {
  const code = (error as { code?: string }).code;
  const message = (error as Error).message ?? "";
  const constraint = (error as { constraint?: string }).constraint ?? "";
  if (code === "23505" && constraint.includes("physical_rooms_label")) {
    return { status: 409, code: "duplicate_room_label", fields: fieldDetail("label", "duplicate") };
  }
  if (code === "23505" && constraint.includes("gallery_categories_slug")) {
    return {
      status: 409,
      code: "duplicate_gallery_category_slug",
      fields: fieldDetail("slug", "duplicate"),
    };
  }
  if (code === "23505" && constraint.includes("gallery_categories_name")) {
    return {
      status: 409,
      code: "duplicate_gallery_category_name",
      fields: fieldDetail("name.en", "duplicate"),
    };
  }
  if (code === "23505" && constraint.includes("room_categories_name")) {
    return {
      status: 409,
      code: "duplicate_category_name",
      fields: fieldDetail("name.en", "duplicate"),
    };
  }
  if (code === "23505") return { status: 409, code: "conflict_unique" };
  if (code === "23503" || code === "23001") return { status: 409, code: "conflict_reference" };
  if (constraint === "room_allocation_no_overlap") {
    return { status: 409, code: "inventory_block_overlap" };
  }
  if (constraint === "room_categories_discount_window") {
    return {
      status: 409,
      code: "invalid_discount_window",
      fields: fieldDetail("discountPercent", "invalid"),
    };
  }
  if (constraint === "inventory_blocks_scope_shape") {
    return {
      status: 409,
      code: "invalid_closure_scope",
      fields: fieldDetail("scope", "invalid"),
    };
  }
  if (constraint === "room_categories_deposit_percent_range") {
    return {
      status: 409,
      code: "invalid_deposit_percent",
      fields: fieldDetail("depositPercent", "invalid"),
    };
  }
  if (code === "23514" || code === "23P01") return { status: 409, code: "conflict_constraint" };
  if (code === "22P02") return { status: 400, code: "invalid_id" };
  if (/invalid_seasons|overlapping_seasons/.test(message)) {
    return { status: 400, code: "invalid_seasons" };
  }
  const status = (error as { status?: number }).status;
  if (status) return { status, code: message };
  return null;
}

function pagination(req: FastifyRequest): { limit: number; offset: number } {
  return parsePagination(req.query as { limit?: string; offset?: string });
}

async function guard(
  ctx: RouteContext,
  resource: Resource,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Identity | null> {
  return resource.staff
    ? requireStaff(ctx.auth, ctx.pool, req, reply)
    : requireAdmin(ctx.auth, ctx.pool, req, reply);
}

/** Read guard: staffRead resources open list/detail to viewer/staff/admin, never writes. */
async function readGuard(
  ctx: RouteContext,
  resource: Resource,
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<Identity | null> {
  return resource.staff || resource.staffRead
    ? requireDashboardRead(ctx.auth, ctx.pool, req, reply)
    : requireAdmin(ctx.auth, ctx.pool, req, reply);
}

function toRow(resource: Resource, data: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(resource.columns)) {
    if (data[field] !== undefined) {
      const value = data[field];
      // jsonb columns need explicit JSON text; text[] columns (amenities,
      // photos) take a JS array. seasonal_rates is jsonb holding an array.
      row[column] =
        field === "seasonalRates" ||
        (value !== null && typeof value === "object" && !Array.isArray(value)) ||
        (Array.isArray(value) && value.some((item) => item !== null && typeof item === "object"))
          ? JSON.stringify(value)
          : value;
    }
  }
  return row;
}

/** Filter columns backed by a boolean column: only true/false are valid. */
const BOOLEAN_FILTER_COLUMNS = new Set(["active", "visible", "archived", "is_test"]);

/**
 * Run a write and its audit row in one transaction: a failed audit insert
 * rolls the write back instead of leaving an unaudited mutation behind.
 */
async function writeWithAudit<T>(
  ctx: RouteContext,
  work: (client: import("pg").PoolClient) => Promise<T>,
): Promise<T> {
  const client = await ctx.pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Stored rows do not round-trip through the create schemas as-is: bigint
 * and numeric columns (nightly_rate_minor, deposit_percent) come back as
 * strings and date columns as Date objects, which made every partial
 * PATCH of a rate plan or inventory block fail validation unless the
 * client resent those fields. Normalize only values taken from the stored
 * row; values the client sent are still validated strictly.
 */
const NUMERIC_EXISTING_FIELDS = new Set([
  "nightlyRateMinor",
  "perPersonRateMinor",
  "minOccupancy",
  "maxOccupancy",
  "depositPercent",
  "discountPercent",
]);
function normalizeExisting(field: string, value: unknown): unknown {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (NUMERIC_EXISTING_FIELDS.has(field) && typeof value === "string") return Number(value);
  if (field === "seasonalRates" && Array.isArray(value)) {
    return value.map((season) =>
      season !== null && typeof season === "object"
        ? {
            ...(season as Record<string, unknown>),
            nightlyRateMinor: Number((season as Record<string, unknown>).nightlyRateMinor),
          }
        : season,
    );
  }
  return value;
}

export function registerAdminCrudRoutes(app: FastifyInstance, ctx: RouteContext): void {
  for (const resource of RESOURCES) {
    const base = `/api/admin/${resource.path}`;

    app.get(base, async (req, reply) => {
      const identity = await readGuard(ctx, resource, req, reply);
      if (!identity) return;
      const { limit, offset } = pagination(req);
      const query = req.query as Record<string, unknown>;
      const where: string[] = resource.visibleWhere ? [resource.visibleWhere] : [];
      const params: unknown[] = [];
      for (const [param, column] of Object.entries(resource.filters ?? {})) {
        if (query[param] === undefined) continue;
        if (BOOLEAN_FILTER_COLUMNS.has(column)) {
          const parsed = parseBooleanFilter(query[param]);
          if (parsed === null || parsed === undefined) {
            return deny(reply, 400, "invalid_filter", fieldDetail(param, "invalid_boolean"));
          }
          params.push(parsed);
        } else if (typeof query[param] === "string") {
          params.push(query[param]);
        } else {
          return deny(reply, 400, "invalid_filter", fieldDetail(param, "invalid_type"));
        }
        where.push(`${column} = $${params.length}`);
      }
      params.push(limit, offset);
      const rows = await ctx.pool.query(
        `SELECT * FROM ${resource.table}
          ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
          ORDER BY ${resource.orderBy} LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      );
      return { items: rows.rows, limit, offset };
    });

    app.get(`${base}/:id`, async (req, reply) => {
      const identity = await readGuard(ctx, resource, req, reply);
      if (!identity) return;
      const { id } = req.params as { id: string };
      const rows = await ctx.pool.query(
        `SELECT * FROM ${resource.table} WHERE id = $1${resource.visibleWhere ? ` AND ${resource.visibleWhere}` : ""}`,
        [id],
      );
      if (!rows.rows[0]) return deny(reply, 404, "not_found");
      return { item: rows.rows[0] };
    });

    app.post(base, async (req, reply) => {
      const identity = await guard(ctx, resource, req, reply);
      if (!identity) return;
      const parsed = resource.createSchema.safeParse(req.body ?? {});
      if (!parsed.success) return denyValidation(reply, 400, "invalid_body", parsed.error);
      try {
        let data = parsed.data;
        if (resource.prepare) data = await resource.prepare(ctx, data, null);
        const conflict = await resource.conflictCheck?.(ctx, data, null);
        if (conflict) {
          return typeof conflict === "string"
            ? deny(reply, 409, conflict)
            : deny(reply, 409, conflict.code, fieldDetail(conflict.path, "duplicate"));
        }
        const row = { ...toRow(resource, data), ...(resource.insertExtra?.(identity, data) ?? {}) };
        const columns = Object.keys(row);
        const item = await writeWithAudit(ctx, async (client) => {
          const inserted = await client.query(
            `INSERT INTO ${resource.table} (${columns.join(", ")})
             VALUES (${columns.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
            columns.map((column) => row[column]),
          );
          const created = inserted.rows[0] as { id: string };
          await audit(client, identity.userId, `${resource.auditName}.created`, created.id, {
            fields: Object.keys(data),
          });
          return created;
        });
        return reply.code(201).send({ item });
      } catch (error) {
        const mapped = pgErrorStatus(error);
        if (mapped) return deny(reply, mapped.status, mapped.code, mapped.fields);
        throw error;
      }
    });

    app.patch(`${base}/:id`, async (req, reply) => {
      const identity = await guard(ctx, resource, req, reply);
      if (!identity) return;
      const { id } = req.params as { id: string };
      const existing = await ctx.pool.query(
        `SELECT * FROM ${resource.table} WHERE id = $1${resource.visibleWhere ? ` AND ${resource.visibleWhere}` : ""}`,
        [id],
      );
      if (!existing.rows[0]) return deny(reply, 404, "not_found");
      // Partial update: validate the merged shape so cross-field rules
      // (nights, seasons, dates) still hold, then write only sent fields.
      if (
        req.body !== null &&
        req.body !== undefined &&
        (typeof req.body !== "object" || Array.isArray(req.body))
      ) {
        return deny(reply, 400, "invalid_body");
      }
      const sent = (req.body ?? {}) as Record<string, unknown>;
      const merged: Record<string, unknown> = {};
      for (const field of Object.keys(resource.columns)) {
        const column = resource.columns[field] as string;
        merged[field] =
          sent[field] !== undefined
            ? sent[field]
            : normalizeExisting(field, existing.rows[0][column]);
      }
      if (resource.path === "gallery-items") {
        // Dashboard patches always carry url; stored rows may instead
        // carry storage_object_id. Keep exactly one media source.
        if (sent.storageObjectId !== undefined) delete merged.url;
        else if (sent.url !== undefined) delete merged.storageObjectId;
        else if (existing.rows[0].storage_object_id) delete merged.url;
        else delete merged.storageObjectId;
        if (merged.storageObjectId === null) delete merged.storageObjectId;
        if (merged.url === null) delete merged.url;
      }
      // Clearing a discount by sending only discountPercent: 0 also clears
      // its stored window; a zero percent never keeps stale dates.
      if (
        resource.path === "room-categories" &&
        sent.discountPercent === 0 &&
        sent.discountStartDate === undefined &&
        sent.discountEndDate === undefined
      ) {
        merged.discountStartDate = null;
        merged.discountEndDate = null;
      }
      const parsed = resource.createSchema.safeParse(merged);
      if (!parsed.success) return denyValidation(reply, 400, "invalid_body", parsed.error);
      const unknownFields = Object.keys(sent).filter((field) => !(field in resource.columns));
      if (unknownFields.length) {
        return deny(
          reply,
          400,
          "invalid_body",
          unknownFields.slice(0, 50).map((field) => ({ path: field, code: "unrecognized_key" })),
        );
      }
      try {
        let data: Record<string, unknown> = {};
        for (const field of Object.keys(sent)) data[field] = parsed.data[field];
        if (resource.path === "room-categories" && sent.discountPercent === 0) {
          data.discountStartDate = parsed.data.discountStartDate;
          data.discountEndDate = parsed.data.discountEndDate;
        }
        if (resource.path === "inventory-blocks") {
          // Scope and its target move together: write the whole validated
          // shape so switching room/category/all cannot leave a stale
          // room_id or category_id behind.
          for (const field of Object.keys(resource.columns)) data[field] = parsed.data[field];
        }
        if (resource.prepare) {
          data = await resource.prepare(ctx, { ...merged, ...data }, existing.rows[0]);
          for (const field of Object.keys(data)) {
            if (
              !(field in sent) &&
              field !== "url" &&
              field !== "storageObjectId" &&
              field !== "category" &&
              field !== "categoryId"
            ) {
              delete data[field];
            }
          }
        }
        const conflict = await resource.conflictCheck?.(ctx, { ...merged, ...data }, id);
        if (conflict) {
          return typeof conflict === "string"
            ? deny(reply, 409, conflict)
            : deny(reply, 409, conflict.code, fieldDetail(conflict.path, "duplicate"));
        }
        const row = toRow(resource, data);
        const columns = Object.keys(row);
        if (!columns.length) return { item: existing.rows[0] };
        const hasUpdatedAt = "updated_at" in existing.rows[0];
        const item = await writeWithAudit(ctx, async (client) => {
          const updated = await client.query(
            `UPDATE ${resource.table}
                SET ${columns.map((column, i) => `${column} = $${i + 2}`).join(", ")}
                    ${hasUpdatedAt ? ", updated_at = now()" : ""}
              WHERE id = $1${resource.visibleWhere ? ` AND ${resource.visibleWhere}` : ""} RETURNING *`,
            [id, ...columns.map((column) => row[column])],
          );
          if (!updated.rows[0]) {
            throw Object.assign(new Error("not_found"), { status: 404 });
          }
          await audit(client, identity.userId, `${resource.auditName}.updated`, id, {
            fields: Object.keys(sent),
            ...(resource.path === "inventory-blocks"
              ? {
                  scope: updated.rows[0].scope ?? null,
                  roomId: updated.rows[0].room_id ?? null,
                  categoryId: updated.rows[0].category_id ?? null,
                  start: updated.rows[0].start_date ?? null,
                  end: updated.rows[0].end_date ?? null,
                }
              : {}),
          });
          return updated.rows[0];
        });
        return { item };
      } catch (error) {
        const mapped = pgErrorStatus(error);
        if (mapped) return deny(reply, mapped.status, mapped.code, mapped.fields);
        throw error;
      }
    });

    app.delete(`${base}/:id`, async (req, reply) => {
      const identity = await guard(ctx, resource, req, reply);
      if (!identity) return;
      const { id } = req.params as { id: string };
      try {
        const deleted = await writeWithAudit(ctx, async (client) => {
          if (resource.customDelete) {
            const result = await resource.customDelete(client, id, identity);
            if (result.deleted) {
              await audit(
                client,
                identity.userId,
                `${resource.auditName}.deleted`,
                id,
                result.auditDetail ?? {},
              );
            }
            return { rowCount: result.deleted ? 1 : 0 };
          }
          const guardCode = await resource.deleteGuard?.(client, id);
          if (guardCode) {
            throw Object.assign(new Error(guardCode), { status: 409 });
          }
          const result = await client.query(
            `DELETE FROM ${resource.table} WHERE id = $1 RETURNING *`,
            [id],
          );
          if (result.rowCount) {
            const row = result.rows[0] as Record<string, unknown>;
            await audit(client, identity.userId, `${resource.auditName}.deleted`, id, {
              // Reopening closed days is audited with the exact period
              // and scope that became bookable again.
              ...(resource.path === "inventory-blocks"
                ? {
                    scope: row.scope ?? null,
                    roomId: row.room_id ?? null,
                    categoryId: row.category_id ?? null,
                    start: row.start_date ?? null,
                    end: row.end_date ?? null,
                    reason: row.reason ?? null,
                  }
                : {}),
            });
          }
          return result;
        });
        if (!deleted.rowCount) return deny(reply, 404, "not_found");
        return reply.code(204).send();
      } catch (error) {
        const mapped = pgErrorStatus(error);
        if (mapped) return deny(reply, mapped.status, mapped.code, mapped.fields);
        throw error;
      }
    });
  }

  registerSettingsRoutes(app, ctx);
  registerPaymentRoutes(app, ctx);
  registerDashboardRoutes(app, ctx);
}

const bookingSettingsSchema = z
  .object({
    taxPercent: z.number().min(0).max(100).optional(),
    serviceFeeMinor: z.number().int().min(0).max(1_000_000_000_000).optional(),
    holdMinutes: z.number().int().min(1).max(1440).optional(),
    offlinePendingHoldHours: z.number().int().min(1).max(168).optional(),
    contactEmail: z.string().trim().max(254).optional(),
    contactPhone: shortText(40).optional(),
    checkInTime: z
      .string()
      .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/)
      .optional(),
    checkOutTime: z
      .string()
      .regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/)
      .optional(),
  })
  .strict();

export const siteSettingsSchema = z
  .object({
    depositPercent: z.number().min(0).max(100).optional(),
    childrenEnabled: z.boolean().optional(),
    maxOccupancyPerRoom: z.number().int().min(1).max(20).optional(),
    contactAddress: shortText(300).optional(),
    contactMapUrl: z
      .string()
      .trim()
      .max(2048)
      .refine((value) => value === "" || /^https:\/\//.test(value), "https only")
      .optional(),
    cancellationPolicy: localizedMax(1000).optional(),
  })
  .strict();

const notificationSettingsSchema = z
  .object({
    enabled: z.boolean().optional(),
    sendRequestReceived: z.boolean().optional(),
    sendConfirmed: z.boolean().optional(),
    sendRejected: z.boolean().optional(),
    sendCancelled: z.boolean().optional(),
    sendDatesChanged: z.boolean().optional(),
    senderName: z.string().trim().min(1).max(80).optional(),
    replyTo: z.string().trim().max(254).optional(),
    staffAlertEmail: z.string().trim().max(254).optional(),
  })
  .strict();

const SETTINGS: Array<{
  path: string;
  table: string;
  schema: z.ZodType<Record<string, unknown>>;
  columns: Record<string, string>;
}> = [
  {
    path: "booking-settings",
    table: "booking_settings",
    schema: bookingSettingsSchema,
    columns: {
      taxPercent: "tax_percent",
      serviceFeeMinor: "service_fee_minor",
      holdMinutes: "hold_minutes",
      offlinePendingHoldHours: "offline_pending_hold_hours",
      contactEmail: "contact_email",
      contactPhone: "contact_phone",
      checkInTime: "check_in_time",
      checkOutTime: "check_out_time",
    },
  },
  {
    path: "site-settings",
    table: "site_settings",
    schema: siteSettingsSchema,
    columns: {
      depositPercent: "deposit_percent",
      childrenEnabled: "children_enabled",
      maxOccupancyPerRoom: "max_occupancy_per_room",
      contactAddress: "contact_address",
      contactMapUrl: "contact_map_url",
      cancellationPolicy: "cancellation_policy",
    },
  },
  {
    path: "notification-settings",
    table: "notification_settings",
    schema: notificationSettingsSchema,
    columns: {
      enabled: "enabled",
      sendRequestReceived: "send_request_received",
      sendConfirmed: "send_confirmed",
      sendRejected: "send_rejected",
      sendCancelled: "send_cancelled",
      sendDatesChanged: "send_dates_changed",
      senderName: "sender_name",
      replyTo: "reply_to",
      staffAlertEmail: "staff_alert_email",
    },
  },
];

function registerSettingsRoutes(app: FastifyInstance, ctx: RouteContext): void {
  for (const settings of SETTINGS) {
    app.get(`/api/admin/${settings.path}`, async (req, reply) => {
      const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
      if (!identity) return;
      const rows = await ctx.pool.query(`SELECT * FROM ${settings.table} WHERE id = true`);
      return { item: rows.rows[0] ?? null };
    });
    app.patch(`/api/admin/${settings.path}`, async (req, reply) => {
      const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
      if (!identity) return;
      const parsed = settings.schema.safeParse(req.body ?? {});
      if (!parsed.success) return denyValidation(reply, 400, "invalid_body", parsed.error);
      const row: Record<string, unknown> = {};
      for (const [field, column] of Object.entries(settings.columns)) {
        if (parsed.data[field] !== undefined) {
          const value = parsed.data[field];
          row[column] = value !== null && typeof value === "object" ? JSON.stringify(value) : value;
        }
      }
      const columns = Object.keys(row);
      if (!columns.length) return deny(reply, 400, "invalid_body");
      try {
        const item = await writeWithAudit(ctx, async (client) => {
          const updated = await client.query(
            `UPDATE ${settings.table}
                SET ${columns.map((column, i) => `${column} = $${i + 1}`).join(", ")},
                    updated_at = now()
              WHERE id = true RETURNING *`,
            columns.map((column) => row[column]),
          );
          await audit(client, identity.userId, `${settings.table}.updated`, null, {
            fields: Object.keys(parsed.data),
          });
          return updated.rows[0];
        });
        return { item };
      } catch (error) {
        const mapped = pgErrorStatus(error);
        if (mapped) return deny(reply, mapped.status, mapped.code, mapped.fields);
        throw error;
      }
    });
  }
}

const paymentCreateSchema = z
  .object({
    reservationId: idText,
    kind: z.enum(["payment", "refund"]),
    amountMinor: z.number().int().positive().max(1_000_000_000_000),
    currency: z.literal("USD"),
    status: z
      .enum(["succeeded", "pending", "failed", "refund_pending", "refund_completed"])
      .optional(),
    method: z
      .enum(["cash", "card_terminal", "bank_transfer", "online_gateway", "other"])
      .default("cash"),
    baseAmountMinor: z.number().int().positive().max(1_000_000_000_000),
    exchangeRate: z.number().positive().max(1_000_000),
    originalPaymentId: idText.optional(),
    note: shortText(500).default(""),
    externalReference: shortText(200).optional(),
  })
  .strict()
  .refine((value) => value.kind !== "refund" || Boolean(value.originalPaymentId), {
    message: "refund requires originalPaymentId",
  })
  .refine((value) => value.kind !== "payment" || !value.originalPaymentId, {
    message: "payment must not reference an original payment",
  });

const paymentPatchSchema = z
  .object({
    status: z.enum(["succeeded", "pending", "failed", "refund_pending", "refund_completed"]),
    note: shortText(500).optional(),
  })
  .strict();

const collectDepositBalanceSchema = z
  .object({
    amountMinor: z.number().int().positive().max(1_000_000_000_000),
    method: z.enum(["cash", "card_terminal", "bank_transfer", "other"]).default("cash"),
    note: shortText(500).default(""),
    idempotencyKey: z.string().trim().min(8).max(128),
  })
  .strict();

/**
 * Payments are financial records: create/read/status-update only, never
 * delete. Reads are staff-visible (front desk needs balances); general
 * recording and status changes stay admin-only. The one staff write is
 * collecting money still owed on an operational reservation (the deposit
 * itself or the remaining balance) through its dedicated route below,
 * capped server-side at the remaining amount and fully audited.
 *
 * Ledger invariants enforced here, all inside one transaction that locks
 * the reservation row (then the original payment) so concurrent records
 * cannot race past a ceiling, with the audit row in the same transaction:
 * - USD only: baseAmountMinor == amountMinor and exchangeRate == 1;
 * - new money (payment kind) only on a payable reservation status, never
 *   on cancelled/expired/refunded/refund_pending, and settled + pending
 *   base never exceeds the reservation total;
 * - refunds reference a succeeded payment on the same reservation in the
 *   same currency at the original rate, and cumulative refunds are capped
 *   per original in both amount and base minor. Refunds stay allowed on
 *   cancelled/expired reservations: that is how money taken before a
 *   cancellation is returned. The ceiling, not the status, bounds them;
 * - a non-empty externalReference is an idempotency key: an exact retry
 *   returns the original record, reuse with different facts conflicts.
 *   The TAB: prefix is reserved for the Tab verification route;
 * - status patches follow PAYMENT_STATUS_TRANSITIONS and re-check the
 *   ceilings/status a transition would newly settle into, so PATCH cannot
 *   bypass what POST would refuse.
 */
function registerPaymentRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get("/api/admin/payments", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { limit, offset } = pagination(req);
    const query = req.query as { reservationId?: unknown };
    if (query.reservationId !== undefined && typeof query.reservationId !== "string") {
      return deny(reply, 400, "invalid_filter", fieldDetail("reservationId", "invalid_type"));
    }
    const rows = query.reservationId
      ? await ctx.pool.query(
          `SELECT * FROM payments WHERE reservation_id = $1
            ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`,
          [query.reservationId, limit, offset],
        )
      : await ctx.pool.query(
          `SELECT * FROM payments ORDER BY created_at DESC, id LIMIT $1 OFFSET $2`,
          [limit, offset],
        );
    return { items: rows.rows, limit, offset };
  });

  app.get("/api/admin/payments/:id", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const rows = await ctx.pool.query(`SELECT * FROM payments WHERE id = $1`, [id]);
    if (!rows.rows[0]) return deny(reply, 404, "not_found");
    return { item: rows.rows[0] };
  });

  app.post("/api/admin/reservations/:id/collect-balance", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const parsed = collectDepositBalanceSchema.safeParse(req.body ?? {});
    if (!parsed.success) return denyValidation(reply, 400, "invalid_body", parsed.error);
    const data = parsed.data;
    const externalReference = `BALANCE:${data.idempotencyKey}`;
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `payment-external:${externalReference}`,
      ]);
      const prior = await client.query(
        `SELECT * FROM payments WHERE external_reference = $1 FOR UPDATE`,
        [externalReference],
      );
      const existing = prior.rows[0] as Record<string, unknown> | undefined;
      if (existing) {
        const same =
          existing.reservation_id === id &&
          existing.kind === "payment" &&
          Number(existing.amount_minor) === data.amountMinor &&
          existing.method === data.method &&
          existing.status === "succeeded";
        if (!same) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "external_reference_conflict");
        }
        const replayReservation = await client.query<{ price: unknown }>(
          `SELECT price FROM reservations WHERE id = $1`,
          [id],
        );
        const replayTotal = reservationTotalMinor(replayReservation.rows[0]?.price);
        const replayTotals = await ledgerTotals(client, id);
        const remainingMinor =
          replayTotal === null
            ? 0
            : Math.max(0, replayTotal - replayTotals.netBase - replayTotals.pendingBase);
        await client.query("COMMIT");
        return reply.code(200).send({
          item: existing,
          replay: true,
          remainingMinor,
          paidInFull: remainingMinor === 0,
        });
      }
      const reservation = await client.query<{
        status: string;
        price: unknown;
        rate_plan_snapshot: unknown;
      }>(`SELECT status, price, rate_plan_snapshot FROM reservations WHERE id = $1 FOR UPDATE`, [
        id,
      ]);
      const row = reservation.rows[0];
      if (!row) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "reservation_not_found");
      }
      if (!(PAYABLE_RESERVATION_STATUSES as readonly string[]).includes(row.status)) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "reservation_not_payable");
      }
      const totalMinor = reservationTotalMinor(row.price);
      if (totalMinor === null || totalMinor <= 0) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "deposit_balance_not_available");
      }
      const totals = await ledgerTotals(client, id);
      const remainingMinor = totalMinor - totals.netBase - totals.pendingBase;
      if (remainingMinor <= 0) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "deposit_balance_not_available");
      }
      if (data.amountMinor > remainingMinor) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "payment_amount_exceeds_total");
      }
      const inserted = await client.query(
        `INSERT INTO payments
           (reservation_id, kind, amount_minor, currency, status, method,
            base_amount_minor, exchange_rate, original_payment_id, note,
            external_reference, recorded_by)
         VALUES ($1,'payment',$2,'USD','succeeded',$3,$2,1,NULL,$4,$5,$6)
         RETURNING *`,
        [id, data.amountMinor, data.method, data.note, externalReference, identity.userId],
      );
      const remainingAfterMinor = remainingMinor - data.amountMinor;
      await audit(client, identity.userId, "payment.balance_collected", inserted.rows[0].id, {
        reservationId: id,
        amountMinor: data.amountMinor,
        currency: "USD",
        remainingMinor: remainingAfterMinor,
        paidInFull: remainingAfterMinor === 0,
      });
      await client.query("COMMIT");
      return reply.code(201).send({
        item: inserted.rows[0],
        remainingMinor: remainingAfterMinor,
        paidInFull: remainingAfterMinor === 0,
      });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const mapped = pgErrorStatus(error);
      if (mapped) {
        return deny(
          reply,
          mapped.status,
          (error as { code?: string }).code === "23505"
            ? "external_reference_conflict"
            : mapped.code,
        );
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.post("/api/admin/payments", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = paymentCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) return denyValidation(reply, 400, "invalid_body", parsed.error);
    const data = parsed.data;
    const status = data.status ?? (data.kind === "refund" ? "refund_completed" : "succeeded");
    if (
      (data.kind === "payment" && !["succeeded", "pending", "failed"].includes(status)) ||
      (data.kind === "refund" && !["refund_pending", "refund_completed"].includes(status))
    ) {
      return deny(reply, 400, "invalid_payment_status");
    }
    if (!isConsistentConversion(data)) {
      return deny(reply, 400, "invalid_payment_conversion");
    }
    const externalReference = data.externalReference?.trim() ? data.externalReference.trim() : null;
    if (externalReference && /^TAB:/i.test(externalReference)) {
      return deny(reply, 400, "external_reference_reserved");
    }
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      if (externalReference) {
        await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
          `payment-external:${externalReference}`,
        ]);
        const prior = await client.query(
          `SELECT * FROM payments WHERE external_reference = $1 FOR UPDATE`,
          [externalReference],
        );
        const existing = prior.rows[0] as Record<string, unknown> | undefined;
        if (existing) {
          const same =
            existing.reservation_id === data.reservationId &&
            existing.kind === data.kind &&
            Number(existing.amount_minor) === data.amountMinor &&
            existing.currency === data.currency &&
            Number(existing.base_amount_minor) === data.baseAmountMinor &&
            existing.status === status &&
            (existing.original_payment_id ?? null) === (data.originalPaymentId ?? null);
          await client.query(same ? "COMMIT" : "ROLLBACK");
          if (!same) return deny(reply, 409, "external_reference_conflict");
          return reply.code(200).send({ item: existing, replay: true });
        }
      }
      const reservation = await client.query<{ status: string; price: unknown }>(
        `SELECT status, price FROM reservations WHERE id = $1 FOR UPDATE`,
        [data.reservationId],
      );
      const reservationRow = reservation.rows[0];
      if (!reservationRow) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "reservation_not_found");
      }
      if (data.kind === "payment") {
        if (!(PAYABLE_RESERVATION_STATUSES as readonly string[]).includes(reservationRow.status)) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "reservation_not_payable");
        }
        if (status !== "failed") {
          const totalMinor = reservationTotalMinor(reservationRow.price);
          if (totalMinor === null) {
            await client.query("ROLLBACK");
            return deny(reply, 409, "reservation_price_invalid");
          }
          const totals = await ledgerTotals(client, data.reservationId);
          // Settled net plus other pending reservations of headroom plus
          // this record must stay within the total, whichever status this
          // record itself settles into now or later via PATCH.
          if (totals.netBase + totals.pendingBase + data.baseAmountMinor > totalMinor) {
            await client.query("ROLLBACK");
            return deny(reply, 409, "payment_amount_exceeds_total");
          }
        }
      } else {
        const original = await client.query<{
          reservation_id: string;
          kind: string;
          status: string;
          amount_minor: string;
          base_amount_minor: string;
          currency: string;
          exchange_rate: string;
        }>(`SELECT * FROM payments WHERE id = $1 FOR UPDATE`, [data.originalPaymentId]);
        const row = original.rows[0];
        if (
          !row ||
          row.kind !== "payment" ||
          row.status !== "succeeded" ||
          row.reservation_id !== data.reservationId ||
          row.currency !== data.currency
        ) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "invalid_refund_original");
        }
        if (!refundRateMatchesOriginal(data.exchangeRate, Number(row.exchange_rate))) {
          await client.query("ROLLBACK");
          return deny(reply, 400, "invalid_payment_conversion");
        }
        const refunded = await client.query<{ amount: string; base: string }>(
          `SELECT COALESCE(sum(amount_minor), 0)::text AS amount,
                  COALESCE(sum(base_amount_minor), 0)::text AS base
             FROM payments
            WHERE original_payment_id = $1 AND kind = 'refund'
              AND status IN ('refund_pending', 'refund_completed')`,
          [data.originalPaymentId],
        );
        if (
          Number(refunded.rows[0]?.amount ?? 0) + data.amountMinor > Number(row.amount_minor) ||
          Number(refunded.rows[0]?.base ?? 0) + data.baseAmountMinor > Number(row.base_amount_minor)
        ) {
          await client.query("ROLLBACK");
          return deny(reply, 409, "refund_exceeds_payment");
        }
      }
      const inserted = await client.query(
        `INSERT INTO payments
           (reservation_id, kind, amount_minor, currency, status, method,
            base_amount_minor, exchange_rate, original_payment_id, note,
            external_reference, recorded_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [
          data.reservationId,
          data.kind,
          data.amountMinor,
          data.currency,
          status,
          data.method,
          data.baseAmountMinor,
          data.exchangeRate,
          data.originalPaymentId ?? null,
          data.note,
          externalReference,
          identity.userId,
        ],
      );
      await audit(client, identity.userId, `payment.${data.kind}_recorded`, inserted.rows[0].id, {
        reservationId: data.reservationId,
        amountMinor: data.amountMinor,
        baseAmountMinor: data.baseAmountMinor,
        currency: data.currency,
        status,
        ...(externalReference ? { externalReference } : {}),
      });
      await client.query("COMMIT");
      return reply.code(201).send({ item: inserted.rows[0] });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const mapped = pgErrorStatus(error);
      if (mapped) {
        return deny(
          reply,
          mapped.status,
          (error as { code?: string }).code === "23505"
            ? "external_reference_conflict"
            : mapped.code,
        );
      }
      throw error;
    } finally {
      client.release();
    }
  });

  app.patch("/api/admin/payments/:id", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const parsed = paymentPatchSchema.safeParse(req.body ?? {});
    if (!parsed.success) return denyValidation(reply, 400, "invalid_body", parsed.error);
    const next = parsed.data.status;
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const probe = await client.query<{ reservation_id: string }>(
        `SELECT reservation_id FROM payments WHERE id = $1`,
        [id],
      );
      if (!probe.rows[0]) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "not_found");
      }
      // Lock order matches POST: reservation row, then payment row.
      const reservation = await client.query<{ status: string; price: unknown }>(
        `SELECT status, price FROM reservations WHERE id = $1 FOR UPDATE`,
        [probe.rows[0].reservation_id],
      );
      const existing = await client.query<{
        kind: string;
        status: string;
        amount_minor: string;
        base_amount_minor: string;
        original_payment_id: string | null;
      }>(`SELECT * FROM payments WHERE id = $1 FOR UPDATE`, [id]);
      const row = existing.rows[0];
      if (!row || !reservation.rows[0]) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "not_found");
      }
      if (
        (row.kind === "payment" && !["succeeded", "pending", "failed"].includes(next)) ||
        (row.kind === "refund" && !["refund_pending", "refund_completed"].includes(next))
      ) {
        await client.query("ROLLBACK");
        return deny(reply, 400, "invalid_payment_status");
      }
      if (!paymentTransitionAllowed(row.status, next)) {
        await client.query("ROLLBACK");
        return deny(reply, 409, "invalid_payment_transition");
      }
      if (row.status !== next) {
        const reservationId = probe.rows[0].reservation_id;
        const baseAmountMinor = Number(row.base_amount_minor);
        if (row.kind === "payment" && (next === "succeeded" || next === "pending")) {
          if (
            !(PAYABLE_RESERVATION_STATUSES as readonly string[]).includes(
              reservation.rows[0].status,
            )
          ) {
            await client.query("ROLLBACK");
            return deny(reply, 409, "reservation_not_payable");
          }
          const totalMinor = reservationTotalMinor(reservation.rows[0].price);
          if (totalMinor === null) {
            await client.query("ROLLBACK");
            return deny(reply, 409, "reservation_price_invalid");
          }
          const totals = await ledgerTotals(client, reservationId);
          // This row is currently failed (not counted) when moving to
          // pending, or pending (counted in pendingBase) when settling.
          const reserved =
            totals.netBase + totals.pendingBase - (row.status === "pending" ? baseAmountMinor : 0);
          if (reserved + baseAmountMinor > totalMinor) {
            await client.query("ROLLBACK");
            return deny(reply, 409, "payment_amount_exceeds_total");
          }
        }
        if (row.kind === "payment" && row.status === "succeeded" && next === "failed") {
          const refunds = await client.query(
            `SELECT 1 FROM payments
              WHERE original_payment_id = $1 AND kind = 'refund'
                AND status IN ('refund_pending', 'refund_completed') LIMIT 1`,
            [id],
          );
          if (refunds.rowCount) {
            await client.query("ROLLBACK");
            return deny(reply, 409, "payment_has_refunds");
          }
        }
        if (row.kind === "refund" && next === "refund_completed") {
          const original = await client.query<{
            status: string;
            amount_minor: string;
            base_amount_minor: string;
          }>(`SELECT * FROM payments WHERE id = $1 FOR UPDATE`, [row.original_payment_id]);
          const originalRow = original.rows[0];
          if (!originalRow || originalRow.status !== "succeeded") {
            await client.query("ROLLBACK");
            return deny(reply, 409, "invalid_refund_original");
          }
          const others = await client.query<{ amount: string; base: string }>(
            `SELECT COALESCE(sum(amount_minor), 0)::text AS amount,
                    COALESCE(sum(base_amount_minor), 0)::text AS base
               FROM payments
              WHERE original_payment_id = $1 AND kind = 'refund' AND id <> $2
                AND status IN ('refund_pending', 'refund_completed')`,
            [row.original_payment_id, id],
          );
          if (
            Number(others.rows[0]?.amount ?? 0) + Number(row.amount_minor) >
              Number(originalRow.amount_minor) ||
            Number(others.rows[0]?.base ?? 0) + baseAmountMinor >
              Number(originalRow.base_amount_minor)
          ) {
            await client.query("ROLLBACK");
            return deny(reply, 409, "refund_exceeds_payment");
          }
        }
      }
      const updated = await client.query(
        `UPDATE payments SET status = $2, note = COALESCE($3, note) WHERE id = $1 RETURNING *`,
        [id, next, parsed.data.note ?? null],
      );
      await audit(client, identity.userId, "payment.updated", id, {
        from: row.status,
        to: next,
      });
      await client.query("COMMIT");
      return { item: updated.rows[0] };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const mapped = pgErrorStatus(error);
      if (mapped) return deny(reply, mapped.status, mapped.code, mapped.fields);
      throw error;
    } finally {
      client.release();
    }
  });
}

const reservationPatchSchema = z
  .object({
    notes: z.string().max(4000).optional(),
    assignedTo: z.string().min(1).max(128).nullable().optional(),
    roomId: z.string().min(1).max(128).nullable().optional(),
  })
  .strict();

function registerDashboardRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.get("/api/admin/dashboard", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const isAdmin = identity.roles.includes("admin");
    // Hotel business date is Africa/Cairo, not the database session zone:
    // CURRENT_DATE (UTC on the VPS) showed yesterday's arrivals between
    // midnight and 02:00 Cairo.
    const businessDate = todayUtc();
    const counts = await ctx.pool.query<Record<string, string>>(
      `SELECT
         (SELECT count(*)::text FROM reservations WHERE status = 'pending') AS pending_reservations,
         (SELECT count(*)::text FROM reservations
           WHERE status IN ('pending','awaiting_payment','confirmed')
             AND check_in = $1::date) AS arriving_today,
         (SELECT count(*)::text FROM reservations
           WHERE status IN ('pending','awaiting_payment','confirmed')
             AND check_out = $1::date) AS departing_today,
         (SELECT count(*)::text FROM contact_messages WHERE status = 'new') AS new_messages,
         (SELECT count(*)::text FROM inventory_blocks
           WHERE start_date <= $1::date AND end_date > $1::date) AS active_blocks`,
      [businessDate],
    );
    const result: Record<string, unknown> = {
      businessDate,
      counts: Object.fromEntries(
        Object.entries(counts.rows[0] ?? {}).map(([key, value]) => [key, Number(value)]),
      ),
    };
    if (isAdmin) {
      const adminCounts = await ctx.pool.query<Record<string, string>>(
        `SELECT
           (SELECT count(*)::text FROM room_categories WHERE active AND deleted_at IS NULL) AS active_categories,
           (SELECT count(*)::text FROM physical_rooms WHERE active) AS active_rooms,
           (SELECT count(*)::text FROM gallery_items WHERE visible) AS visible_gallery,
           (SELECT count(*)::text FROM storage_objects) AS storage_objects,
           (SELECT count(*)::text FROM user_roles WHERE role = 'admin') AS admins,
           (SELECT count(*)::text FROM user_roles WHERE role = 'staff') AS staff,
           (SELECT count(*)::text FROM user_roles WHERE role = 'viewer') AS viewers`,
      );
      result.adminCounts = Object.fromEntries(
        Object.entries(adminCounts.rows[0] ?? {}).map(([key, value]) => [key, Number(value)]),
      );
    }
    return result;
  });

  app.get("/api/admin/reservations/:id", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const rows = await ctx.pool.query(`SELECT * FROM reservations WHERE id = $1`, [id]);
    if (!rows.rows[0]) return deny(reply, 404, "reservation_not_found");
    // #59: same viewer redaction as the list; guest contact details are
    // half of the public cancellation proof.
    const viewerOnly =
      identity.roles.includes("viewer") &&
      !identity.roles.includes("staff") &&
      !identity.roles.includes("admin");
    return {
      item: viewerOnly ? { ...rows.rows[0], guest_email: "", guest_phone: "" } : rows.rows[0],
    };
  });

  // Soft archive only: there is deliberately no DELETE route for a
  // reservation. An admin may archive a finished reservation
  // (cancelled, expired or payment failed) that has no payment records
  // at all; anything live, confirmed, or with money on it is refused
  // so the working lists never hide a booking or a money trail.
  app.post("/api/admin/reservations/:id/archive", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    try {
      const outcome = await writeWithAudit(ctx, async (client) => {
        const found = await client.query<{
          status: string;
          archived_at: string | Date | null;
        }>(`SELECT status, archived_at FROM reservations WHERE id = $1 FOR UPDATE`, [id]);
        const row = found.rows[0];
        if (!row) return { kind: "not_found" as const };
        if (row.archived_at) {
          const current = await client.query(`SELECT * FROM reservations WHERE id = $1`, [id]);
          return { kind: "already" as const, item: current.rows[0] };
        }
        if (!["cancelled", "expired", "payment_failed"].includes(row.status)) {
          return { kind: "not_archivable" as const };
        }
        const payments = await client.query(
          `SELECT 1 FROM payments WHERE reservation_id = $1 LIMIT 1`,
          [id],
        );
        if (payments.rowCount) return { kind: "has_payments" as const };
        const updated = await client.query(
          `UPDATE reservations
              SET archived_at = now(), archived_by = $2, updated_at = now()
            WHERE id = $1
            RETURNING *`,
          [id, identity.userId],
        );
        await audit(client, identity.userId, "reservation.archived", id, {
          status: row.status,
        });
        return { kind: "archived" as const, item: updated.rows[0] };
      });
      if (outcome.kind === "not_found") return deny(reply, 404, "reservation_not_found");
      if (outcome.kind === "not_archivable") {
        return deny(reply, 409, "reservation_not_archivable");
      }
      if (outcome.kind === "has_payments") {
        return deny(reply, 409, "reservation_has_payments");
      }
      return { item: outcome.item };
    } catch (error) {
      const mapped = pgErrorStatus(error);
      if (mapped) return deny(reply, mapped.status, mapped.code, mapped.fields);
      throw error;
    }
  });

  // Restore reverses soft archive only; the row was never deleted.
  app.post("/api/admin/reservations/:id/restore", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    try {
      const outcome = await writeWithAudit(ctx, async (client) => {
        const found = await client.query<{ archived_at: string | Date | null }>(
          `SELECT archived_at FROM reservations WHERE id = $1 FOR UPDATE`,
          [id],
        );
        const row = found.rows[0];
        if (!row) return { kind: "not_found" as const };
        if (!row.archived_at) {
          const current = await client.query(`SELECT * FROM reservations WHERE id = $1`, [id]);
          return { kind: "already" as const, item: current.rows[0] };
        }
        const updated = await client.query(
          `UPDATE reservations
              SET archived_at = NULL, archived_by = NULL, updated_at = now()
            WHERE id = $1
            RETURNING *`,
          [id],
        );
        await audit(client, identity.userId, "reservation.restored", id, {});
        return { kind: "restored" as const, item: updated.rows[0] };
      });
      if (outcome.kind === "not_found") return deny(reply, 404, "reservation_not_found");
      return { item: outcome.item };
    } catch (error) {
      const mapped = pgErrorStatus(error);
      if (mapped) return deny(reply, mapped.status, mapped.code, mapped.fields);
      throw error;
    }
  });

  app.patch("/api/admin/reservations/:id", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const parsed = reservationPatchSchema.safeParse(req.body ?? {});
    if (!parsed.success || !Object.keys(parsed.data).length) {
      return deny(reply, 400, "invalid_body");
    }
    // Exact rooms are frozen when the booking is created. Neither staff
    // nor admins may assign, swap, or unassign the customer's room(s);
    // internal notes/assignee remain editable.
    if (parsed.data.roomId !== undefined) {
      return deny(reply, 403, "customer_room_locked");
    }
    if (parsed.data.assignedTo) {
      const assignee = await ctx.pool.query(
        `SELECT 1 FROM user_roles WHERE user_id = $1 AND role IN ('staff', 'admin') LIMIT 1`,
        [parsed.data.assignedTo],
      );
      if (!assignee.rowCount) {
        return deny(
          reply,
          400,
          "assignee_not_staff",
          fieldDetail("assignedTo", "assignee_not_staff"),
        );
      }
    }
    try {
      const sets: string[] = [];
      const params: unknown[] = [id];
      if (parsed.data.notes !== undefined) {
        params.push(parsed.data.notes);
        sets.push(`notes = $${params.length}`);
      }
      if (parsed.data.assignedTo !== undefined) {
        params.push(parsed.data.assignedTo);
        sets.push(`assigned_to = $${params.length}`);
      }
      if (parsed.data.roomId !== undefined && parsed.data.roomId !== null) {
        const room = await ctx.pool.query(
          `SELECT 1 FROM reservations r
             JOIN physical_rooms pr ON pr.id = $2 AND pr.category_id = r.category_id
            WHERE r.id = $1`,
          [id, parsed.data.roomId],
        );
        if (!room.rowCount) return deny(reply, 400, "room_category_mismatch");
      }
      if (parsed.data.roomId !== undefined) {
        params.push(parsed.data.roomId);
        sets.push(`room_id = $${params.length}`);
      }
      const updated = await writeWithAudit(ctx, async (client) => {
        const before =
          parsed.data.roomId !== undefined
            ? await client.query<{ room_id: string | null }>(
                `SELECT room_id FROM reservations WHERE id = $1 FOR UPDATE`,
                [id],
              )
            : null;
        const result = await client.query(
          `UPDATE reservations SET ${sets.join(", ")}, updated_at = now()
            WHERE id = $1 RETURNING *`,
          params,
        );
        if (result.rowCount) {
          const roomChanged =
            parsed.data.roomId !== undefined &&
            (before?.rows[0]?.room_id ?? null) !== parsed.data.roomId;
          await audit(
            client,
            identity.userId,
            roomChanged ? "reservation.room_assignment_updated" : "reservation.updated",
            id,
            {
              fields: Object.keys(parsed.data),
              ...(roomChanged
                ? {
                    adminException: true,
                    actorRole: "admin",
                    customerDataFields: ["roomId"],
                    old: { roomId: before?.rows[0]?.room_id ?? null },
                    new: { roomId: parsed.data.roomId },
                  }
                : {}),
            },
          );
        }
        return result;
      });
      if (!updated.rowCount) return deny(reply, 404, "reservation_not_found");
      return { item: updated.rows[0] };
    } catch (error) {
      const mapped = pgErrorStatus(error);
      if (mapped) return deny(reply, mapped.status, mapped.code, mapped.fields);
      throw error;
    }
  });

  // Account status (#62): one of active / disabled /
  // must_change_password / unverified, derived in account-status.ts
  // from these raw fields. The SQL filter mirrors that derivation.
  const mustChange = "COALESCE(tc.must_change_password, false)";
  const accountStatusWhere = (status: string): string => {
    switch (status) {
      case "disabled":
        return "u.disabled_at IS NOT NULL";
      case "must_change_password":
        return `u.disabled_at IS NULL AND ${mustChange}`;
      case "active":
        return `u.disabled_at IS NULL AND NOT ${mustChange}
                AND (u.email_verified OR tc.user_id IS NOT NULL)`;
      case "unverified":
        return `u.disabled_at IS NULL AND NOT ${mustChange}
                AND NOT u.email_verified AND tc.user_id IS NULL`;
      default:
        return "true";
    }
  };
  const presentUserRow = (row: Record<string, unknown>) => ({
    ...row,
    account_status: deriveAccountStatus({
      disabledAt: row["disabled_at"] as Date | string | null,
      mustChangePassword: row["must_change_password"] === true,
      emailVerified: row["email_verified"] === true,
      hasTeamCredential: row["credential_kind"] != null,
    }),
    avatar_display_url: ctx.storage.resolvePublicUrl(
      String(row["avatar_url"] || row["image"] || ""),
    ),
  });

  const teamProfileSelect = `
    SELECT u.id, u.name,
           CASE WHEN tc.credential_kind = 'username' THEN '' ELSE u.email END AS email,
           u.email_verified, u.image, u.created_at, u.updated_at, u.disabled_at,
           tc.username, tc.credential_kind,
           (SELECT ecr.new_email FROM email_change_requests ecr
             WHERE ecr.user_id = u.id AND ecr.status = 'pending'
               AND ecr.expires_at > now()) AS pending_email,
           (SELECT ecr.expires_at FROM email_change_requests ecr
             WHERE ecr.user_id = u.id AND ecr.status = 'pending'
               AND ecr.expires_at > now()) AS pending_email_expires_at,
           COALESCE(tc.must_change_password, false) AS must_change_password,
           COALESCE(p.full_name, '') AS full_name,
           COALESCE(p.phone, '') AS phone,
           COALESCE(p.country, '') AS country,
           COALESCE(p.avatar_url, '') AS avatar_url,
           COALESCE(p.job_title, '') AS job_title,
           COALESCE(p.department, '') AS department,
           COALESCE(p.bio, '') AS bio,
           COALESCE(array_agg(DISTINCT r.role ORDER BY r.role)
             FILTER (WHERE r.role IS NOT NULL), '{}') AS roles,
           COALESCE(array_agg(DISTINCT a.provider_id ORDER BY a.provider_id)
             FILTER (WHERE a.provider_id IS NOT NULL), '{}') AS providers
      FROM "user" u
      LEFT JOIN profiles p ON p.id = u.id
      LEFT JOIN user_roles r ON r.user_id = u.id
      LEFT JOIN account a ON a.user_id = u.id
      LEFT JOIN team_credentials tc ON tc.user_id = u.id`;

  app.get("/api/admin/users", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const status = (req.query as { status?: unknown }).status;
    if (status !== undefined && !isAccountStatus(status)) {
      return deny(reply, 400, "invalid_filter", fieldDetail("status", "invalid_value"));
    }
    const { limit, offset } = pagination(req);
    const rows = await ctx.pool.query(
      `${teamProfileSelect}
        WHERE u.deleted_at IS NULL ${status ? `AND ${accountStatusWhere(status)}` : ""}
        GROUP BY u.id, p.id, tc.user_id ORDER BY u.created_at DESC, u.id LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    return {
      items: rows.rows.map((row) => presentUserRow(row)),
      limit,
      offset,
    };
  });

  // Team directory for every dashboard role (#58 split): staff/viewer
  // see profiles, staff edits their own through the PATCH below, and
  // user administration (invitations, roles, deletion) stays admin-only
  // on its own endpoints. Sign-in methods and credential state are
  // redacted for non-admins except on their own row.
  app.get("/api/admin/team-profiles", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const status = (req.query as { status?: unknown }).status;
    if (status !== undefined && !isAccountStatus(status)) {
      return deny(reply, 400, "invalid_filter", fieldDetail("status", "invalid_value"));
    }
    if (status && status !== "disabled" && !identity.roles.includes("admin")) {
      return deny(reply, 403, "admin_required");
    }
    const rows = await ctx.pool.query(
      `${teamProfileSelect}
        WHERE u.deleted_at IS NULL
          AND EXISTS (SELECT 1 FROM user_roles team_role WHERE team_role.user_id = u.id)
        ${status ? `AND ${accountStatusWhere(status)}` : ""}
        GROUP BY u.id, p.id, tc.user_id
        ORDER BY CASE WHEN bool_or(r.role = 'admin') THEN 0 WHEN bool_or(r.role = 'staff') THEN 1 ELSE 2 END,
                 lower(COALESCE(NULLIF(p.full_name, ''), u.name, u.email)), u.id
        LIMIT 500`,
    );
    return {
      items: rows.rows.map((row) => {
        const privileged = identity.roles.includes("admin") || row.id === identity.userId;
        const presented = presentUserRow(row);
        return {
          ...presented,
          providers: privileged ? row.providers : [],
          credential_kind: privileged ? row.credential_kind : null,
          // A pending (unverified) future sign-in email is the
          // account owner's and admins' business, like providers.
          pending_email: privileged ? row.pending_email : null,
          pending_email_expires_at: privileged ? row.pending_email_expires_at : null,
          email_verified: privileged ? row.email_verified : false,
          // A pending forced password change is the account owner's and
          // admins' business, not the whole team's. The derived status
          // is redacted the same way, or it would leak it back.
          must_change_password: privileged ? row.must_change_password : false,
          account_status: privileged
            ? presented.account_status
            : row.disabled_at
              ? "disabled"
              : "active",
        };
      }),
    };
  });

  app.patch("/api/admin/users/:id/profile", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!identity.roles.includes("admin") && id !== identity.userId) {
      return deny(reply, 403, "profile_edit_forbidden");
    }
    const parsed = z
      .object({
        fullName: z.string().trim().max(120).optional(),
        phone: z.string().trim().max(30).optional(),
        country: z.string().trim().max(80).optional(),
        avatarUrl: z
          .string()
          .trim()
          .max(2048)
          .refine(
            (value) => value === "" || parseStorageRef(value) !== null || /^https:\/\//.test(value),
            "avatar must be empty, a storage:// reference, or an https URL",
          )
          .optional(),
        jobTitle: z.string().trim().max(120).optional(),
        department: z.string().trim().max(120).optional(),
        bio: z.string().trim().max(1000).optional(),
      })
      .strict()
      .safeParse(req.body);
    if (!parsed.success) return deny(reply, 400, "invalid_profile");
    const client = await ctx.pool.connect();
    try {
      await client.query("BEGIN");
      const target = await client.query<{ email: string; name: string }>(
        `SELECT CASE WHEN tc.credential_kind = 'username' THEN '' ELSE u.email END AS email,
                u.name FROM "user" u
          LEFT JOIN team_credentials tc ON tc.user_id = u.id
          WHERE u.id = $1 AND u.deleted_at IS NULL
            AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id)
          FOR UPDATE OF u`,
        [id],
      );
      if (!target.rowCount) {
        await client.query("ROLLBACK");
        return deny(reply, 404, "team_profile_not_found");
      }
      const current = await client.query(
        `SELECT full_name, phone, country, avatar_url, job_title, department, bio
           FROM profiles WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (
        !identity.roles.includes("admin") &&
        ((parsed.data.jobTitle !== undefined &&
          parsed.data.jobTitle !== (current.rows[0]?.job_title ?? "")) ||
          (parsed.data.department !== undefined &&
            parsed.data.department !== (current.rows[0]?.department ?? "")))
      ) {
        await client.query("ROLLBACK");
        return deny(reply, 403, "profile_field_admin_only");
      }
      const next = {
        full_name: parsed.data.fullName ?? current.rows[0]?.full_name ?? target.rows[0]?.name ?? "",
        phone: parsed.data.phone ?? current.rows[0]?.phone ?? "",
        country: parsed.data.country ?? current.rows[0]?.country ?? "",
        avatar_url: parsed.data.avatarUrl ?? current.rows[0]?.avatar_url ?? "",
        job_title: parsed.data.jobTitle ?? current.rows[0]?.job_title ?? "",
        department: parsed.data.department ?? current.rows[0]?.department ?? "",
        bio: parsed.data.bio ?? current.rows[0]?.bio ?? "",
      };
      await client.query(
        `INSERT INTO profiles
           (id, email, full_name, phone, country, avatar_url, job_title, department, bio)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (id) DO UPDATE SET
           email = EXCLUDED.email, full_name = EXCLUDED.full_name, phone = EXCLUDED.phone,
           country = EXCLUDED.country, avatar_url = EXCLUDED.avatar_url,
           job_title = EXCLUDED.job_title, department = EXCLUDED.department,
           bio = EXCLUDED.bio, updated_at = now()`,
        [
          id,
          target.rows[0]?.email,
          next.full_name,
          next.phone,
          next.country,
          next.avatar_url,
          next.job_title,
          next.department,
          next.bio,
        ],
      );
      if (next.full_name) {
        await client.query(`UPDATE "user" SET name = $2, updated_at = now() WHERE id = $1`, [
          id,
          next.full_name,
        ]);
      }
      await audit(client, identity.userId, "team_profile.updated", id, {
        fields: Object.keys(parsed.data),
        self: id === identity.userId,
      });
      const saved = await client.query(
        `${teamProfileSelect} WHERE u.id = $1 GROUP BY u.id, p.id, tc.user_id`,
        [id],
      );
      await client.query("COMMIT");
      return { item: presentUserRow(saved.rows[0]) };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });

  app.get("/api/admin/invitations", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { limit, offset } = pagination(req);
    const rows = await ctx.pool.query(
      `SELECT id, email, role, status, invited_by, intended_user_id,
              expires_at, accepted_by, accepted_at, created_at, updated_at
         FROM invitations ORDER BY created_at DESC, id LIMIT $1 OFFSET $2`,
      [limit, offset],
    );
    return { items: rows.rows, limit, offset };
  });

  app.post("/api/admin/exports/audit", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = z
      .object({
        section: z.string().trim().min(1).max(80),
        format: z.enum(["xlsx", "pdf"]),
        rows: z.number().int().min(0).max(1_000_000),
        from: realDate.nullable().optional(),
        to: realDate.nullable().optional(),
      })
      .strict()
      .safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_body", parsed.error);
    await audit(ctx.pool, identity.userId, "dashboard.exported", null, parsed.data);
    return { ok: true };
  });

  app.get("/api/admin/audit-events", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const query = req.query as Record<string, unknown>;
    const filters = parseAuditFilters(query);
    const where = auditWhere(filters);
    const base = `FROM audit_events a LEFT JOIN "user" u ON u.id = a.actor_id LEFT JOIN team_credentials tc ON tc.user_id = u.id ${where.sql}`;
    const select = `SELECT a.id::text AS id, a.actor_id,
      CASE WHEN tc.credential_kind = 'username' THEN '@' || tc.username ELSE u.email END AS actor_email,
      u.name AS actor_name,
      a.action, split_part(a.action, '.', 1) AS entity, a.subject_id, a.detail, a.created_at ${base}`;
    if (query.format === "csv") {
      const rows = await ctx.pool.query(`${select} ORDER BY a.id DESC LIMIT 5000`, where.values);
      await audit(ctx.pool, identity.userId, "audit.exported", null, {
        rows: rows.rows.length,
        filters,
      });
      return reply
        .header("content-type", "text/csv; charset=utf-8")
        .header("content-disposition", 'attachment; filename="siwa-palace-audit-logs.csv"')
        .send(auditCsv(rows.rows));
    }
    const { limit, offset } = pagination(req);
    const [rows, total, actors, actions, entities, oldest] = await Promise.all([
      ctx.pool.query(
        `${select} ORDER BY a.id DESC LIMIT $${where.values.length + 1} OFFSET $${where.values.length + 2}`,
        [...where.values, limit, offset],
      ),
      ctx.pool.query(`SELECT count(*)::int AS total ${base}`, where.values),
      ctx.pool.query(
        `SELECT DISTINCT lower(trim(coalesce(CASE WHEN tc.credential_kind = 'username' THEN '@' || tc.username ELSE u.email END, a.actor_id))) AS value FROM audit_events a LEFT JOIN "user" u ON u.id=a.actor_id LEFT JOIN team_credentials tc ON tc.user_id=u.id WHERE coalesce(CASE WHEN tc.credential_kind = 'username' THEN '@' || tc.username ELSE u.email END,a.actor_id) IS NOT NULL AND trim(coalesce(CASE WHEN tc.credential_kind = 'username' THEN '@' || tc.username ELSE u.email END,a.actor_id)) <> '' ORDER BY 1 LIMIT 200`,
      ),
      ctx.pool.query(
        `SELECT DISTINCT lower(trim(action)) AS value FROM audit_events WHERE trim(action) <> '' ORDER BY 1 LIMIT 300`,
      ),
      ctx.pool.query(
        `SELECT DISTINCT lower(trim(split_part(action,'.',1))) AS value FROM audit_events WHERE trim(split_part(action,'.',1)) <> '' ORDER BY 1 LIMIT 200`,
      ),
      ctx.pool.query(
        `SELECT min(created_at) AS oldest, max(created_at) AS newest FROM audit_events`,
      ),
    ]);
    return {
      items: rows.rows,
      limit,
      offset,
      total: total.rows[0]?.total ?? 0,
      facets: {
        actors: actors.rows.map((r) => r.value),
        actions: actions.rows.map((r) => r.value),
        entities: entities.rows.map((r) => r.value),
      },
      retention: {
        days: AUDIT_RETENTION_DAYS,
        immutable: true,
        oldest: oldest.rows[0]?.oldest ?? null,
        newest: oldest.rows[0]?.newest ?? null,
      },
    };
  });
}
