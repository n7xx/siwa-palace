// One-time import of the owner-supplied listing content (room descriptions,
// FAQs, photos, settings) into the owner's Supabase project. Never creates
// rooms in stock, rates, bookings or payments.
//
// Safety: this script refuses to run when any target table already contains
// rows, because a rerun could silently resurrect gallery/category records
// the owner deleted. Set SEED_LISTING_ALLOW_EXISTING=1 only when recreating
// missing seeded rows is explicitly intended. Existing rows are never
// overwritten or deleted (ignoreDuplicates upserts only).
// Run: bun --preload ./scripts/bun-glob-shim.ts scripts/seed-listing-content.ts
import { createClient } from "@supabase/supabase-js";
import { importListingBooking, importListingEditorial } from "../src/lib/booking-listing";
import { emptyBookingData } from "../src/lib/booking/seed";
import { seedData } from "../src/lib/store";
import {
  LISTING_SEED_TABLES,
  assertListingSeedAllowed,
  buildListingSeedRows,
  listingSeedAllowExisting,
  type ListingSeedTable,
} from "../src/lib/listing-seed";

const url = process.env["SUPABASE_URL"];
const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
const db = createClient(url, key, {
  auth: { persistSession: false },
  global: {
    fetch: (input, init) => {
      const h = new Headers(init?.headers);
      if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`)
        h.delete("Authorization");
      h.set("apikey", key);
      return fetch(input, { ...init, headers: h });
    },
  },
});

const existingCounts: Partial<Record<ListingSeedTable, number>> = {};
for (const table of LISTING_SEED_TABLES) {
  const { count, error } = await db.from(table).select("id", { count: "exact", head: true });
  if (error) throw new Error(`${table} count: ${error.message}`);
  existingCounts[table] = count ?? 0;
}
assertListingSeedAllowed(
  existingCounts,
  listingSeedAllowExisting(process.env["SEED_LISTING_ALLOW_EXISTING"]),
);

const rows = buildListingSeedRows(
  importListingBooking(emptyBookingData()),
  importListingEditorial(seedData()),
);

async function insert(table: ListingSeedTable, tableRows: Record<string, unknown>[]) {
  const { error } = await db
    .from(table)
    .upsert(tableRows, { onConflict: "id", ignoreDuplicates: true });
  if (error) throw new Error(`${table}: ${error.message}`);
  console.log(`${table}: ${tableRows.length} checked`);
}

for (const table of LISTING_SEED_TABLES) {
  await insert(table, rows[table]);
}
