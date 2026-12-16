// Maps the owner's Supabase tables to the app's booking and website models,
// and persists dashboard edits as row-level changes (RLS decides what is allowed).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type {
  AuditEvent,
  BookingData,
  BookingSettings,
  InventoryBlock,
  L7,
  PaymentRecord,
  PhysicalRoom,
  RatePlan,
  Reservation,
  RoomCategory,
  SeasonalRate,
} from "@/lib/booking/types";
import type { ContentBlock, FAQ, GalleryItem, Settings, StoreData, Currency } from "@/lib/types";
import { emptyBookingData } from "@/lib/booking/seed";
import {
  classifyPersistedMedia,
  normalizeLegacyMediaUrl,
  PLACEHOLDER_CAPTION,
} from "@/lib/legacy-media";

type DB = SupabaseClient<Database>;
type Tables = Database["public"]["Tables"];
type Row<T extends keyof Tables> = Tables[T]["Row"];

const l7 = (v: Json): L7 => ({
  en: "",
  ar: "",
  fr: "",
  de: "",
  it: "",
  es: "",
  ru: "",
  ...(v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {}),
});
const json = (v: unknown) => v as Json;

// ---------- Row mappers ----------
export const toCategory = (r: Row<"room_categories">): RoomCategory => ({
  id: r.id,
  name: l7(r.name),
  description: l7(r.description),
  maxOccupancy: r.max_occupancy,
  beds: r.beds,
  amenities: r.amenities,
  photos: r.photos.map((url) => normalizeLegacyMediaUrl(url)),
  active: r.active,
});
const fromCategory = (c: RoomCategory, sort: number) => ({
  id: c.id,
  name: json(c.name),
  description: json(c.description),
  max_occupancy: c.maxOccupancy,
  beds: c.beds,
  amenities: c.amenities,
  photos: c.photos,
  active: c.active,
  sort_order: sort,
});

export const toRoom = (
  r: Pick<Row<"physical_rooms">, "id" | "category_id" | "label" | "active" | "status"> & {
    notes?: string;
  },
): PhysicalRoom => ({
  id: r.id,
  categoryId: r.category_id,
  label: r.label,
  active: r.active,
  status: r.status as PhysicalRoom["status"] & string,
  ...(r.notes !== undefined ? { notes: r.notes } : {}),
});
const fromRoom = (r: PhysicalRoom) => ({
  id: r.id,
  category_id: r.categoryId,
  label: r.label.trim(),
  active: r.active,
  status: r.status ?? "in_service",
  notes: r.notes ?? "",
});

export const toRate = (r: Row<"rate_plans">): RatePlan => ({
  id: r.id,
  categoryId: r.category_id,
  name: l7(r.name),
  nightlyRateMinor: Number(r.nightly_rate_minor),
  cancellation: r.cancellation as RatePlan["cancellation"],
  payment: r.payment as RatePlan["payment"],
  depositPercent: Number(r.deposit_percent),
  active: r.active,
  minNights: r.min_nights,
  maxNights: r.max_nights,
  seasonalRates: Array.isArray(r.seasonal_rates)
    ? (r.seasonal_rates as unknown as SeasonalRate[])
    : [],
});
const fromRate = (p: RatePlan) => ({
  id: p.id,
  category_id: p.categoryId,
  name: json(p.name),
  nightly_rate_minor: p.nightlyRateMinor,
  cancellation: p.cancellation,
  payment: p.payment,
  deposit_percent: p.depositPercent,
  active: p.active,
  min_nights: p.minNights ?? 1,
  max_nights: p.maxNights ?? 60,
  seasonal_rates: json(p.seasonalRates ?? []),
});

export const toBlock = (b: {
  id: string;
  room_id: string;
  start_date: string;
  end_date: string;
  reason?: string;
}): InventoryBlock => ({
  id: b.id,
  roomId: b.room_id,
  start: b.start_date,
  end: b.end_date,
  reason: b.reason ?? "",
});
const fromBlock = (b: InventoryBlock) => ({
  id: b.id,
  room_id: b.roomId,
  start_date: b.start,
  end_date: b.end,
  reason: b.reason,
});

export const toReservation = (r: Row<"reservations">): Reservation => ({
  id: r.id,
  reference: r.reference,
  categoryId: r.category_id,
  roomId: r.room_id,
  ratePlanId: r.rate_plan_id,
  checkIn: r.check_in,
  checkOut: r.check_out,
  nights: r.nights,
  rooms: r.rooms,
  adults: r.adults,
  children: r.children,
  guest: {
    name: r.guest_name,
    email: r.guest_email,
    phone: r.guest_phone,
    country: r.guest_country,
    arrivalTime: r.guest_arrival_time,
    requests: r.guest_requests,
  },
  ...(r.guest_user_id ? { guestUserId: r.guest_user_id } : {}),
  status: r.status as Reservation["status"],
  price: r.price as unknown as Reservation["price"],
  ratePlanSnapshot: r.rate_plan_snapshot as unknown as Reservation["ratePlanSnapshot"],
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  notes: r.notes,
  assignedTo: r.assigned_to,
  source: r.source === "staff" ? "staff" : "website",
});
/** Only columns staff may change; the database freezes everything else. */
const reservationPatch = (r: Reservation) => ({
  status: r.status,
  room_id: r.roomId,
  notes: r.notes,
  assigned_to: r.assignedTo ?? null,
  guest_name: r.guest.name,
  guest_email: r.guest.email.toLowerCase(),
  guest_phone: r.guest.phone,
  guest_country: r.guest.country,
  guest_arrival_time: r.guest.arrivalTime,
  guest_requests: r.guest.requests,
});

export const toPayment = (p: Row<"payments">): PaymentRecord => ({
  id: p.id,
  reservationId: p.reservation_id,
  kind: p.kind as PaymentRecord["kind"],
  amountMinor: Number(p.amount_minor),
  currency: p.currency,
  status: p.status as PaymentRecord["status"],
  baseAmountMinor: Number(p.base_amount_minor),
  exchangeRate: Number(p.exchange_rate),
  ...(p.original_payment_id ? { originalPaymentId: p.original_payment_id } : {}),
  createdAt: p.created_at,
  method: p.method as PaymentRecord["method"],
  note: p.note,
  recordedBy: p.recorded_by,
});
const fromPayment = (p: PaymentRecord) => ({
  id: p.id,
  reservation_id: p.reservationId,
  kind: p.kind,
  amount_minor: p.amountMinor,
  currency: p.currency,
  status: p.status,
  method: p.method,
  base_amount_minor: p.baseAmountMinor ?? p.amountMinor,
  exchange_rate: p.exchangeRate ?? 1,
  original_payment_id: p.originalPaymentId ?? null,
  note: p.note ?? "",
});

const toAudit = (a: Row<"audit_events">): AuditEvent => ({
  id: a.id,
  at: a.at,
  action: a.action,
  detail: a.detail,
  reservationId: a.reservation_id,
  actor: a.actor,
  data: (a.data && typeof a.data === "object" && !Array.isArray(a.data) ? a.data : {}) as Record<
    string,
    unknown
  >,
});

const toBookingSettings = (s: Row<"booking_settings"> | null): BookingSettings =>
  s
    ? {
        baseCurrency: "EGP",
        taxPercent: Number(s.tax_percent),
        serviceFeeMinor: Number(s.service_fee_minor),
        holdMinutes: s.hold_minutes,
        checkInTime: s.check_in_time,
        checkOutTime: s.check_out_time,
        contactEmail: s.contact_email,
        contactPhone: s.contact_phone,
      }
    : emptyBookingData().settings;
const fromBookingSettings = (s: BookingSettings) => ({
  id: true,
  tax_percent: s.taxPercent,
  service_fee_minor: s.serviceFeeMinor,
  hold_minutes: s.holdMinutes,
  check_in_time: s.checkInTime,
  check_out_time: s.checkOutTime,
  contact_email: s.contactEmail,
  contact_phone: s.contactPhone,
});

const must = <T>(res: { data: T | null; error: { message: string } | null }, what: string): T => {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
};

export interface OccupancyRow {
  category_id: string;
  room_id: string | null;
  check_in: string;
  check_out: string;
  rooms: number;
}
/** Anonymous stand-ins for availability: dates and room counts only, never guest details. */
export function occupancyStubs(rows: OccupancyRow[]): Reservation[] {
  return rows.map((o, i): Reservation => ({
    id: `occupied-${i}`,
    reference: "",
    categoryId: o.category_id,
    roomId: o.room_id,
    ratePlanId: "",
    checkIn: o.check_in,
    checkOut: o.check_out,
    nights: 0,
    rooms: o.rooms,
    adults: 1,
    children: 0,
    guest: { name: "", email: "", phone: "", country: "", arrivalTime: "", requests: "" },
    status: "confirmed",
    price: {
      currency: "EGP",
      nightly: [],
      subtotalMinor: 0,
      taxPercent: 0,
      taxMinor: 0,
      feesMinor: 0,
      totalMinor: 0,
      depositMinor: 0,
      balanceMinor: 0,
    },
    ratePlanSnapshot: { name: l7({}), cancellation: "flexible", payment: "pay_at_property" },
    createdAt: "",
    updatedAt: "",
    notes: "",
  }));
}

/** Loads booking data. Staff receive full records; visitors receive anonymous occupancy only. */
export async function fetchBookingData(db: DB, staff: boolean): Promise<BookingData> {
  const [cats, rooms, rates, settings] = await Promise.all([
    db.from("room_categories").select("*").order("sort_order"),
    staff
      ? db
          .from("physical_rooms")
          .select("id, category_id, label, active, status, notes")
          .order("label")
      : db.from("physical_rooms").select("id, category_id, label, active, status").order("label"),
    db.from("rate_plans").select("*").order("created_at"),
    db.from("booking_settings").select("*").maybeSingle(),
  ]);
  const base: BookingData = {
    ...emptyBookingData(),
    categories: must(cats, "Room types").map(toCategory),
    rooms: must(rooms, "Rooms").map(toRoom),
    ratePlans: must(rates, "Rates").map(toRate),
    settings: toBookingSettings(must(settings, "Booking settings")),
  };
  if (!staff) {
    const { getPublicAvailability } = await import("@/lib/booking/availability.functions");
    const avail = await getPublicAvailability();
    return {
      ...base,
      reservations: occupancyStubs(avail.occupancy),
      blocks: avail.blocks.map(toBlock),
    };
  }
  const [res, pays, blocks, audit] = await Promise.all([
    db.from("reservations").select("*").order("created_at", { ascending: false }).limit(1000),
    db.from("payments").select("*").order("created_at").limit(1000),
    db.from("inventory_blocks").select("*").order("start_date"),
    db.from("audit_events").select("*").order("at", { ascending: false }).limit(300),
  ]);
  return {
    ...base,
    reservations: must(res, "Reservations").map(toReservation),
    payments: must(pays, "Payments").map(toPayment),
    blocks: must(blocks, "Room blocks").map(toBlock),
    audit: must(audit, "History").map(toAudit),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function diff<T extends { id: string }>(before: T[], after: T[]) {
  const old = new Map(before.map((x) => [x.id, x]));
  const next = new Map(after.map((x) => [x.id, x]));
  return {
    upserts: after.filter((x) => !old.has(x.id) || !same(old.get(x.id), x)),
    added: after.filter((x) => !old.has(x.id)),
    changed: after.filter((x) => old.has(x.id) && !same(old.get(x.id), x)),
    removed: before.filter((x) => !next.has(x.id)),
  };
}
export const bookingDiff = diff;

/** Writes every changed row in dependency order. Throws the first database refusal. */
export async function persistBookingDiff(
  db: DB,
  before: BookingData,
  after: BookingData,
): Promise<void> {
  const cats = diff(before.categories, after.categories);
  if (cats.upserts.length)
    must(
      await db
        .from("room_categories")
        .upsert(cats.upserts.map((c) => fromCategory(c, after.categories.indexOf(c)))),
      "Room types",
    );
  const rooms = diff(before.rooms, after.rooms);
  if (rooms.upserts.length)
    must(await db.from("physical_rooms").upsert(rooms.upserts.map(fromRoom)), "Rooms");
  const rates = diff(before.ratePlans, after.ratePlans);
  if (rates.upserts.length)
    must(await db.from("rate_plans").upsert(rates.upserts.map(fromRate)), "Rates");
  const blocks = diff(before.blocks, after.blocks);
  if (blocks.upserts.length)
    must(await db.from("inventory_blocks").upsert(blocks.upserts.map(fromBlock)), "Room blocks");
  if (blocks.removed.length)
    must(
      await db
        .from("inventory_blocks")
        .delete()
        .in(
          "id",
          blocks.removed.map((b) => b.id),
        ),
      "Room blocks",
    );
  const res = diff(before.reservations, after.reservations);
  for (const r of res.changed)
    must(await db.from("reservations").update(reservationPatch(r)).eq("id", r.id), "Reservation");
  const pays = diff(before.payments, after.payments);
  if (pays.added.length)
    must(await db.from("payments").insert(pays.added.map(fromPayment)), "Payment");
  for (const p of pays.changed)
    must(await db.from("payments").update({ status: p.status }).eq("id", p.id), "Payment");
  if (!same(before.settings, after.settings))
    must(
      await db.from("booking_settings").upsert(fromBookingSettings(after.settings)),
      "Booking settings",
    );
  if (rates.removed.length)
    must(
      await db
        .from("rate_plans")
        .delete()
        .in(
          "id",
          rates.removed.map((p) => p.id),
        ),
      "Rates",
    );
  if (rooms.removed.length)
    must(
      await db
        .from("physical_rooms")
        .delete()
        .in(
          "id",
          rooms.removed.map((r) => r.id),
        ),
      "Rooms",
    );
  if (cats.removed.length)
    must(
      await db
        .from("room_categories")
        .delete()
        .in(
          "id",
          cats.removed.map((c) => c.id),
        ),
      "Room types",
    );
}

// ---------- Website content ----------
const toContent = (c: Row<"site_content">): ContentBlock => ({
  id: c.id,
  key: c.key,
  title: l7(c.title),
  body: l7(c.body),
  status: c.status as ContentBlock["status"],
});
const fromContent = (c: ContentBlock, i: number) => ({
  id: c.id,
  key: c.key,
  title: json(c.title),
  body: json(c.body),
  status: c.status,
  sort_order: i,
});
const toFaq = (f: Row<"faqs">): FAQ => ({
  id: f.id,
  question: l7(f.question),
  answer: l7(f.answer),
  status: f.status as FAQ["status"],
});
const fromFaq = (f: FAQ, i: number) => ({
  id: f.id,
  question: json(f.question),
  answer: json(f.answer),
  status: f.status,
  sort_order: i,
});
export const toGallery = (g: Row<"gallery_items">): GalleryItem => {
  const media = classifyPersistedMedia(g.url, g.is_placeholder, g.id);
  const caption = l7(g.caption);
  // Retired listing photographs were imported with a "Hotel photographs"
  // caption; once they resolve to a placeholder that claim must not remain.
  // Any other owner caption is preserved exactly.
  const honestCaption =
    media.isPlaceholder && caption.en === "Hotel photographs"
      ? { ...PLACEHOLDER_CAPTION }
      : caption;
  return {
    id: g.id,
    url: media.url,
    type: g.type as GalleryItem["type"],
    category: g.category,
    caption: honestCaption,
    alt: media.isPlaceholder && g.alt === "Hotel photographs" ? PLACEHOLDER_CAPTION.en : g.alt,
    visible: g.visible,
    order: g.sort_order,
    isPlaceholder: media.isPlaceholder,
  };
};
const fromGallery = (g: GalleryItem) => ({
  id: g.id,
  url: g.url,
  type: g.type,
  category: g.category,
  caption: json(g.caption),
  alt: g.alt,
  visible: g.visible,
  sort_order: g.order,
  is_placeholder: g.isPlaceholder,
});

export function defaultSiteSettings(): Settings {
  return {
    demoRates: { EGP: 1, USD: 0, EUR: 0, GBP: 0 },
    taxPercent: 0,
    depositPercent: 0,
    childrenEnabled: true,
    maxOccupancyPerRoom: 3,
    contact: { phone: "", email: "", address: "", mapUrl: "" },
    checkInTime: "14:00",
    checkOutTime: "12:00",
    cancellationPolicy: l7({}),
  };
}
const toSettings = (s: Row<"site_settings"> | null): Settings => {
  const d = defaultSiteSettings();
  if (!s) return d;
  return {
    ...d,
    demoRates: { ...d.demoRates, ...(s.display_rates as Record<Currency, number>) },
    depositPercent: Number(s.deposit_percent),
    childrenEnabled: s.children_enabled,
    maxOccupancyPerRoom: s.max_occupancy_per_room,
    contact: { ...d.contact, address: s.contact_address, mapUrl: s.contact_map_url },
    cancellationPolicy: l7(s.cancellation_policy),
  };
};
const fromSettings = (s: Settings) => ({
  id: true,
  display_rates: json(s.demoRates),
  deposit_percent: s.depositPercent,
  children_enabled: s.childrenEnabled,
  max_occupancy_per_room: s.maxOccupancyPerRoom,
  contact_address: s.contact.address,
  contact_map_url: s.contact.mapUrl,
  cancellation_policy: json(s.cancellationPolicy),
});

export async function fetchSiteData(db: DB): Promise<StoreData> {
  const [content, faqs, gallery, settings] = await Promise.all([
    db.from("site_content").select("*").order("sort_order"),
    db.from("faqs").select("*").order("sort_order"),
    db.from("gallery_items").select("*").order("sort_order"),
    db.from("site_settings").select("*").maybeSingle(),
  ]);
  return {
    version: 3,
    rooms: [],
    bookings: [],
    content: must(content, "Content").map(toContent),
    faqs: must(faqs, "FAQs").map(toFaq),
    gallery: must(gallery, "Photos").map(toGallery),
    settings: toSettings(must(settings, "Site settings")),
  };
}

export async function persistSiteDiff(db: DB, before: StoreData, after: StoreData): Promise<void> {
  const content = diff(before.content, after.content);
  if (content.upserts.length)
    must(
      await db
        .from("site_content")
        .upsert(content.upserts.map((c) => fromContent(c, after.content.indexOf(c)))),
      "Content",
    );
  if (content.removed.length)
    must(
      await db
        .from("site_content")
        .delete()
        .in(
          "id",
          content.removed.map((c) => c.id),
        ),
      "Content",
    );
  const faqs = diff(before.faqs, after.faqs);
  if (faqs.upserts.length)
    must(
      await db.from("faqs").upsert(faqs.upserts.map((f) => fromFaq(f, after.faqs.indexOf(f)))),
      "FAQs",
    );
  if (faqs.removed.length)
    must(
      await db
        .from("faqs")
        .delete()
        .in(
          "id",
          faqs.removed.map((f) => f.id),
        ),
      "FAQs",
    );
  const gallery = diff(before.gallery, after.gallery);
  if (gallery.upserts.length)
    must(await db.from("gallery_items").upsert(gallery.upserts.map(fromGallery)), "Photos");
  if (gallery.removed.length)
    must(
      await db
        .from("gallery_items")
        .delete()
        .in(
          "id",
          gallery.removed.map((g) => g.id),
        ),
      "Photos",
    );
  const keys: (keyof Settings)[] = [
    "demoRates",
    "depositPercent",
    "childrenEnabled",
    "maxOccupancyPerRoom",
    "cancellationPolicy",
  ];
  if (
    keys.some((k) => !same(before.settings[k], after.settings[k])) ||
    before.settings.contact.address !== after.settings.contact.address ||
    before.settings.contact.mapUrl !== after.settings.contact.mapUrl
  )
    must(await db.from("site_settings").upsert(fromSettings(after.settings)), "Site settings");
}

/** Turns database refusals into short, translatable reasons. */
export function backendErrorKey(error: unknown): string {
  const m = error instanceof Error ? error.message : String(error);
  for (const k of [
    "invalid_status_transition",
    "refund_exceeds_payment",
    "invalid_refund_source",
    "payment_immutable",
    "gateway_only",
    "room_category_mismatch",
    "room_blocked",
    "overlapping_seasons",
    "invalid_seasons",
    "physical_rooms_label_unique",
    "rate_plans_nights_order",
    "reservations_no_double_room",
    "assignee_not_staff",
    "last_admin",
    "violates foreign key",
    "row-level security",
  ])
    if (m.includes(k)) return k;
  return "unknown";
}
