# Siwa Palace backend (owner's Supabase project)

The app uses only the owner's Supabase project. Schema, RLS policies, triggers and functions are in `supabase/migrations/`.

## Make yourself the first admin

1. Sign up on the website (`/auth`) with your email and confirm it.
2. In Supabase → SQL Editor run:
   ```sql
   insert into public.staff_invitations (email, role) values ('you@example.com', 'admin');
   ```
   The role is granted immediately if the account exists and the email is verified; otherwise on first verified sign-in.
3. Open `/admin`. Invite other staff from **Users & permissions**.

## Before taking real bookings

- Add physical rooms (Rooms & inventory) and at least one active rate (Rates & policies) for each room type. Room types without rooms and rates are shown but cannot be booked.
- Set tax, check-in/out times and contact details in Settings.

## Optional configuration

- **CAPTCHA:** set `VITE_TURNSTILE_SITE_KEY` (build variable) and `TURNSTILE_SECRET_KEY` (server secret). Rate limits and a honeypot field are always active.
- **Online payments (Paymob):** not implemented; requires API key, integration IDs, HMAC secret and a sandbox account. Until then guests pay at the property and admins record verified payments.
- **Booking emails:** not configured; staff confirm by email/phone.

## Content import

`bun --preload ./scripts/bun-glob-shim.ts ./scripts/seed-listing-content.ts` re-imports the owner-supplied listing (room descriptions, FAQs, photos) without overwriting edits. It never creates stock, rates, bookings or payments.

## Permission tests

`bun scripts/qa-permissions.ts creds.json` runs 54 checks (visitor, guest, staff, admin) against the live database using temporary QA accounts and removes its records.
