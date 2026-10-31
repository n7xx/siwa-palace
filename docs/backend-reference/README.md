# Backend integration points (awaiting connection)

This project currently runs as a frontend-only application. No backend is connected.

## How to connect your own Supabase project later
Provide these environment variables (do not commit real values):
- Browser: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
- Server: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`

Then apply `guest_profiles.sql` (the original `profiles` table, RLS policies and signup trigger)
to your project and enable the Email / Google / Apple auth providers you want.

## Code that waits for the backend
| Feature | Files |
| --- | --- |
| Browser client + `isSupabaseConfigured` flag | `src/lib/backend/supabase-client.ts` |
| Bearer-token middleware (client + server) | `src/lib/backend/auth-middleware.ts`, registered in `src/start.ts` |
| Database types | `src/lib/backend/database.types.ts` |
| Session state / sign-out | `src/lib/auth-context.tsx` |
| Email sign-in, sign-up, password reset, Google/Apple | `src/components/AuthForm.tsx` |
| Set new password | `src/routes/reset-password.tsx` |
| OAuth / email confirmation return | `src/routes/auth.callback.tsx` |
| Account gate + guest profile page | `src/routes/_authenticated/*` |
| Profile read/update server functions | `src/lib/guest-profile.functions.ts` |
| Checkout autofill from saved profile | `src/routes/book.checkout.tsx` |

Everything else (bookings, payments simulation, owner dashboard, gallery, content) is stored in the browser's local storage by design.
