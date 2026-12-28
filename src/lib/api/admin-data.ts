import {
  apiCreatePayment,
  apiCreateResource,
  apiDeleteResource,
  apiGetSettings,
  apiListAll,
  apiListAllAdminReservations,
  apiRescheduleAdminReservation,
  apiUpdateAdminReservationGuest,
  apiListResource,
  apiPatchAdminReservation,
  apiPatchPaymentStatus,
  apiPatchResource,
  apiPatchSettings,
  apiSetAdminReservationStatus,
  type ApiCrudResource,
} from "./contracts";
import { mapApiAdminReservation } from "./mappers";
import type {
  AuditEvent,
  BookingData,
  InventoryBlock,
  L7,
  PaymentRecord,
  PhysicalRoom,
  RatePlan,
  RoomCategory,
} from "@/lib/booking/types";
import type { GalleryCategory, GalleryItem, Settings, StoreData } from "@/lib/types";
import {
  classifyPersistedMedia,
  normalizeLegacyMediaUrl,
  PLACEHOLDER_CAPTION,
} from "@/lib/legacy-media";

/**
 * Admin/staff data over the independent API: full row lists (including
 * inactive/draft rows the public projections hide) and diff persistence
 * mirroring the retired diff-persistence semantics.
 *
 * Contract limits that shape this module:
 * - Creates are server-id only (strict schemas reject a client id), so
 *   a diff that creates a category and a room for it in one update
 *   remaps the client id to the returned server id before dependents.
 * - Reservation patches cover status, notes, assignee, room, guest
 *   contact details (PATCH .../guest-details) and stay dates
 *   (PATCH .../reschedule, server-repriced). Any other reservation
 *   field change is refused before anything is written, never
 *   silently dropped. Derived fields the server recomputes (nights,
 *   price, updatedAt) may differ in the local diff and are ignored.
 * - Payments are create/status only; removals are ignored exactly as
 *   the legacy diff ignored them (financial records are never deleted).
 * - Catalog rows (categories, rooms, rate plans) and payments are
 *   staff-readable on the backend but admin-only to write; settings,
 *   content and audit stay admin-only. Blocks and reservations are
 *   staff. A staff (non-admin) save that touches admin resources
 *   fails with the backend 403.
 */

type Row = Record<string, unknown>;

const isRecord = (v: unknown): v is Row => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (row: Row, key: string): string => (typeof row[key] === "string" ? row[key] : "");
const num = (row: Row, key: string): number => {
  const value = Number(row[key]);
  return Number.isFinite(value) ? value : 0;
};
const strArray = (row: Row, key: string): string[] =>
  Array.isArray(row[key]) ? row[key].filter((v): v is string => typeof v === "string") : [];
const l7 = (value: unknown): L7 => ({
  en: "",
  ar: "",
  fr: "",
  de: "",
  it: "",
  es: "",
  ru: "",
  ...(isRecord(value) ? (value as Record<string, string>) : {}),
});
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function bookingDiff<T extends { id: string }>(before: T[], after: T[]) {
  const old = new Map(before.map((x) => [x.id, x]));
  const next = new Map(after.map((x) => [x.id, x]));
  return {
    added: after.filter((x) => !old.has(x.id)),
    changed: after.filter((x) => old.has(x.id) && !same(old.get(x.id), x)),
    removed: before.filter((x) => !next.has(x.id)),
  };
}

// ---------- Row mappers (full admin rows) ----------

export const mapApiCategory = (row: Row): RoomCategory => ({
  id: str(row, "id"),
  name: l7(row["name"]),
  description: l7(row["description"]),
  maxOccupancy: num(row, "max_occupancy"),
  minOccupancy: num(row, "min_occupancy") || (num(row, "max_occupancy") === 3 ? 2 : 1),
  beds: str(row, "beds"),
  amenities: strArray(row, "amenities"),
  photos: strArray(row, "photos").map((url) => normalizeLegacyMediaUrl(url)),
  depositPercent: num(row, "deposit_percent"),
  discountPercent: num(row, "discount_percent"),
  discountStartDate:
    typeof row["discount_start_date"] === "string" ? row["discount_start_date"].slice(0, 10) : null,
  discountEndDate:
    typeof row["discount_end_date"] === "string" ? row["discount_end_date"].slice(0, 10) : null,
  active: row["active"] !== false,
  archived: row["archived"] === true,
  isTest: row["is_test"] === true,
});

export const mapApiRoom = (row: Row): PhysicalRoom => ({
  id: str(row, "id"),
  categoryId: str(row, "category_id"),
  label: str(row, "label"),
  description: l7(row["description"]),
  amenities: strArray(row, "amenities"),
  photos: strArray(row, "photos").map((url) => normalizeLegacyMediaUrl(url)),
  photoAlts: strArray(row, "photo_alts"),
  beds: str(row, "beds"),
  sizeSqm: row["size_sqm"] === null || row["size_sqm"] === undefined ? null : num(row, "size_sqm"),
  floorLabel: str(row, "floor_label"),
  viewLabel: str(row, "view_label"),
  active: row["active"] !== false,
  status:
    row["status"] === "maintenance" || row["status"] === "out_of_service"
      ? row["status"]
      : "in_service",
  notes: str(row, "notes"),
});

export const mapApiRate = (row: Row): RatePlan => ({
  id: str(row, "id"),
  categoryId: str(row, "category_id"),
  name: l7(row["name"]),
  nightlyRateMinor: num(row, "nightly_rate_minor"),
  pricingMode: row["pricing_mode"] === "per_person" ? "per_person" : "room",
  perPersonRateMinor: num(row, "per_person_rate_minor"),
  occupancyRates: (row["occupancy_rates"] &&
  typeof row["occupancy_rates"] === "object" &&
  !Array.isArray(row["occupancy_rates"])
    ? row["occupancy_rates"]
    : {}) as NonNullable<RatePlan["occupancyRates"]>,
  cancellation: row["cancellation"] === "non_refundable" ? "non_refundable" : "flexible",
  payment:
    row["payment"] === "deposit" || row["payment"] === "full_prepay"
      ? row["payment"]
      : "pay_at_property",
  depositPercent: num(row, "deposit_percent"),
  active: row["active"] !== false,
  archived: row["archived"] === true,
  isTest: row["is_test"] === true,
  minNights: num(row, "min_nights") || 1,
  maxNights: num(row, "max_nights") || 60,
  seasonalRates: Array.isArray(row["seasonal_rates"])
    ? (row["seasonal_rates"] as NonNullable<RatePlan["seasonalRates"]>)
    : [],
});

export const mapApiBlock = (row: Row): InventoryBlock => ({
  id: str(row, "id"),
  scope: row["scope"] === "category" || row["scope"] === "all" ? row["scope"] : "room",
  roomId: typeof row["room_id"] === "string" && row["room_id"] ? row["room_id"] : null,
  categoryId:
    typeof row["category_id"] === "string" && row["category_id"] ? row["category_id"] : null,
  start: str(row, "start_date").slice(0, 10),
  end: str(row, "end_date").slice(0, 10),
  reason: str(row, "reason"),
});

export const mapApiPayment = (row: Row): PaymentRecord => ({
  id: str(row, "id"),
  reservationId: str(row, "reservation_id"),
  kind: row["kind"] === "refund" ? "refund" : "payment",
  amountMinor: num(row, "amount_minor"),
  currency: "USD",
  status: (typeof row["status"] === "string"
    ? row["status"]
    : "succeeded") as PaymentRecord["status"],
  baseAmountMinor: num(row, "base_amount_minor"),
  exchangeRate: 1,
  ...(typeof row["original_payment_id"] === "string" && row["original_payment_id"]
    ? { originalPaymentId: row["original_payment_id"] }
    : {}),
  createdAt: str(row, "created_at"),
  method: (typeof row["method"] === "string" ? row["method"] : "cash") as PaymentRecord["method"],
  note: str(row, "note"),
  recordedBy: typeof row["recorded_by"] === "string" ? row["recorded_by"] : null,
  externalReference:
    typeof row["external_reference"] === "string" ? row["external_reference"] : null,
});

const mapApiAudit = (row: Row): AuditEvent => ({
  id: str(row, "id"),
  at: str(row, "created_at"),
  action: str(row, "action"),
  detail: "",
  reservationId: typeof row["subject_id"] === "string" ? row["subject_id"] : null,
  actor: typeof row["actor_id"] === "string" ? row["actor_id"] : null,
  data: isRecord(row["detail"]) ? row["detail"] : {},
});

// ---------- Booking fetch (staff / admin) ----------

/**
 * Overlay staff/admin rows on the public base. Staff and admins both
 * get every reservation (all pages), blocks, the full catalog
 * (categories, physical rooms, rate plans; staff-readable) and
 * payments (staff-readable, so balances render). Admins additionally
 * get booking settings and audit history, which stay admin-only;
 * staff keep the public booking settings from the base.
 */
export async function fetchApiStaffBookingData(
  base: BookingData,
  admin: boolean,
): Promise<BookingData> {
  const [reservationRows, blockRows, categories, rooms, rates, payments] = await Promise.all([
    apiListAllAdminReservations(),
    apiListResource("inventory-blocks"),
    apiListResource("room-categories"),
    apiListResource("physical-rooms"),
    apiListResource("rate-plans"),
    apiListAll("/admin/payments"),
  ]);
  const next: BookingData = {
    ...base,
    reservations: reservationRows.map(mapApiAdminReservation),
    blocks: blockRows.map(mapApiBlock),
    categories: categories.map((row) => {
      const category = mapApiCategory(row);
      const publicCategory = base.categories.find((candidate) => candidate.id === category.id);
      return publicCategory?.publicRooms?.length
        ? { ...category, publicRooms: publicCategory.publicRooms }
        : category;
    }),
    rooms: rooms.map(mapApiRoom),
    ratePlans: rates.map(mapApiRate),
    payments: payments.map(mapApiPayment),
  };
  if (!admin) return next;
  const [audit, settings] = await Promise.all([
    apiListAll("/admin/audit-events"),
    apiGetSettings("booking-settings"),
  ]);
  return {
    ...next,
    audit: audit.map(mapApiAudit),
    settings: settings
      ? {
          baseCurrency: "USD",
          taxPercent: num(settings, "tax_percent"),
          serviceFeeMinor: num(settings, "service_fee_minor"),
          holdMinutes: num(settings, "hold_minutes") || base.settings.holdMinutes,
          offlinePendingHoldHours:
            num(settings, "offline_pending_hold_hours") || base.settings.offlinePendingHoldHours,
          checkInTime: str(settings, "check_in_time") || base.settings.checkInTime,
          checkOutTime: str(settings, "check_out_time") || base.settings.checkOutTime,
          contactEmail: str(settings, "contact_email"),
          contactPhone: str(settings, "contact_phone"),
        }
      : base.settings,
  };
}

// ---------- Booking diff persistence ----------

const categoryBody = (c: RoomCategory, sortOrder: number): Row => ({
  name: c.name,
  description: c.description,
  maxOccupancy: c.maxOccupancy,
  minOccupancy: c.minOccupancy ?? (c.maxOccupancy === 3 ? 2 : 1),
  beds: c.beds,
  amenities: c.amenities,
  // Category photos must be https or storage:// refs (backend mediaRef).
  // Categories are fixed and have no photos; photos belong to physical rooms.
  photos: [],
  depositPercent: c.depositPercent ?? 0,
  discountPercent: c.discountPercent ?? 0,
  discountStartDate: (c.discountPercent ?? 0) > 0 ? (c.discountStartDate ?? null) : null,
  discountEndDate: (c.discountPercent ?? 0) > 0 ? (c.discountEndDate ?? null) : null,
  active: c.active && !c.archived,
  archived: c.archived ?? false,
  isTest: c.isTest ?? false,
  sortOrder,
});
const roomBody = (r: PhysicalRoom): Row => ({
  categoryId: r.categoryId,
  label: r.label.trim(),
  description: r.description ?? { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
  amenities: r.amenities ?? [],
  photos: (r.photos ?? []).filter(
    (url) => url.startsWith("https://") || url.startsWith("storage://"),
  ),
  photoAlts: (r.photos ?? [])
    .map((url, index) => ({ url, alt: r.photoAlts?.[index] ?? "" }))
    .filter(({ url }) => url.startsWith("https://") || url.startsWith("storage://"))
    .map(({ alt }) => alt),
  beds: r.beds ?? "",
  sizeSqm: r.sizeSqm ?? null,
  floorLabel: r.floorLabel ?? "",
  viewLabel: r.viewLabel ?? "",
  status: r.status ?? "in_service",
  notes: r.notes ?? "",
  active: r.active,
});
const rateBody = (p: RatePlan): Row => ({
  categoryId: p.categoryId,
  name: p.name,
  nightlyRateMinor: p.nightlyRateMinor,
  pricingMode: p.pricingMode ?? "room",
  perPersonRateMinor: p.perPersonRateMinor ?? 0,
  occupancyRates: p.occupancyRates ?? {},
  cancellation: p.cancellation,
  payment: p.payment,
  depositPercent: p.depositPercent,
  minNights: p.minNights ?? 1,
  maxNights: p.maxNights ?? 60,
  seasonalRates: p.seasonalRates ?? [],
  active: p.active && !p.archived,
  archived: p.archived ?? false,
  isTest: p.isTest ?? false,
});
const blockBody = (b: InventoryBlock): Row => ({
  scope: b.scope ?? "room",
  roomId: (b.scope ?? "room") === "room" ? b.roomId : null,
  categoryId: b.scope === "category" ? (b.categoryId ?? null) : null,
  startDate: b.start,
  endDate: b.end,
  reason: b.reason,
});

/** Create added rows, returning client-id to server-id remapping. */
async function createAll<T extends { id: string }>(
  resource: ApiCrudResource,
  added: T[],
  body: (item: T) => Row,
  remap: Map<string, string>,
): Promise<void> {
  for (const item of added) {
    const created = await apiCreateResource(resource, body(item));
    const serverId = str(created, "id");
    if (serverId && serverId !== item.id) remap.set(item.id, serverId);
  }
}

export async function persistApiBookingDiff(
  before: BookingData,
  after: BookingData,
): Promise<void> {
  // Refuse unsupported reservation edits before writing anything.
  const resDiff = bookingDiff(before.reservations, after.reservations);
  const oldRes = new Map(before.reservations.map((r) => [r.id, r]));
  for (const next of resDiff.changed) {
    const prev = oldRes.get(next.id)!;
    const allowed = {
      ...prev,
      status: next.status,
      notes: next.notes,
      assignedTo: next.assignedTo,
      roomId: next.roomId,
      guest: next.guest,
      checkIn: next.checkIn,
      checkOut: next.checkOut,
      // Server-recomputed on reschedule; the local values are not sent.
      nights: next.nights,
      price: next.price,
      updatedAt: next.updatedAt,
      // Server-set by the dedicated archive route; never sent in a diff.
      archivedAt: next.archivedAt,
    };
    if (!same(allowed, next)) throw new Error("api_reservation_patch_not_implemented");
  }
  if (resDiff.added.length || resDiff.removed.length) {
    throw new Error("api_reservation_patch_not_implemented");
  }

  const remap = new Map<string, string>();
  const remapped = (id: string) => remap.get(id) ?? id;

  const cats = bookingDiff(before.categories, after.categories);
  await createAll(
    "room-categories",
    cats.added,
    (c) => categoryBody(c, after.categories.indexOf(c)),
    remap,
  );
  for (const c of cats.changed) {
    await apiPatchResource("room-categories", c.id, categoryBody(c, after.categories.indexOf(c)));
  }

  const rooms = bookingDiff(before.rooms, after.rooms);
  await createAll(
    "physical-rooms",
    rooms.added,
    (r) => roomBody({ ...r, categoryId: remapped(r.categoryId) }),
    remap,
  );
  for (const r of rooms.changed) {
    await apiPatchResource(
      "physical-rooms",
      r.id,
      roomBody({ ...r, categoryId: remapped(r.categoryId) }),
    );
  }

  const rates = bookingDiff(before.ratePlans, after.ratePlans);
  await createAll(
    "rate-plans",
    rates.added,
    (p) => rateBody({ ...p, categoryId: remapped(p.categoryId) }),
    remap,
  );
  for (const p of rates.changed) {
    await apiPatchResource(
      "rate-plans",
      p.id,
      rateBody({ ...p, categoryId: remapped(p.categoryId) }),
    );
  }

  const blocks = bookingDiff(before.blocks, after.blocks);
  await createAll(
    "inventory-blocks",
    blocks.added,
    (b) =>
      blockBody({
        ...b,
        roomId: b.roomId ? remapped(b.roomId) : null,
        categoryId: b.categoryId ? remapped(b.categoryId) : null,
      }),
    remap,
  );
  for (const b of blocks.changed) {
    await apiPatchResource(
      "inventory-blocks",
      b.id,
      blockBody({
        ...b,
        roomId: b.roomId ? remapped(b.roomId) : null,
        categoryId: b.categoryId ? remapped(b.categoryId) : null,
      }),
    );
  }
  for (const b of blocks.removed) await apiDeleteResource("inventory-blocks", b.id);

  for (const next of resDiff.changed) {
    const prev = oldRes.get(next.id)!;
    // Dates first: the backend reprices and re-checks availability
    // under its category lock and refuses unavailable stays, so a
    // combined edit cannot half-apply guest/status changes onto a
    // stay that could not move.
    if (prev.checkIn !== next.checkIn || prev.checkOut !== next.checkOut) {
      await apiRescheduleAdminReservation(next.id, {
        checkIn: next.checkIn,
        checkOut: next.checkOut,
        confirm: true,
      });
    }
    const guestPatch: Partial<typeof next.guest> = {};
    for (const key of ["name", "email", "phone", "country", "arrivalTime", "requests"] as const) {
      if (prev.guest[key] !== next.guest[key]) guestPatch[key] = next.guest[key];
    }
    if (Object.keys(guestPatch).length) {
      await apiUpdateAdminReservationGuest(next.id, guestPatch);
    }
    if (prev.status !== next.status) await apiSetAdminReservationStatus(next.id, next.status);
    const patch: { notes?: string; assignedTo?: string | null; roomId?: string | null } = {};
    if (prev.notes !== next.notes) patch.notes = next.notes;
    if ((prev.assignedTo ?? null) !== (next.assignedTo ?? null))
      patch.assignedTo = next.assignedTo ?? null;
    if (prev.roomId !== next.roomId) patch.roomId = next.roomId ? remapped(next.roomId) : null;
    if (Object.keys(patch).length) await apiPatchAdminReservation(next.id, patch);
  }

  const pays = bookingDiff(before.payments, after.payments);
  for (const p of pays.added) {
    const created = await apiCreatePayment({
      reservationId: p.reservationId,
      kind: p.kind,
      amountMinor: p.amountMinor,
      currency: "USD",
      status: p.status,
      method: p.method,
      baseAmountMinor: p.baseAmountMinor ?? p.amountMinor,
      exchangeRate: 1,
      ...(p.originalPaymentId ? { originalPaymentId: remapped(p.originalPaymentId) } : {}),
      note: p.note ?? "",
      ...(p.externalReference ? { externalReference: p.externalReference } : {}),
    });
    const serverId = str(created, "id");
    if (serverId && serverId !== p.id) remap.set(p.id, serverId);
  }
  for (const p of pays.changed) await apiPatchPaymentStatus(p.id, p.status);

  if (!same(before.settings, after.settings)) {
    await apiPatchSettings("booking-settings", {
      taxPercent: after.settings.taxPercent,
      serviceFeeMinor: after.settings.serviceFeeMinor,
      holdMinutes: after.settings.holdMinutes,
      offlinePendingHoldHours: after.settings.offlinePendingHoldHours,
      contactEmail: after.settings.contactEmail,
      contactPhone: after.settings.contactPhone,
      checkInTime: after.settings.checkInTime,
      checkOutTime: after.settings.checkOutTime,
    });
  }

  for (const p of rates.removed) await apiDeleteResource("rate-plans", p.id);
  for (const r of rooms.removed) await apiDeleteResource("physical-rooms", r.id);
  for (const c of cats.removed) await apiDeleteResource("room-categories", c.id);
}

// ---------- Site fetch / diff (admin) ----------

export const mapApiGallery = (row: Row): GalleryItem => {
  const id = str(row, "id");
  const rawUrl = str(row, "url");
  const media = classifyPersistedMedia(rawUrl, row["is_placeholder"] === true, id);
  const caption = l7(row["caption"]);
  return {
    id,
    // Keep the durable storage:// reference in the model so a later
    // diff writes it back unchanged; public projections resolve it.
    url: rawUrl.startsWith("storage://") ? rawUrl : media.url,
    type: row["type"] === "video" ? "video" : "image",
    categoryId: typeof row["category_id"] === "string" ? row["category_id"] : null,
    category: str(row, "category"),
    caption:
      media.isPlaceholder && caption.en === "Hotel photographs"
        ? { ...PLACEHOLDER_CAPTION }
        : caption,
    alt:
      media.isPlaceholder && str(row, "alt") === "Hotel photographs"
        ? PLACEHOLDER_CAPTION.en
        : str(row, "alt"),
    visible: row["visible"] !== false,
    order: num(row, "sort_order"),
    isPlaceholder: media.isPlaceholder,
  };
};

export const mapApiGalleryCategory = (row: Row): GalleryCategory => ({
  id: str(row, "id"),
  slug: str(row, "slug"),
  name: l7(row["name"]),
  description: l7(row["description"]),
  active: row["active"] !== false,
  order: num(row, "sort_order"),
});

const contentStatus = (value: unknown): StoreData["content"][number]["status"] =>
  value === "needs_verification" || value === "approved" || value === "published" ? value : "draft";

/**
 * Admin model keeps storage:// for durable saves, while public pages in
 * the same session need the signed display URL. Without this merge an
 * admin viewing the website gets img src="storage://" and the owner's
 * visible photo disappears only for them.
 */
export function mergeAdminGalleryDisplayUrls(
  adminGallery: GalleryItem[],
  publicGallery: GalleryItem[],
): GalleryItem[] {
  return adminGallery.map((item) => {
    const publicItem = publicGallery.find((candidate) => candidate.id === item.id);
    const displayUrl = publicItem?.displayUrl || publicItem?.url;
    return displayUrl ? { ...item, displayUrl, srcSet: publicItem?.srcSet } : item;
  });
}

/** Full site data for admins: drafts included, unlike the public projection. */
export async function fetchApiAdminSiteData(publicData: StoreData): Promise<StoreData> {
  const [content, faqs, gallery, galleryCategories, siteSettings, bookingSettings] =
    await Promise.all([
      apiListResource("site-content"),
      apiListResource("faqs"),
      apiListResource("gallery-items"),
      apiListResource("gallery-categories"),
      apiGetSettings("site-settings"),
      apiGetSettings("booking-settings"),
    ]);
  const settings: Settings = { ...publicData.settings };
  if (siteSettings) {
    settings.depositPercent = num(siteSettings, "deposit_percent");
    settings.childrenEnabled = siteSettings["children_enabled"] !== false;
    settings.maxOccupancyPerRoom = num(siteSettings, "max_occupancy_per_room") || 3;
    settings.contact = {
      ...settings.contact,
      address: str(siteSettings, "contact_address"),
      mapUrl: str(siteSettings, "contact_map_url"),
    };
    settings.cancellationPolicy = l7(siteSettings["cancellation_policy"]);
  }
  if (bookingSettings) {
    settings.taxPercent = num(bookingSettings, "tax_percent");
    settings.contact = {
      ...settings.contact,
      // Empty dashboard values must not erase the settled official
      // phone the public projection already supplied; an owner-entered
      // different number still wins.
      email: str(bookingSettings, "contact_email") || settings.contact.email,
      phone: str(bookingSettings, "contact_phone") || settings.contact.phone,
    };
    settings.checkInTime = str(bookingSettings, "check_in_time") || settings.checkInTime;
    settings.checkOutTime = str(bookingSettings, "check_out_time") || settings.checkOutTime;
  }
  return {
    ...publicData,
    content: content.map((row) => ({
      id: str(row, "id"),
      key: str(row, "key"),
      title: l7(row["title"]),
      body: l7(row["body"]),
      status: contentStatus(row["status"]),
    })),
    faqs: faqs.map((row) => ({
      id: str(row, "id"),
      question: l7(row["question"]),
      answer: l7(row["answer"]),
      status: contentStatus(row["status"]),
    })),
    gallery: mergeAdminGalleryDisplayUrls(gallery.map(mapApiGallery), publicData.gallery),
    galleryCategories: galleryCategories.map(mapApiGalleryCategory),
    settings,
  };
}

export async function persistApiSiteDiff(before: StoreData, after: StoreData): Promise<void> {
  const remap = new Map<string, string>();
  const content = bookingDiff(before.content, after.content);
  await createAll(
    "site-content",
    content.added,
    (c) => ({
      key: c.key,
      title: c.title,
      body: c.body,
      status: c.status,
      sortOrder: after.content.indexOf(c),
    }),
    remap,
  );
  for (const c of content.changed) {
    await apiPatchResource("site-content", c.id, {
      key: c.key,
      title: c.title,
      body: c.body,
      status: c.status,
      sortOrder: after.content.indexOf(c),
    });
  }
  for (const c of content.removed) await apiDeleteResource("site-content", c.id);

  const faqs = bookingDiff(before.faqs, after.faqs);
  await createAll(
    "faqs",
    faqs.added,
    (f) => ({
      question: f.question,
      answer: f.answer,
      status: f.status,
      sortOrder: after.faqs.indexOf(f),
    }),
    remap,
  );
  for (const f of faqs.changed) {
    await apiPatchResource("faqs", f.id, {
      question: f.question,
      answer: f.answer,
      status: f.status,
      sortOrder: after.faqs.indexOf(f),
    });
  }
  for (const f of faqs.removed) await apiDeleteResource("faqs", f.id);

  // Gallery categories first: an item created or reassigned in the same
  // save may reference a category created alongside it, so client ids are
  // remapped to server ids before items are written. Category deletions
  // run last, after items have been reassigned or unassigned.
  const galleryCategoryBody = (c: GalleryCategory): Row => ({
    // Omitted when empty so the API derives it from the name.
    ...(c.slug ? { slug: c.slug } : {}),
    name: c.name,
    description: c.description,
    active: c.active,
    sortOrder: c.order,
  });
  const galleryCategories = bookingDiff(before.galleryCategories, after.galleryCategories);
  await createAll("gallery-categories", galleryCategories.added, galleryCategoryBody, remap);
  for (const c of galleryCategories.changed) {
    await apiPatchResource("gallery-categories", c.id, galleryCategoryBody(c));
  }

  const galleryBody = (g: GalleryItem): Row => ({
    // Backend requires exactly one of url (https or storage://) /
    // storageObjectId. Placeholder and relative URLs cannot persist;
    // such rows keep their stored reference by sending only metadata
    // on patch, and are refused on create.
    ...(g.url.startsWith("https://") || g.url.startsWith("storage://") ? { url: g.url } : {}),
    type: g.type,
    categoryId: g.categoryId ? (remap.get(g.categoryId) ?? g.categoryId) : null,
    category: g.categoryId
      ? (after.galleryCategories.find((c) => c.id === g.categoryId)?.slug ?? g.category)
      : "",
    caption: g.caption,
    alt: g.alt,
    visible: g.visible,
    sortOrder: g.order,
    isPlaceholder: g.isPlaceholder,
  });
  const gallery = bookingDiff(before.gallery, after.gallery);
  for (const g of gallery.added) {
    const body = galleryBody(g);
    if (!body["url"]) throw new Error("api_gallery_url_not_persistable");
    const created = await apiCreateResource("gallery-items", body);
    const serverId = str(created, "id");
    if (serverId && serverId !== g.id) remap.set(g.id, serverId);
  }
  for (const g of gallery.changed) {
    await apiPatchResource("gallery-items", g.id, galleryBody(g));
  }
  for (const g of gallery.removed) await apiDeleteResource("gallery-items", g.id);
  for (const c of galleryCategories.removed) {
    await apiDeleteResource("gallery-categories", c.id);
  }

  const siteKeys: (keyof Settings)[] = [
    "depositPercent",
    "childrenEnabled",
    "maxOccupancyPerRoom",
    "cancellationPolicy",
  ];
  if (
    siteKeys.some((k) => !same(before.settings[k], after.settings[k])) ||
    before.settings.contact.address !== after.settings.contact.address ||
    before.settings.contact.mapUrl !== after.settings.contact.mapUrl
  ) {
    await apiPatchSettings("site-settings", {
      depositPercent: after.settings.depositPercent,
      childrenEnabled: after.settings.childrenEnabled,
      maxOccupancyPerRoom: after.settings.maxOccupancyPerRoom,
      contactAddress: after.settings.contact.address,
      contactMapUrl: after.settings.contact.mapUrl.startsWith("https://")
        ? after.settings.contact.mapUrl
        : "",
      cancellationPolicy: after.settings.cancellationPolicy,
    });
  }
  // Contact email/phone, tax and check-in/out live in booking settings.
  if (
    before.settings.contact.email !== after.settings.contact.email ||
    before.settings.contact.phone !== after.settings.contact.phone ||
    before.settings.taxPercent !== after.settings.taxPercent ||
    before.settings.checkInTime !== after.settings.checkInTime ||
    before.settings.checkOutTime !== after.settings.checkOutTime
  ) {
    await apiPatchSettings("booking-settings", {
      taxPercent: after.settings.taxPercent,
      contactEmail: after.settings.contact.email,
      contactPhone: after.settings.contact.phone,
      checkInTime: after.settings.checkInTime,
      checkOutTime: after.settings.checkOutTime,
    });
  }
}
