# Tab Semi Auto

Status: implemented in code, not deployed by this change, and not live-payment activation.

Tab has no verified standalone API, sandbox, webhook, or server-side status
confirmation for Siwa Palace. Staff therefore create each Advance Booking Link
manually in the Tab dashboard. PostgreSQL remains the only booking and
inventory authority. Checkout Flow must not run beside the Siwa booking engine.

## Flow

1. Guest creates a pending reservation on Siwa Palace.
2. Staff moves it to awaiting_payment. The backend sets a payment deadline,
   24 hours by default and configurable from 1 to 168 hours in the status API.
3. The reservation detail Tab Semi Auto panel shows copyable customer, email,
   dates, description with the Siwa reference, EGP amount due, and deadline.
4. Staff creates the Advance Booking Link in Tab and sends it to the guest.
5. Guest pays on Tab. A browser return, screenshot, or guest claim is not proof.
6. Admin checks Paid, not checked in in Tab and matches guest, dates, amount,
   currency, and Siwa reference in the description.
7. Admin records the Tab reference and amount in Siwa. The backend locks the
   reference and reservation, prevents duplicate external references, validates
   conversion and total, writes payment and audit rows, enqueues payment and
   confirmation emails, and confirms only when the deposit or total due is met.
8. Maintenance expires overdue awaiting_payment reservations that are not
   sufficiently paid. Late payments return a manual-review conflict and never
   auto-confirm.

## Boundaries

- No Tab script, Cloudbeds or Bookinglayer asset, guessed endpoint, webhook,
  credential, or Checkout Flow activation is used.
- Production deployment and first real payment still need separate owner
  approval, real rooms and prices, currency and fee policy, cancellation policy,
  and a named admin operator.
- On arrival, staff checks the guest in in Tab and reconciles Tab reports with
  Siwa payments.external_reference daily.
