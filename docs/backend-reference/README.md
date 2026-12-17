# Siwa Palace independent backend

The app uses the Fastify backend in `backend/`, native PostgreSQL 18,
independent authentication and authorization, private file storage, SSE
realtime, and a transactional email outbox. The frontend talks only to
same-origin `/api`; it holds no database credentials.

## First admin

Use the backend bootstrap flow documented in `backend/README.md` and the
staging runbook. Do not insert roles by hand in production. After the
first admin is verified, invite other staff from **Users & permissions**.

## Before taking real bookings

- Add physical rooms and at least one active rate for each room type.
  Room types without rooms and rates are shown but cannot be booked.
- Set tax, check-in/out times, policies, and contact details in the
  dashboard.
- Verify backup restore, monitoring, email delivery, Turnstile, and the
  production cutover checklist before pointing apex DNS at the app.

## Configuration

- Turnstile, email provider, storage, and database settings are backend
  environment variables. Public forms and email fail closed when their
  provider configuration is incomplete.
- Online payment is intentionally last and is not enabled by this
  cleanup. Until payment launches, guests pay at the property and admins
  record verified payments.

## Permission tests

Backend integration tests cover visitor, guest, staff, and admin
authorization against disposable PostgreSQL. Staging verification uses
synthetic accounts only; demo data is not production data.
