import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { clientIp, consumeRateLimit, deny, requireDashboardRead } from "../identity.js";
import type { RouteContext } from "./context.js";
import { denyValidation } from "../validation.js";
import { ExchangeRateCache } from "../exchange-rates.js";
import { GoogleReviewsCache } from "../google-reviews.js";
import { isTestMarkedName } from "../public-inventory.js";

const contactSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email().max(254),
  phone: z.string().trim().max(30).default(""),
  subject: z.string().trim().min(3).max(120),
  message: z.string().trim().min(10).max(2000),
  captchaToken: z.string().min(1).max(4096).optional(),
  clientRequestId: z.string().uuid().optional(),
});

/**
 * Public projections only (U07): published content, visible gallery, active
 * rooms/plans. Draft/private rows, test rows (is_test, 0032) and internal
 * columns never leave here.
 *
 * Every projection is LIMIT-bounded. The caps are far above any plausible
 * hotel content volume; they exist so a data-entry accident (or a future
 * import bug) cannot turn the homepage payload into an unbounded scan and
 * multi-megabyte response. Hitting a cap truncates by sort order, which
 * the dashboard can detect by counting rows against these constants.
 */
export const PUBLIC_CONTENT_LIMIT = 500;
export const PUBLIC_FAQ_LIMIT = 500;
export const PUBLIC_GALLERY_LIMIT = 1_000;
export const PUBLIC_GALLERY_CATEGORY_LIMIT = 200;
export const PUBLIC_CATEGORY_LIMIT = 200;
export const PUBLIC_RATE_PLAN_LIMIT = 500;
const exchangeRateCache = new ExchangeRateCache();
const googleReviewsCache = new GoogleReviewsCache();

export function registerPublicRoutes(app: FastifyInstance, ctx: RouteContext): void {
  // Dashboard converter only. Same-origin proxy because CSP forbids the
  // browser calling the provider directly; staff auth keeps it off the website.
  app.get("/api/admin/exchange-rates", async (req, reply) => {
    const identity = await requireDashboardRead(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    try {
      const { payload, stale } = await exchangeRateCache.get();
      return reply
        .header("Cache-Control", "private, max-age=3600")
        .header("X-Exchange-Rates-Stale", stale ? "1" : "0")
        .send(payload);
    } catch {
      return deny(reply, 502, "exchange_rates_unavailable");
    }
  });

  app.get("/api/public/google-reviews", async (_req, reply) => {
    if (!googleReviewsCache.configured) return deny(reply, 503, "google_reviews_unavailable");
    try {
      const payload = await googleReviewsCache.get();
      return reply.header("Cache-Control", "public, max-age=3600").send(payload);
    } catch {
      return deny(reply, 502, "google_reviews_unavailable");
    }
  });

  app.get("/api/public/site", async () => {
    const [content, faqs, gallery, galleryCategories, settings] = await Promise.all([
      ctx.pool.query(
        `SELECT key, title, body, sort_order FROM site_content
          WHERE status = 'published' ORDER BY sort_order, key LIMIT $1`,
        [PUBLIC_CONTENT_LIMIT],
      ),
      ctx.pool.query(
        `SELECT id, question, answer, sort_order FROM faqs
          WHERE status = 'published' ORDER BY sort_order, id LIMIT $1`,
        [PUBLIC_FAQ_LIMIT],
      ),
      ctx.pool.query(
        // Visible items in dashboard structure order: category order first
        // (uncategorized last), then the item order inside its category.
        // Items assigned to an inactive category are not public at all.
        `SELECT item.id, item.url, item.storage_object_id, item.type,
                item.category_id, category.slug AS category_slug, item.category,
                item.caption, item.alt, item.sort_order, item.is_placeholder
           FROM gallery_items item
           LEFT JOIN gallery_categories category ON category.id = item.category_id
          WHERE item.visible = true
            AND (item.category_id IS NULL OR category.active = true)
          ORDER BY COALESCE(category.sort_order, 2147483647),
                   item.sort_order, item.id
          LIMIT $1`,
        [PUBLIC_GALLERY_LIMIT],
      ),
      ctx.pool.query(
        `SELECT id, slug, name, description, sort_order
           FROM gallery_categories WHERE active = true
          ORDER BY sort_order, id LIMIT $1`,
        [PUBLIC_GALLERY_CATEGORY_LIMIT],
      ),
      ctx.pool.query(
        // One public contact projection for the footer/contact page:
        // address/map live in site_settings, phone/email in
        // booking_settings (where the admin settings screen saves them).
        // Empty owner values stay empty; nothing is invented here.
        `SELECT s.deposit_percent, s.children_enabled,
                s.max_occupancy_per_room, s.contact_address, s.contact_map_url,
                s.cancellation_policy,
                COALESCE(b.contact_email, '') AS contact_email,
                COALESCE(b.contact_phone, '') AS contact_phone
           FROM site_settings s
           LEFT JOIN booking_settings b ON b.id = true
          WHERE s.id = true`,
      ),
    ]);
    return {
      content: content.rows,
      faqs: faqs.rows,
      // Stored media is private: visible gallery rows get a fresh
      // short-lived signed URL per response, never a permanent link.
      gallery: await Promise.all(
        gallery.rows.map(async (item: Record<string, unknown>) => ({
          ...item,
          srcSet: Array.isArray((item.caption as { srcSetRefs?: unknown })?.srcSetRefs)
            ? (item.caption as { srcSetRefs: { ref: string; width: number }[] }).srcSetRefs
                .map((v) => `${ctx.storage.resolvePublicUrl(v.ref)} ${v.width}w`)
                .join(", ")
            : undefined,
          url: item.storage_object_id
            ? ctx.storage.signPath(String(item.storage_object_id))
            : (await ctx.storage.resolvePublicUrls([item.url]))[0],
        })),
      ),
      galleryCategories: galleryCategories.rows,
      settings: settings.rows[0] ?? null,
    };
  });

  app.get("/api/public/rooms", async () => {
    const categories = await ctx.pool.query(
      `SELECT c.id, c.name, c.description, c.max_occupancy, c.min_occupancy, c.beds,
              c.amenities, c.photos, c.deposit_percent::text AS deposit_percent,
              c.discount_percent::text AS discount_percent,
              c.discount_start_date, c.discount_end_date, c.sort_order,
              count(r.id) FILTER (
                WHERE r.active = true AND r.status = 'in_service'
              )::integer AS inventory
         FROM room_categories c
         LEFT JOIN physical_rooms r ON r.category_id = c.id
        WHERE c.active = true AND c.archived = false AND c.is_test = false
          AND lower(btrim(coalesce(c.name ->> 'en', ''))) IN ('single', 'double', 'triple')
        GROUP BY c.id
        ORDER BY c.sort_order, c.id LIMIT $1`,
      [PUBLIC_CATEGORY_LIMIT],
    );
    const plans = await ctx.pool.query(
      `SELECT p.id, p.category_id, p.name, p.nightly_rate_minor, p.pricing_mode,
              p.per_person_rate_minor, p.occupancy_rates, p.cancellation,
              p.payment, p.deposit_percent, p.min_nights, p.max_nights, p.seasonal_rates
         FROM rate_plans p
         JOIN room_categories c ON c.id = p.category_id
        WHERE p.active = true AND p.archived = false
          AND p.is_test = false AND c.active = true AND c.archived = false AND c.is_test = false
          AND lower(btrim(coalesce(c.name ->> 'en', ''))) IN ('single', 'double', 'triple')
        ORDER BY p.id LIMIT $1`,
      [PUBLIC_RATE_PLAN_LIMIT],
    );
    const physicalRooms = await ctx.pool.query(
      `SELECT r.id, r.category_id, r.label, r.description, r.amenities,
              r.photos, r.photo_alts, r.beds, r.size_sqm::text AS size_sqm,
              r.floor_label, r.view_label, r.status
         FROM physical_rooms r
         JOIN room_categories c ON c.id = r.category_id
        WHERE r.active = true AND r.status = 'in_service'
          AND c.active = true AND c.archived = false AND c.is_test = false
          AND lower(btrim(coalesce(c.name ->> 'en', ''))) IN ('single', 'double', 'triple')
        ORDER BY r.label, r.id LIMIT $1`,
      [PUBLIC_CATEGORY_LIMIT * 20],
    );
    const settings = await ctx.pool.query(
      `SELECT tax_percent::text AS tax_percent, service_fee_minor::text AS service_fee_minor,
              hold_minutes, offline_pending_hold_hours,
              check_in_time, check_out_time, contact_email, contact_phone
         FROM booking_settings WHERE id = true`,
    );
    // Test-marked inventory is filtered here, on the server, so a
    // visitor payload never contains it; the frontend guard is only
    // defense in depth for staff-shaped data.
    const publicCategories = categories.rows.filter((category) => !isTestMarkedName(category.name));
    const publicPlans = plans.rows.filter((plan) => !isTestMarkedName(plan.name));
    const resolvedRoomPhotos = new Map<string, unknown[]>();
    await Promise.all(
      physicalRooms.rows.map(async (room: Record<string, unknown>) => {
        resolvedRoomPhotos.set(
          String(room.id),
          Array.isArray(room.photos) ? await ctx.storage.resolvePublicUrls(room.photos) : [],
        );
      }),
    );
    return {
      categories: publicCategories.map((category) => {
        const rooms = physicalRooms.rows
          .filter((room) => room.category_id === category.id)
          .map((room) => ({
            ...room,
            photos: resolvedRoomPhotos.get(String(room.id)) ?? [],
          }));
        const roomPhotos = rooms.flatMap((room) => (Array.isArray(room.photos) ? room.photos : []));
        return {
          ...category,
          // Categories have no photos. Only physical-room photos are public.
          photos: [...new Set(roomPhotos)],
          rooms,
          ratePlans: publicPlans.filter((plan) => plan.category_id === category.id),
        };
      }),
      bookingSettings: settings.rows[0] ?? null,
    };
  });

  app.post("/api/public/contact", async (req, reply) => {
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) return denyValidation(reply, 400, "invalid_contact_message", parsed.error);
    // Fail closed: without a configured verifier, public submissions are
    // refused rather than accepted unprotected (Turnstile gate, U12).
    if (!ctx.captchaVerifier) return deny(reply, 503, "captcha_not_configured");
    if (!parsed.data.captchaToken) return deny(reply, 400, "captcha_required");
    const allowed = await consumeRateLimit(
      ctx.pool,
      `contact:${clientIp(req)}:${parsed.data.email}`,
      5,
      600,
    );
    if (!allowed) return deny(reply, 429, "rate_limited");
    const captchaOk = await ctx
      .captchaVerifier(parsed.data.captchaToken, clientIp(req))
      .catch(() => false);
    if (!captchaOk) return deny(reply, 403, "captcha_failed");
    const inserted = await ctx.pool.query<{ id: string }>(
      `INSERT INTO contact_messages (name, email, phone, subject, message, client_request_id)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (client_request_id) DO NOTHING
       RETURNING id`,
      [
        parsed.data.name,
        parsed.data.email,
        parsed.data.phone,
        parsed.data.subject,
        parsed.data.message,
        parsed.data.clientRequestId ?? null,
      ],
    );
    return reply
      .code(inserted.rows[0] ? 201 : 200)
      .send({ ok: true, id: inserted.rows[0]?.id ?? null });
  });
}
