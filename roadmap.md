# Production readiness (owner's master directive)

- [ ] Expand Siwa Oasis into a researched guide covering all 13 requested places in four categories, with real attributed photographs, visitor advice and sources.
- [x] Audit: dashboard was public, all data lived in each browser, payments simulated, sample bookings seeded.
- [x] Database on the owner's Supabase with RLS on every table; triggers for frozen prices, status rules, double-booking, refunds, audit history.
- [x] Import legitimate listing content (4 room types, 7 content blocks, 5 FAQs, 63 photos) — no stock, rates, bookings or payments.
- [x] Dashboard behind sign-in + staff/admin roles; Users & permissions with email invitations.
- [x] Dashboard and website read/write the same database.
- [x] Public booking on the server (validation, lock, server pricing, idempotency, rate limit, honeypot, optional Turnstile).
- [x] Lookup / confirmation / cancellation through the server; signed-in guests see their own bookings.
- [x] Simulated card payments removed; admins record verified payments/refunds.
- [x] Photo uploads to private storage (admin only).
- [x] Demo/"simulated" wording removed; integrations page shows real status; finance CSV export; 43 languages updated.
- [x] Tests: 108 unit tests, 54 live database permission checks, browser end-to-end (booking, dashboard, roles, mobile).
- [ ] Owner's admin account — waiting for the owner's email (one SQL line in docs/backend-reference/README.md).
- [x] CAPTCHA built (fail-closed, single-use tokens) on booking + contact.
- [ ] CAPTCHA live — waiting for Cloudflare Turnstile keys (TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY); forms refuse until then.
- [x] Guest emails: templates, queue, dedupe, retries, delivery log, settings page.
- [ ] Emails delivered — waiting for Resend key + verified sender (RESEND_API_KEY, EMAIL_FROM).
- [x] Staff rescheduling (price preview, locked availability, history) and staff-created bookings.
- [x] Contact messages stored + staff inbox.
- [x] Room status (maintenance/out of service), min/max nights, seasonal prices.
- [x] Security warnings: public definer functions removed/moved; server-only tables explicitly locked.
- [ ] Real rooms and prices — waiting for the owner (no rooms or rates exist; nothing invented).
- [ ] Online payments (Paymob) — excluded by the owner.
- [x] Dashboard redesign (menu, overview, reservations, inventory) + live updates without refresh.
- [x] Content page removed from the dashboard (owner request).
- [x] Arabic training catalog + full status report (PDF).

# Full end-to-end QA (owner request)

- [x] Temporary QA admin/staff/guest accounts; QA data clearly labelled "QA test" and KEPT afterwards (owner asked not to delete it)
- [x] Dashboard: room types, rooms, rates, photos, gallery, settings text, users, blocks
- [x] Bookings: staff-created, confirm, reschedule, payment, cancel; guest view; public search
- [x] Website pages, contact, languages; report of findings + fixes
