import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader, setResponseHeader } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/lib/backend/auth-middleware";
import {
  lookupSchema,
  mapReservationError,
  RATE_LIMITS,
  reservationRequestSchema,
  type ReservationErrorCode,
} from "./reservation-rules";
import type { GuestBookingView } from "./guest-view";

type Result<T> = { ok: true; value: T } | { ok: false; error: ReservationErrorCode };

async function admin() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

async function sha256(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

function clientIp() {
  return (
    getRequestHeader("cf-connecting-ip") ??
    getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

async function allow(bucket: string, rule: { limit: number; windowSeconds: number }) {
  const db = await admin();
  const { data, error } = await db.rpc("consume_rate_limit", {
    p_bucket: await sha256(bucket),
    p_limit: rule.limit,
    p_window_seconds: rule.windowSeconds,
  });
  if (error) {
    console.error("Rate limiter unavailable", error.message);
    return false;
  }
  return data === true;
}

/** Fail-closed CAPTCHA: without Turnstile keys, public submissions are refused. */
async function captchaError(
  token: string | undefined,
  action: string,
): Promise<ReservationErrorCode | null> {
  const { verifyCaptcha } = await import("@/lib/backend/captcha.server");
  const result = await verifyCaptcha(token, clientIp(), action);
  if (result === "ok") return null;
  if (result === "not_configured" || result === "unavailable") {
    console.error("CAPTCHA unavailable:", result);
    return "captcha_unavailable";
  }
  return "captcha";
}

/** Sends queued emails without letting provider problems affect the booking response. */
async function flushEmails() {
  try {
    const { processEmailOutbox, siteOrigin } = await import("@/lib/backend/email.server");
    const { getRequestUrl } = await import("@tanstack/react-start/server");
    await processEmailOutbox(siteOrigin(getRequestUrl().href), 5);
  } catch (e) {
    console.error("Email outbox processing failed", e instanceof Error ? e.message : e);
  }
}

async function optionalUserId(): Promise<string | null> {
  const header = getRequestHeader("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice(7);
  if (token.split(".").length !== 3) return null;
  const { data, error } = await (await admin()).auth.getUser(token);
  return error ? null : (data.user?.id ?? null);
}

/** Public booking request: validated, priced and availability-checked on the server only. */
export const createReservation = createServerFn({ method: "POST" })
  .validator((input: unknown) => reservationRequestSchema.parse(input))
  .handler(async ({ data }): Promise<Result<{ reference: string; email: string }>> => {
    setResponseHeader("Cache-Control", "no-store");
    if (data.website) return { ok: false, error: "invalid" };
    if (
      !(await allow(`create:ip:${clientIp()}`, RATE_LIMITS.createPerIp)) ||
      !(await allow(`create:email:${data.guest.email}`, RATE_LIMITS.createPerEmail))
    )
      return { ok: false, error: "rate_limited" };
    const captcha = await captchaError(data.captchaToken, "booking");
    if (captcha) return { ok: false, error: captcha };
    const db = await admin();
    const { priceStay } = await import("@/lib/backend/pricing.server");
    const priced = await priceStay(db, data);
    if (!priced.ok) return { ok: false, error: mapReservationError(priced.error) };
    const userId = await optionalUserId();
    const { data: rows, error } = await db.rpc("create_public_reservation", {
      p: {
        client_request_id: data.clientRequestId,
        category_id: data.categoryId,
        rate_plan_id: data.ratePlanId,
        check_in: data.checkIn,
        check_out: data.checkOut,
        rooms: data.rooms,
        adults: data.adults,
        children: data.children,
        guest_name: data.guest.name,
        guest_email: data.guest.email,
        guest_phone: data.guest.phone,
        guest_country: data.guest.country,
        guest_arrival_time: data.guest.arrivalTime,
        guest_requests: data.guest.requests,
        guest_user_id: userId ?? "",
        price: priced.price,
      } as never,
    });
    if (error) {
      // A concurrent duplicate submission resolves to the reservation that won.
      if (error.message.includes("client_request_id")) {
        const again = await db
          .from("reservations")
          .select("reference, guest_email")
          .eq("client_request_id", data.clientRequestId)
          .maybeSingle();
        if (again.data)
          return {
            ok: true,
            value: { reference: again.data.reference, email: again.data.guest_email },
          };
      }
      const code = mapReservationError(error.message);
      if (code === "server") console.error("Reservation failed", error.message);
      return { ok: false, error: code };
    }
    const row = rows?.[0];
    if (!row) return { ok: false, error: "server" };
    if (row.out_created) await flushEmails();
    return { ok: true, value: { reference: row.out_reference, email: data.guest.email } };
  });

async function loadGuestView(
  filter: { reference: string; email: string } | { userId: string; verifiedEmail: string | null },
): Promise<GuestBookingView[]> {
  const db = await admin();
  const base = () =>
    db.from("reservations").select("*").order("check_in", { ascending: false }).limit(200);
  const queries =
    "userId" in filter
      ? // Account bookings: made while signed in, or made by staff (phone, walk-in) under the account's verified email.
        [
          base().eq("guest_user_id", filter.userId),
          ...(filter.verifiedEmail ? [base().eq("guest_email", filter.verifiedEmail)] : []),
        ]
      : [base().eq("reference", filter.reference).eq("guest_email", filter.email)];
  const results = await Promise.all(queries);
  if (results.some((r) => r.error)) throw new Error("Bookings unavailable");
  const rows = [
    ...new Map(results.flatMap((r) => r.data ?? []).map((r) => [r.id, r])).values(),
  ].sort((a, b) => b.check_in.localeCompare(a.check_in));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const [pays, cats] = await Promise.all([
    db.from("payments").select("*").in("reservation_id", ids),
    db
      .from("room_categories")
      .select("id, name, photos")
      .in("id", [...new Set(rows.map((r) => r.category_id))]),
  ]);
  const { toPayment, toReservation } = await import("@/lib/backend/booking-repo");
  const { guestView } = await import("./guest-view");
  return rows.map((r) =>
    guestView(
      toReservation(r),
      (pays.data ?? []).filter((p) => p.reservation_id === r.id).map(toPayment),
      (cats.data ?? []).find((c) => c.id === r.category_id) ?? null,
    ),
  );
}

/** Reference + email lookup. Returns only guest-safe fields (no internal notes or staff data). */
export const lookupReservation = createServerFn({ method: "POST" })
  .validator((input: unknown) => lookupSchema.parse(input))
  .handler(async ({ data }): Promise<Result<GuestBookingView>> => {
    setResponseHeader("Cache-Control", "no-store");
    if (!(await allow(`lookup:ip:${clientIp()}`, RATE_LIMITS.lookupPerIp)))
      return { ok: false, error: "rate_limited" };
    const [view] = await loadGuestView(data);
    return view ? { ok: true, value: view } : { ok: false, error: "invalid" };
  });

/** Guest self-service cancellation for flexible bookings before arrival. */
export const cancelReservation = createServerFn({ method: "POST" })
  .validator((input: unknown) => lookupSchema.parse(input))
  .handler(async ({ data }): Promise<Result<GuestBookingView>> => {
    setResponseHeader("Cache-Control", "no-store");
    if (!(await allow(`lookup:ip:${clientIp()}`, RATE_LIMITS.lookupPerIp)))
      return { ok: false, error: "rate_limited" };
    const { error } = await (
      await admin()
    ).rpc("guest_cancel_reservation", { p_reference: data.reference, p_email: data.email });
    if (error) return { ok: false, error: "invalid" };
    await flushEmails();
    const [view] = await loadGuestView(data);
    return view ? { ok: true, value: view } : { ok: false, error: "invalid" };
  });

/** Bookings for this guest account: made while signed in, or under its verified email address. */
export const listMyReservations = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    setResponseHeader("Cache-Control", "no-store");
    const { data } = await (await admin()).auth.admin.getUserById(context.userId);
    const user = data.user;
    const verifiedEmail =
      user?.email && user.email_confirmed_at ? user.email.trim().toLowerCase() : null;
    return loadGuestView({ userId: context.userId, verifiedEmail });
  });
