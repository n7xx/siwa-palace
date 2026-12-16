// Server-side pricing from current database rows; the browser's price is never trusted.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { quote } from "@/lib/booking/engine";
import type { ISODate, PriceBreakdown } from "@/lib/booking/types";
import { toCategory, toRate } from "./booking-repo";

export interface StayInput {
  categoryId: string;
  ratePlanId: string;
  checkIn: ISODate;
  checkOut: ISODate;
  rooms: number;
  adults: number;
  children: number;
}

export async function priceStay(
  db: SupabaseClient<Database>,
  s: StayInput,
  opts: { includeInactiveRate?: boolean } = {},
): Promise<{ ok: true; price: PriceBreakdown } | { ok: false; error: string }> {
  let rateQuery = db
    .from("rate_plans")
    .select("*")
    .eq("id", s.ratePlanId)
    .eq("category_id", s.categoryId);
  if (!opts.includeInactiveRate) rateQuery = rateQuery.eq("active", true);
  const [cat, plan, settings] = await Promise.all([
    db.from("room_categories").select("*").eq("id", s.categoryId).eq("active", true).maybeSingle(),
    rateQuery.maybeSingle(),
    db.from("booking_settings").select("*").maybeSingle(),
  ]);
  if (!cat.data || !plan.data || !settings.data) return { ok: false, error: "unavailable" };
  const rate = { ...toRate(plan.data), active: true };
  const priced = quote({
    category: toCategory(cat.data),
    ratePlan: rate,
    checkIn: s.checkIn,
    checkOut: s.checkOut,
    rooms: s.rooms,
    adults: s.adults,
    children: s.children,
    taxPercent: Number(settings.data.tax_percent),
    serviceFeeMinor: Number(settings.data.service_fee_minor),
  });
  return priced.ok ? { ok: true, price: priced.price } : { ok: false, error: priced.error };
}
