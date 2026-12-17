import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { todayISO } from "./engine";

/** Public availability: booked date ranges with room counts and maintenance ranges — never guest data. */
export const getPublicAvailability = createServerFn({ method: "GET" }).handler(async () => {
  setResponseHeader("Cache-Control", "no-store");
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const today = todayISO();
  const [occ, blocks, rooms] = await Promise.all([
    db
      .from("reservations")
      .select("category_id, room_id, check_in, check_out, rooms")
      .in("status", ["pending", "awaiting_payment", "confirmed"])
      .gte("check_out", today)
      .limit(5000),
    db
      .from("inventory_blocks")
      .select("id, room_id, start_date, end_date")
      .gte("end_date", today)
      .limit(5000),
    db.from("physical_rooms").select("id").eq("active", true),
  ]);
  if (occ.error || blocks.error || rooms.error) throw new Error("Availability unavailable");
  const active = new Set(rooms.data.map((r) => r.id));
  return { occupancy: occ.data, blocks: blocks.data.filter((b) => active.has(b.room_id)) };
});
