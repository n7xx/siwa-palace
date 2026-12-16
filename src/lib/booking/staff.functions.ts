import { createServerFn } from "@tanstack/react-start";
import { getRequestUrl, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/lib/backend/auth-middleware";
import { mapReservationError, type ReservationErrorCode } from "./reservation-rules";
import type { PriceBreakdown } from "./types";

type Result<T> = { ok: true; value: T } | { ok: false; error: ReservationErrorCode | "forbidden" };
type Ctx = {
  supabase: {
    from: (t: "user_roles") => {
      select: (c: string) => {
        eq: (k: string, v: string) => PromiseLike<{ data: { role: string }[] | null }>;
      };
    };
  };
  userId: string;
};

/** Role read through the caller's own session (RLS: users read their own roles). */
async function callerRole(context: Ctx): Promise<"admin" | "staff" | null> {
  const { data } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId);
  const roles = (data ?? []).map((r) => r.role);
  return roles.includes("admin") ? "admin" : roles.includes("staff") ? "staff" : null;
}

async function flush(limit = 10) {
  try {
    const { processEmailOutbox, siteOrigin } = await import("@/lib/backend/email.server");
    return await processEmailOutbox(siteOrigin(getRequestUrl().href), limit);
  } catch (e) {
    console.error("Email outbox processing failed", e instanceof Error ? e.message : e);
    return null;
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const manualSchema = z.object({
  clientRequestId: z.string().uuid(),
  categoryId: z.string().min(1).max(100),
  ratePlanId: z.string().min(1).max(100),
  roomId: z.string().max(100).optional(),
  checkIn: isoDate,
  checkOut: isoDate,
  rooms: z.number().int().min(1).max(10),
  adults: z.number().int().min(1).max(30),
  children: z.number().int().min(0).max(30),
  status: z.enum(["pending", "confirmed"]),
  source: z.enum(["phone", "walk_in", "email", "other"]),
  notes: z.string().trim().max(2000),
  guest: z.object({
    name: z.string().trim().min(1).max(100),
    email: z.string().trim().toLowerCase().email().max(254),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^[+\d\s().-]*$/),
    country: z.string().trim().max(2),
    arrivalTime: z.string().max(5),
    requests: z.string().trim().max(1000),
  }),
});

/** Staff-created booking (phone, walk-in, email). Same server pricing and locked availability as the website. */
export const createStaffReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => manualSchema.parse(input))
  .handler(async ({ data, context }): Promise<Result<{ id: string; reference: string }>> => {
    setResponseHeader("Cache-Control", "no-store");
    if (!(await callerRole(context as unknown as Ctx))) return { ok: false, error: "forbidden" };
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { priceStay } = await import("@/lib/backend/pricing.server");
    const priced = await priceStay(db, data);
    if (!priced.ok) return { ok: false, error: mapReservationError(priced.error) };
    if (data.roomId && data.rooms !== 1) return { ok: false, error: "occupancy" };
    const sourceNote = `[${data.source.replace("_", "-")}]`;
    const { data: rows, error } = await db.rpc("create_public_reservation", {
      p: {
        client_request_id: data.clientRequestId,
        category_id: data.categoryId,
        rate_plan_id: data.ratePlanId,
        room_id: data.roomId ?? "",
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
        price: priced.price,
        source: "staff",
        status: data.status,
        actor: context.userId,
        notes: `${sourceNote} ${data.notes}`.trim(),
      } as never,
    });
    if (error) {
      const code = mapReservationError(error.message);
      if (code === "server") console.error("Staff reservation failed", error.message);
      return { ok: false, error: code };
    }
    const reference = rows?.[0]?.out_reference;
    if (!reference) return { ok: false, error: "server" };
    const { data: row } = await db
      .from("reservations")
      .select("id")
      .eq("reference", reference)
      .single();
    if (rows?.[0]?.out_created) await flush(5);
    return { ok: true, value: { id: row?.id ?? "", reference } };
  });

const rescheduleSchema = z.object({
  reservationId: z.string().min(1).max(100),
  checkIn: isoDate,
  checkOut: isoDate,
  confirm: z.boolean(),
});

/** Preview (confirm=false) or apply a date change; availability is re-checked under the booking lock on apply. */
export const rescheduleReservation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => rescheduleSchema.parse(input))
  .handler(
    async ({
      data,
      context,
    }): Promise<
      Result<{
        reference: string;
        oldPrice: PriceBreakdown;
        newPrice: PriceBreakdown;
        applied: boolean;
      }>
    > => {
      setResponseHeader("Cache-Control", "no-store");
      if (!(await callerRole(context as unknown as Ctx))) return { ok: false, error: "forbidden" };
      const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
      const { data: r } = await db
        .from("reservations")
        .select("*")
        .eq("id", data.reservationId)
        .maybeSingle();
      if (!r) return { ok: false, error: "invalid" };
      if (!["pending", "awaiting_payment", "confirmed"].includes(r.status))
        return { ok: false, error: "unavailable" };
      const { priceStay } = await import("@/lib/backend/pricing.server");
      // Re-priced with the booking's own rate plan (even if no longer sold publicly).
      const priced = await priceStay(
        db,
        {
          categoryId: r.category_id,
          ratePlanId: r.rate_plan_id,
          checkIn: data.checkIn,
          checkOut: data.checkOut,
          rooms: r.rooms,
          adults: r.adults,
          children: r.children,
        },
        { includeInactiveRate: true },
      );
      if (!priced.ok) return { ok: false, error: mapReservationError(priced.error) };
      const oldPrice = r.price as unknown as PriceBreakdown;
      if (!data.confirm) {
        return {
          ok: true,
          value: { reference: r.reference, oldPrice, newPrice: priced.price, applied: false },
        };
      }
      const { error } = await db.rpc(
        "reschedule_reservation" as never,
        {
          p_id: r.id,
          p_check_in: data.checkIn,
          p_check_out: data.checkOut,
          p_price: priced.price,
          p_actor: context.userId,
        } as never,
      );
      if (error) {
        const code = mapReservationError(error.message);
        if (code === "server") console.error("Reschedule failed", error.message);
        return {
          ok: false,
          error: error.message.includes("not_reschedulable") ? "unavailable" : code,
        };
      }
      await flush(5);
      return {
        ok: true,
        value: { reference: r.reference, oldPrice, newPrice: priced.price, applied: true },
      };
    },
  );

/** Sends queued emails now (staff), e.g. after confirming or cancelling a booking in the dashboard. */
export const flushEmailOutbox = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await callerRole(context as unknown as Ctx))) return { ok: false as const };
    const result = await flush(20);
    return { ok: true as const, result };
  });

/** Admin: requeue a failed or skipped email for another attempt. */
export const retryEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    if ((await callerRole(context as unknown as Ctx)) !== "admin") return { ok: false as const };
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    await db
      .from("email_outbox")
      .update({
        status: "pending",
        attempts: 0,
        next_attempt_at: new Date().toISOString(),
        last_error: "",
      })
      .eq("id", data.id)
      .in("status", ["failed", "skipped"]);
    const result = await flush(5);
    return { ok: true as const, result };
  });

/** Which owner credentials are configured (names only, never values). */
export const getIntegrationStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await callerRole(context as unknown as Ctx))) return null;
    const has = (k: string) => !!process.env[k];
    return {
      captcha: has("TURNSTILE_SITE_KEY") && has("TURNSTILE_SECRET_KEY"),
      email: has("RESEND_API_KEY") && has("EMAIL_FROM"),
      publicSiteUrl: has("PUBLIC_SITE_URL"),
      paymentGateway: false,
    };
  });
