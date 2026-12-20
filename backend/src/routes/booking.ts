import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  BookingError,
  PUBLIC_AVAILABILITY_MAX_NIGHTS,
  availableRoomsForStay,
  createHold,
  createReservation,
  findHoldReplay,
  findReservationReplay,
  previewGuestDateChange,
  requestGuestReservationChange,
  isIsoDate,
  lookupGuestReservation,
  nightsBetween,
  publicAvailability,
  quoteStay,
  releaseHold,
  rescheduleReservation,
  updateReservationGuestDetails,
  type CreateReservationInput,
  type StayInput,
} from "../booking.js";
import {
  clientIp,
  consumeRateLimit,
  deny,
  hashToken,
  requireStaff,
  requireVerified,
} from "../identity.js";
import { verifyManageToken } from "../manage-link.js";
import { isTestMarkedName } from "../public-inventory.js";
import type { GuestProof } from "../booking.js";
import type { RouteContext } from "./context.js";
import { PUBLIC_CATEGORY_LIMIT } from "./public.js";
import { denyValidation, fieldDetail } from "../validation.js";
import { isValidPhone, normalizePhone } from "../phone.js";

/**
 * Booking API boundary. Public creation mirrors the previous server rules:
 * honeypot, per-IP/per-email rate limits, fail-closed single-use captcha
 * (a valid hold token replaces the second captcha at conversion), server
 * pricing and locked availability only. Client-supplied price, status,
 * source, or room assignment on the public route is rejected by strict
 * schemas. Staff creation requires a verified staff/admin session and is
 * rechecked inside the creation transaction.
 */

// Limits carried from the previous reservation-rules module.
const RATE_LIMITS = {
  createPerIp: { limit: 5, windowSeconds: 600 },
  createPerEmail: { limit: 3, windowSeconds: 3600 },
  lookupPerIp: { limit: 30, windowSeconds: 600 },
  // Phone last-4 has only 10k combinations once a reference is known, so
  // that proof gets a tight per-reference budget on top of the per-IP one:
  // 5 tries an hour makes brute force take months, while a guest who
  // mistypes still gets several attempts.
  lookupPhonePerReference: { limit: 5, windowSeconds: 3600 },
} as const;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// Public booking links and API calls share one limit set with the website:
// 30 adults, 10 children, 30 guests in total, 10 rooms. Staff manual
// bookings keep their wider operational limits below.
const publicStayFields = {
  categoryId: z.string().min(1).max(120),
  ratePlanId: z.string().min(1).max(120),
  checkIn: isoDate,
  checkOut: isoDate,
  rooms: z.number().int().min(1).max(10),
  adults: z.number().int().min(1).max(30),
  children: z.number().int().min(0).max(10),
  paymentChoice: z.enum(["deposit", "full"]).optional(),
};

function refinePublicGuestTotal(
  value: { adults: number; children: number },
  ctx: z.RefinementCtx,
): void {
  if (value.adults + value.children > 30) {
    ctx.addIssue({
      code: "custom",
      path: ["children"],
      message: "adults and children must total 30 or fewer",
    });
  }
}

const publicStaySchema = z.object(publicStayFields).strict().superRefine(refinePublicGuestTotal);

const staffStaySchema = z
  .object({
    ...publicStayFields,
    adults: z.number().int().min(1).max(60),
    children: z.number().int().min(0).max(60),
  })
  .strict();

const guestFields = {
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z
    .string()
    .trim()
    .max(30)
    .refine((value) => isValidPhone(value), "Enter a valid phone number.")
    .default(""),
  country: z.string().trim().max(80).default(""),
  nationality: z.string().trim().max(80).default(""),
  arrivalTime: z
    .string()
    .trim()
    .regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/)
    .default(""),
  requests: z.string().trim().max(1000).default(""),
};

/** Stored guest phones are E.164 whenever the supplied form allows it. */
function withNormalizedPhone<T extends { phone: string; country: string }>(guest: T): T {
  return { ...guest, phone: normalizePhone(guest.phone, guest.country) ?? guest.phone };
}

const guestSchema = z.object(guestFields).strict().transform(withNormalizedPhone);

const holdSchema = z
  .object({
    ...publicStayFields,
    clientRequestId: z.string().uuid(),
    guestEmail: z.string().trim().toLowerCase().email().max(254),
    captchaToken: z.string().min(1).max(4096).optional(),
    website: z.string().max(0).optional().default(""),
  })
  .strict()
  .superRefine(refinePublicGuestTotal);

const publicReservationSchema = z
  .object({
    ...publicStayFields,
    clientRequestId: z.string().uuid(),
    guest: guestSchema,
    language: z.string().trim().max(12).default("en"),
    holdId: z.string().uuid().optional(),
    holdToken: z.string().min(1).max(512).optional(),
    captchaToken: z.string().min(1).max(4096).optional(),
    website: z.string().max(0).optional().default(""),
  })
  .strict()
  .superRefine(refinePublicGuestTotal);

const staffGuestSchema = z
  .object({
    ...guestFields,
    email: z.union([z.literal(""), z.string().trim().toLowerCase().email().max(254)]).default(""),
  })
  .strict()
  .transform(withNormalizedPhone);

const staffReservationSchema = staffStaySchema
  .extend({
    clientRequestId: z.string().uuid(),
    guest: staffGuestSchema,
    roomId: z.string().min(1).max(120).optional(),
    status: z.enum(["pending", "confirmed"]).default("confirmed"),
    sourceChannel: z
      .enum([
        "phone",
        "walk_in",
        "email",
        "messenger",
        "whatsapp",
        "instagram",
        "booking_com",
        "expedia",
        "other",
      ])
      .default("other"),
    externalReference: z.string().trim().max(120).default(""),
    commissionMinor: z.number().int().min(0).max(1_000_000_000_000).default(0),
    commissionPercent: z.number().min(0).max(100).nullable().default(null),
    manualTotalMinor: z.number().int().positive().max(1_000_000_000_000).nullable().default(null),
    calendarColor: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/)
      .nullable()
      .default(null),
    collectionMethod: z
      .enum(["property", "platform", "virtual_card", "bank_transfer"])
      .default("property"),
    initialPayment: z
      .object({
        amountMinor: z.number().int().positive().max(1_000_000_000_000),
        method: z.enum(["cash", "card_terminal", "bank_transfer", "other"]).default("cash"),
        note: z.string().trim().max(500).default(""),
      })
      .strict()
      .nullable()
      .default(null),
    notes: z.string().trim().max(2000).default(""),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      ["booking_com", "expedia"].includes(value.sourceChannel) &&
      !value.externalReference.trim()
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["externalReference"],
        message: "external reference is required for OTA bookings",
      });
    }
    if (!value.guest.email && !value.guest.phone && !value.externalReference.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["guest", "phone"],
        message: "phone, email, or an external reference is required",
      });
    }
  });

const rescheduleSchema = z
  .object({
    checkIn: isoDate,
    checkOut: isoDate,
    // Legacy preview/apply split: confirm=false reprices and reports
    // availability without writing; omitted means apply.
    confirm: z.boolean().default(true),
  })
  .strict();

// Explicit partial guest schema: guestSchema.partial() would still apply
// the creation defaults and silently blank omitted fields on a patch.
const guestDetailsSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    phone: z
      .string()
      .trim()
      .max(30)
      .refine((value) => isValidPhone(value), "Enter a valid phone number.")
      .optional(),
    country: z.string().trim().max(80).optional(),
    arrivalTime: z
      .string()
      .trim()
      .regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/)
      .optional(),
    requests: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, "at least one guest field is required")
  .transform((value) =>
    value.phone === undefined
      ? value
      : { ...value, phone: normalizePhone(value.phone, value.country) ?? value.phone },
  );

const referenceSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^SP-[A-Z0-9]{6}$/);

// Exactly one proof per request: booking email, phone last-4 (lookup
// only), or the signed token from the confirmation email link.
const lookupSchema = z
  .object({
    reference: referenceSchema,
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    phoneLast4: z
      .string()
      .trim()
      .regex(/^\d{4}$/)
      .optional(),
    token: z.string().trim().max(128).optional(),
  })
  .strict()
  .refine(
    (value) =>
      [value.email, value.phoneLast4, value.token].filter((proof) => proof !== undefined).length ===
      1,
    "exactly one of email, phoneLast4, or token is required",
  );

// Change requests act on the booking, so phone last-4 never qualifies.
const cancelSchema = z
  .object({
    reference: referenceSchema,
    email: z.string().trim().toLowerCase().email().max(254).optional(),
    token: z.string().trim().max(128).optional(),
  })
  .strict()
  .refine(
    (value) => [value.email, value.token].filter((proof) => proof !== undefined).length === 1,
    "exactly one of email or token is required",
  );

const changeRequestSchema = cancelSchema.extend({ clientRequestId: z.string().uuid() }).strict();

const dateChangeSchema = cancelSchema.extend({ checkIn: isoDate, checkOut: isoDate }).strict();

const dateChangeRequestSchema = dateChangeSchema
  .extend({ clientRequestId: z.string().uuid() })
  .strict();

/**
 * Resolve the presented proof, verifying the signed link here so the
 * domain layer only sees proofs it can check against the row. A bad or
 * expired token resolves to null and the caller answers the same generic
 * 404 as a wrong email, so the response never says which part failed.
 */
function resolveProof(
  ctx: RouteContext,
  input: {
    reference: string;
    email?: string | undefined;
    phoneLast4?: string | undefined;
    token?: string | undefined;
  },
): GuestProof | null {
  if (input.email !== undefined) return { kind: "email", email: input.email };
  if (input.phoneLast4 !== undefined) return { kind: "phone", phoneLast4: input.phoneLast4 };
  if (
    input.token !== undefined &&
    verifyManageToken(ctx.config.authSecret, input.reference, input.token)
  ) {
    return { kind: "signed_link" };
  }
  return null;
}

function sendBookingError(reply: FastifyReply, error: unknown): FastifyReply {
  if (error instanceof BookingError) return deny(reply, error.status, error.code);
  throw error;
}

async function checkCreateRateLimits(
  ctx: RouteContext,
  bucket: string,
  ip: string,
  email: string,
): Promise<boolean> {
  const perIp = await consumeRateLimit(
    ctx.pool,
    `${bucket}:ip:${ip}`,
    RATE_LIMITS.createPerIp.limit,
    RATE_LIMITS.createPerIp.windowSeconds,
  );
  if (!perIp) return false;
  return consumeRateLimit(
    ctx.pool,
    `${bucket}:email:${email}`,
    RATE_LIMITS.createPerEmail.limit,
    RATE_LIMITS.createPerEmail.windowSeconds,
  );
}

/**
 * Fail-closed, single-use captcha: no verifier configured means public
 * submissions are refused (503), and a verified token hash can be consumed
 * only once across holds and reservations (used_captcha_tokens).
 */
async function consumeCaptcha(
  ctx: RouteContext,
  token: string | undefined,
  ip: string,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!ctx.captchaVerifier) return { ok: false, status: 503, error: "captcha_not_configured" };
  if (!token) return { ok: false, status: 400, error: "captcha_required" };
  const verified = await ctx.captchaVerifier(token, ip).catch(() => false);
  if (!verified) return { ok: false, status: 403, error: "captcha_failed" };
  // The official dummy token is fixed by design. In explicit staging test
  // mode it has already passed real Cloudflare siteverify; do not burn it
  // into the single-use store or every later U15A attempt would fail.
  if (ctx.captchaTestMode) return { ok: true };
  const consumed = await ctx.pool.query(
    `INSERT INTO used_captcha_tokens (token_hash) VALUES ($1)
     ON CONFLICT (token_hash) DO NOTHING RETURNING token_hash`,
    [hashToken(token)],
  );
  if (!consumed.rowCount) return { ok: false, status: 403, error: "captcha_reused" };
  return { ok: true };
}

export function registerBookingRoutes(app: FastifyInstance, ctx: RouteContext): void {
  // Server quote + sellable count for one stay. No guest data, no writes.
  app.post("/api/public/quote", async (req, reply) => {
    const parsed = publicStaySchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_quote_request", parsed.error);
    try {
      const stay: StayInput = parsed.data;
      const quoted = await quoteStay(ctx.pool, stay, { publicOnly: true });
      const availableRooms = await availableRoomsForStay(
        ctx.pool,
        stay.categoryId,
        stay.checkIn,
        stay.checkOut,
      );
      return {
        price: quoted.price,
        nights: nightsBetween(stay.checkIn, stay.checkOut),
        availableRooms,
        canBook: availableRooms >= stay.rooms,
        holdMinutes: quoted.settings.hold_minutes,
        checkInTime: quoted.settings.check_in_time,
        checkOutTime: quoted.settings.check_out_time,
      };
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  // Calendar availability: per-night counts per active category in one
  // set-based query, range-capped at PUBLIC_AVAILABILITY_MAX_NIGHTS (the
  // 365-night visitor horizon plus one). Per-IP rate limited (generous:
  // page loads plus the 60s occupancy refresh) now that clientIp resolves
  // the real visitor through the trusted Traefik/web hop; cost is also
  // bounded by the night cap and the public category cap.
  app.get("/api/public/availability", async (req, reply) => {
    const allowed = await consumeRateLimit(ctx.pool, `availability:${clientIp(req)}`, 120, 60);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const query = req.query as { from?: string; to?: string; categoryId?: string };
    const from = query.from ?? "";
    const to = query.to ?? "";
    const rangeTooLong =
      isIsoDate(from) &&
      isIsoDate(to) &&
      to > from &&
      nightsBetween(from, to) > PUBLIC_AVAILABILITY_MAX_NIGHTS;
    if (!isIsoDate(from) || !isIsoDate(to) || to <= from || rangeTooLong) {
      const fields = [
        ...(!isIsoDate(from) ? fieldDetail("from", "invalid_date") : []),
        ...(!isIsoDate(to) ? fieldDetail("to", "invalid_date") : []),
        ...(isIsoDate(from) && isIsoDate(to) && to <= from
          ? fieldDetail("to", "must_be_after_from")
          : []),
        ...(rangeTooLong ? fieldDetail("to", "range_too_long") : []),
      ];
      return deny(reply, 400, "invalid_availability_range", fields);
    }
    const availability = await publicAvailability(
      ctx.pool,
      from,
      to,
      query.categoryId ?? null,
      PUBLIC_CATEGORY_LIMIT,
    );
    // Same server-side test filter as /public/rooms: availability for a
    // test-marked category never reaches a visitor.
    const names = await ctx.pool.query<{ id: string; name: unknown }>(
      `SELECT id, name FROM room_categories WHERE active = true AND archived = false`,
    );
    const testCategoryIds = new Set(
      names.rows.filter((row) => isTestMarkedName(row.name)).map((row) => row.id),
    );
    return {
      from,
      to,
      availability: availability.filter((entry) => !testCategoryIds.has(entry.categoryId)),
    };
  });

  app.post("/api/public/holds", async (req, reply) => {
    const parsed = holdSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_hold_request", parsed.error);
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    if (parsed.data.guestEmail !== identity.email.toLowerCase()) {
      return deny(
        reply,
        403,
        "account_email_mismatch",
        fieldDetail("guestEmail", "account_email_mismatch"),
      );
    }
    const input = {
      categoryId: parsed.data.categoryId,
      ratePlanId: parsed.data.ratePlanId,
      checkIn: parsed.data.checkIn,
      checkOut: parsed.data.checkOut,
      rooms: parsed.data.rooms,
      adults: parsed.data.adults,
      children: parsed.data.children,
      paymentChoice: parsed.data.paymentChoice,
      clientRequestId: parsed.data.clientRequestId,
      guestEmail: parsed.data.guestEmail,
      guestUserId: identity.userId,
    };
    try {
      // Idempotent replay first: a retry must not burn rate limit or captcha.
      const replay = await findHoldReplay(ctx.pool, ctx.config.authSecret, input);
      if (replay) return reply.code(200).send({ ...replay, replay: true });
      if (!(await checkCreateRateLimits(ctx, "hold", clientIp(req), input.guestEmail))) {
        return deny(reply, 429, "rate_limited");
      }
      const captcha = await consumeCaptcha(ctx, parsed.data.captchaToken, clientIp(req));
      if (!captcha.ok) return deny(reply, captcha.status, captcha.error);
      const hold = await createHold(ctx.pool, ctx.config.authSecret, input);
      return reply.code(hold.created ? 201 : 200).send({ ...hold, replay: !hold.created });
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  app.post("/api/public/holds/:id/release", async (req, reply) => {
    const { id } = req.params as { id: string };
    if (!z.string().uuid().safeParse(id).success)
      return deny(reply, 400, "invalid_hold_id", fieldDetail("id", "invalid_uuid"));
    const body = req.body as { holdToken?: unknown } | null;
    const token = typeof body?.holdToken === "string" ? body.holdToken : "";
    try {
      return await releaseHold(ctx.pool, id, token);
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  app.post("/api/public/reservations", async (req, reply) => {
    const parsed = publicReservationSchema.safeParse(req.body);
    if (!parsed.success)
      return denyValidation(reply, 400, "invalid_reservation_request", parsed.error);
    if ((parsed.data.holdId === undefined) !== (parsed.data.holdToken === undefined)) {
      return deny(
        reply,
        400,
        "hold_id_and_token_required_together",
        fieldDetail(parsed.data.holdId === undefined ? "holdId" : "holdToken", "required_together"),
      );
    }
    const identity = await requireVerified(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    if (parsed.data.guest.email !== identity.email.toLowerCase()) {
      return deny(
        reply,
        403,
        "account_email_mismatch",
        fieldDetail("guest.email", "account_email_mismatch"),
      );
    }
    const input: CreateReservationInput = {
      categoryId: parsed.data.categoryId,
      ratePlanId: parsed.data.ratePlanId,
      checkIn: parsed.data.checkIn,
      checkOut: parsed.data.checkOut,
      rooms: parsed.data.rooms,
      adults: parsed.data.adults,
      children: parsed.data.children,
      paymentChoice: parsed.data.paymentChoice,
      clientRequestId: parsed.data.clientRequestId,
      guest: parsed.data.guest,
      language: parsed.data.language,
      source: "website",
      status: "pending",
      roomId: null,
      notes: "",
      // Ownership comes from the server session only, never from the payload
      // or from matching the guest email to an account.
      guestUserId: identity.userId,
      actorId: null,
      holdId: parsed.data.holdId ?? null,
      holdToken: parsed.data.holdToken ?? null,
    };
    try {
      const replay = await findReservationReplay(ctx.pool, input);
      if (replay) return reply.code(200).send({ ...replay, replay: true });
      if (!(await checkCreateRateLimits(ctx, "create", clientIp(req), input.guest.email))) {
        return deny(reply, 429, "rate_limited");
      }
      // A valid hold already passed captcha at hold creation; direct
      // creation must pass it here.
      if (!input.holdId) {
        const captcha = await consumeCaptcha(ctx, parsed.data.captchaToken, clientIp(req));
        if (!captcha.ok) return deny(reply, captcha.status, captcha.error);
      }
      const reservation = await createReservation(ctx.pool, input);
      return reply
        .code(reservation.created ? 201 : 200)
        .send({ ...reservation, replay: !reservation.created });
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  app.post("/api/public/reservations/lookup", async (req, reply) => {
    const parsed = lookupSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_lookup_request", parsed.error);
    const allowed = await consumeRateLimit(
      ctx.pool,
      `lookup:ip:${clientIp(req)}`,
      RATE_LIMITS.lookupPerIp.limit,
      RATE_LIMITS.lookupPerIp.windowSeconds,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    if (parsed.data.phoneLast4 !== undefined) {
      const phoneAllowed = await consumeRateLimit(
        ctx.pool,
        `lookup-phone:ref:${parsed.data.reference}`,
        RATE_LIMITS.lookupPhonePerReference.limit,
        RATE_LIMITS.lookupPhonePerReference.windowSeconds,
      );
      if (!phoneAllowed) return deny(reply, 429, "rate_limited");
    }
    const proof = resolveProof(ctx, parsed.data);
    if (!proof) return deny(reply, 404, "reservation_not_found");
    try {
      return await lookupGuestReservation(ctx.pool, parsed.data.reference, proof);
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  // Guest change requests: asking management, never acting directly.
  // The reservation is untouched until staff/admin decide in the
  // dashboard; no fee or policy is stated or recorded by these routes.
  const changeProof = async (
    req: FastifyRequest,
    reply: FastifyReply,
    parsed: { reference: string; email?: string | undefined; token?: string | undefined },
  ) => {
    const allowed = await consumeRateLimit(
      ctx.pool,
      `lookup:ip:${clientIp(req)}`,
      RATE_LIMITS.lookupPerIp.limit,
      RATE_LIMITS.lookupPerIp.windowSeconds,
    );
    if (!allowed) {
      deny(reply, 429, "rate_limited");
      return null;
    }
    const proof = resolveProof(ctx, parsed);
    if (!proof || proof.kind === "phone") {
      deny(reply, 404, "reservation_not_found");
      return null;
    }
    return proof;
  };

  app.post("/api/public/reservations/cancellation-request", async (req, reply) => {
    const parsed = changeRequestSchema.safeParse(req.body);
    if (!parsed.success)
      return denyValidation(reply, 400, "invalid_cancellation_request", parsed.error);
    const proof = await changeProof(req, reply, parsed.data);
    if (!proof) return;
    try {
      const result = await requestGuestReservationChange(ctx.pool, {
        reference: parsed.data.reference,
        proof,
        kind: "cancellation",
        clientRequestId: parsed.data.clientRequestId,
      });
      return reply.code(result.replay ? 200 : 201).send(result);
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  app.post("/api/public/reservations/date-change-preview", async (req, reply) => {
    const parsed = dateChangeSchema.safeParse(req.body);
    if (!parsed.success)
      return denyValidation(reply, 400, "invalid_date_change_request", parsed.error);
    const proof = await changeProof(req, reply, parsed.data);
    if (!proof) return;
    try {
      return await previewGuestDateChange(
        ctx.pool,
        parsed.data.reference,
        proof,
        parsed.data.checkIn,
        parsed.data.checkOut,
      );
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  app.post("/api/public/reservations/date-change-request", async (req, reply) => {
    const parsed = dateChangeRequestSchema.safeParse(req.body);
    if (!parsed.success)
      return denyValidation(reply, 400, "invalid_date_change_request", parsed.error);
    const proof = await changeProof(req, reply, parsed.data);
    if (!proof) return;
    try {
      const result = await requestGuestReservationChange(ctx.pool, {
        reference: parsed.data.reference,
        proof,
        kind: "date_change",
        clientRequestId: parsed.data.clientRequestId,
        checkIn: parsed.data.checkIn,
        checkOut: parsed.data.checkOut,
      });
      return reply.code(result.replay ? 200 : 201).send(result);
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  // Staff-created offline booking (Messenger, WhatsApp, walk-in, phone,
  // email, Booking.com, Expedia): same pricing, exact-room inventory and
  // payment ledger as the website, so channel bookings remove the same
  // nights from sale and cannot double-book a room.
  app.post("/api/admin/reservations", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = staffReservationSchema.safeParse(req.body);
    if (!parsed.success)
      return denyValidation(reply, 400, "invalid_reservation_request", parsed.error);
    const allowed = await consumeRateLimit(ctx.pool, `staff-create:${identity.userId}`, 60, 600);
    if (!allowed) return deny(reply, 429, "rate_limited");
    const input: CreateReservationInput = {
      categoryId: parsed.data.categoryId,
      ratePlanId: parsed.data.ratePlanId,
      checkIn: parsed.data.checkIn,
      checkOut: parsed.data.checkOut,
      rooms: parsed.data.rooms,
      adults: parsed.data.adults,
      children: parsed.data.children,
      paymentChoice: parsed.data.paymentChoice,
      clientRequestId: parsed.data.clientRequestId,
      guest: parsed.data.guest,
      source: "staff",
      sourceChannel: parsed.data.sourceChannel,
      externalReference: parsed.data.externalReference || null,
      commissionMinor: parsed.data.commissionMinor,
      commissionPercent: parsed.data.commissionPercent,
      manualTotalMinor: parsed.data.manualTotalMinor,
      calendarColor: parsed.data.calendarColor,
      collectionMethod: parsed.data.collectionMethod,
      initialPayment: parsed.data.initialPayment,
      status: parsed.data.status,
      roomId: parsed.data.roomId ?? null,
      notes: parsed.data.notes,
      guestUserId: null,
      actorId: identity.userId,
      holdId: null,
      holdToken: null,
    };
    try {
      const reservation = await createReservation(ctx.pool, input);
      return reply
        .code(reservation.created ? 201 : 200)
        .send({ ...reservation, replay: !reservation.created });
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  // Staff may preview a reschedule (read-only repricing/availability).
  // Applying dates edits customer-supplied data, so confirm=true is an
  // admin-only exception. Price, status, category, and room assignment are
  // never client-supplied.
  app.patch("/api/admin/reservations/:id/reschedule", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const parsed = rescheduleSchema.safeParse(req.body);
    if (!parsed.success)
      return denyValidation(reply, 400, "invalid_reschedule_request", parsed.error);
    if (parsed.data.confirm && !identity.roles.includes("admin")) {
      return deny(reply, 403, "customer_data_admin_only");
    }
    const allowed = await consumeRateLimit(
      ctx.pool,
      `reservation-reschedule:${identity.userId}`,
      60,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const { id } = req.params as { id: string };
    try {
      return await rescheduleReservation(ctx.pool, {
        reservationId: id,
        actorId: identity.userId,
        checkIn: parsed.data.checkIn,
        checkOut: parsed.data.checkOut,
        confirm: parsed.data.confirm,
      });
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });

  // Guest details are customer-supplied and read-only for staff. Only an
  // admin may correct them; the correction is explicitly audited and
  // account ownership never follows an email change.
  app.patch("/api/admin/reservations/:id/guest-details", async (req, reply) => {
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    if (!identity.roles.includes("admin")) {
      return deny(reply, 403, "customer_data_admin_only");
    }
    const parsed = guestDetailsSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_guest_details", parsed.error);
    const allowed = await consumeRateLimit(
      ctx.pool,
      `admin-guest-edit:${identity.userId}`,
      60,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const { id } = req.params as { id: string };
    try {
      return await updateReservationGuestDetails(ctx.pool, {
        reservationId: id,
        actorId: identity.userId,
        guest: parsed.data,
      });
    } catch (error) {
      return sendBookingError(reply, error);
    }
  });
}
