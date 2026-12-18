# Booking library rules

- The engine prices and checks availability in integer minor units with UTC dates and exclusive checkout. Why: the browser is never trusted with inventory or prices.
- Public booking, lookup and cancellation run only in `reservations.functions.ts` (service role, rate limits, honeypot, Turnstile) calling locked SQL functions; visitors get anonymous occupancy from `availability.functions.ts`. Why: no guest data or price trust in the browser.
- Staff manual bookings and rescheduling run in `staff.functions.ts` through the same locked SQL availability check (`app_private.assert_available`); reschedule keeps payments and logs old/new values. Why: one inventory truth for every channel.
- Only active, in-service rooms are sellable; rate plans carry min/max nights and non-overlapping seasonal prices validated in DB and engine. Why: same rules online and in the dashboard.
- No simulated payments: admins record verified payments/refunds; `online_gateway` rows may only come from a future server-side provider callback. DB triggers freeze prices/dates, enforce status transitions, cap refunds and log history. Why: money is never marked paid without verification.
- Payments and refunds are USD only, with amount, base amount and exchange rate fixed as amount = base and rate = 1. Other currencies are converter-only in the dashboard and never enter the ledger. Why: no mixed sums or revaluation.
- Finance uses settled movements and per-booking debts, excluding pending/failed money. Why: one guest's receipts never offset another's debt.
- Payment-state derives online due from frozen terms and settled receipts; totals stay visible when nothing is due online. Why: never show zero as the room price.
- Calendars use engine occupancy; booked dates stay red; writes precede navigation; search defaults to the nearest sellable stay, URL dates and guest edits win. Why: truthful availability.
- Guest account bookings = rows made while signed in plus rows under the account's verified email (staff phone/walk-in bookings). Why: guests see every stay booked for them; unverified emails never match.
