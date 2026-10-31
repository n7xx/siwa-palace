// One-time, idempotent import of the owner-supplied listing content (room
// descriptions, FAQs, photos, settings) into the owner's Supabase project.
// Never creates rooms in stock, rates, bookings or payments.
// Run: bun --preload ./scripts/bun-glob-shim.ts scripts/seed-listing-content.ts
import { createClient } from '@supabase/supabase-js';
import { importListingBooking, importListingEditorial } from '../src/lib/booking-listing';
import { emptyBookingData } from '../src/lib/booking/seed';
import { seedData } from '../src/lib/store';

const url = process.env['SUPABASE_URL'];
const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
const db = createClient(url, key, {
  auth: { persistSession: false },
  global: { fetch: (input, init) => { const h = new Headers(init?.headers); if (key.startsWith('sb_') && h.get('Authorization') === `Bearer ${key}`) h.delete('Authorization'); h.set('apikey', key); return fetch(input, { ...init, headers: h }); } },
});

const booking = importListingBooking(emptyBookingData());
const editorial = importListingEditorial(seedData());

async function insert(table: string, rows: Record<string, unknown>[], conflict: string) {
  const { error } = await db.from(table).upsert(rows, { onConflict: conflict, ignoreDuplicates: true });
  if (error) throw new Error(`${table}: ${error.message}`);
  console.log(`${table}: ${rows.length} checked`);
}

await insert('room_categories', booking.categories.map((c, i) => ({ id: c.id, name: c.name, description: c.description,
  max_occupancy: c.maxOccupancy, beds: c.beds, amenities: c.amenities, photos: c.photos, active: true, sort_order: i })), 'id');
await insert('site_content', editorial.content.map((c, i) => ({ id: c.id, key: c.key, title: c.title, body: c.body, status: c.status, sort_order: i })), 'id');
await insert('faqs', editorial.faqs.map((f, i) => ({ id: f.id, question: f.question, answer: f.answer, status: f.status, sort_order: i })), 'id');
await insert('gallery_items', editorial.gallery.map(g => ({ id: g.id, url: g.url, type: g.type, category: g.category, caption: g.caption,
  alt: g.alt, visible: g.visible, sort_order: g.order, is_placeholder: false })), 'id');
const s = editorial.settings;
await insert('site_settings', [{ id: true, display_rates: s.demoRates, deposit_percent: s.depositPercent, children_enabled: s.childrenEnabled,
  max_occupancy_per_room: s.maxOccupancyPerRoom, contact_address: s.contact.address, contact_map_url: s.contact.mapUrl, cancellation_policy: s.cancellationPolicy }], 'id');
const b = booking.settings;
await insert('booking_settings', [{ id: true, tax_percent: b.taxPercent, service_fee_minor: b.serviceFeeMinor, hold_minutes: b.holdMinutes,
  check_in_time: b.checkInTime, check_out_time: b.checkOutTime, contact_email: b.contactEmail, contact_phone: b.contactPhone }], 'id');
