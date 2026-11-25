<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

# Siwa Palace — Architecture Rules

Subdirectories have their own `AGENTS.md` (`src/lib/booking/`, `src/components/`); read them before changing files there.

- Backend is the owner's own Supabase (never Lovable Cloud). `src/lib/backend/booking-repo.ts` maps tables to BookingData/StoreData; providers persist dashboard edits as row diffs under RLS; BookingProvider wraps StoreProvider. Why: one source of truth for website and dashboard.
- Dashboard lives under `_authenticated/admin*` for `user_roles` staff/admin; staff manage reservations, blocks and messages, admins everything else; roles come from email invitations on verified sign-in. Role helpers live in the unexposed `app_private` schema. Why: RLS enforces access; no callable definer functions in the API schema.
- One root GuestAuthProvider owns auth events/cache teardown; account routes use the client-only gate in `_authenticated/route.tsx`. Why: no duplicate subscribers or leaked profiles.
- Business logic stays in library modules, never components; booking logic in `src/lib/booking/`. Why: testable rules.
- `/book` renders `<Outlet />`; search lives in `book.index.tsx`; BookingJourney maps four stages, URL carries selections, session drafts clear on sign-out/create. Why: independent, resumable booking pages.
- Turnstile is fail-closed (`captcha.server.ts`): without both keys public booking/contact submissions are refused; tokens are single-use. Why: no silent spam bypass.
- Contact messages go through `contact.functions.ts` into `contact_messages` for the staff inbox. Why: kept, never falsely marked as emailed.
- Emails are queued by DB trigger into `email_outbox` (unique dedupe key) and sent by `email.server.ts` via Resend with retries; booking writes never depend on delivery. Why: idempotent, auditable notifications.
- i18n: 7 hand-written catalogs; extras in `src/lib/locales/<code>.json`, regenerated with `python3 scripts/translate-locales.py`. Public copy in `src/lib/site-copy.ts`, dashboard copy in typed 7-language tuples; `pick()` never falls back. Owner-entered text stores every site language as JSON keys; dashboard `LocalizedField` fills empty languages with ordinary Google Translate from the browser (`src/lib/google-translate.ts`). Why: no mixed-language pages, no manual 43-language entry, no server key.
- usePriceDisplay converts EGP to the selected currency; receipts keep their original currency. Why: display without ledger changes.
- Theme roles live in `src/styles.css`; components use semantic tokens; photo overlays use ink-foreground. Why: both themes stay readable.
- Image pointers in `src/assets/**/*.asset.json` must be owned by this project; build-only portableAssetsPlugin packages bytes at original URLs. Why: foreign pointers 404 and remixes keep images.
- Property photos come only from owner uploads or the owner listing; room style references and destination imagery are labeled. Website photos use the private `site-media` bucket with long-lived signed links. Why: never misrepresent the hotel; public buckets are blocked.
- Content/FAQ status: draft → needs_verification → approved → published; only published is public. Listing imports add facts, never stock or rates. Missing inventory shows unconfirmed preference cards, never synthetic rooms. Fictional data only in `src/test/fixtures`. Why: no invented hotel claims.
- Live permission/booking checks: `bun scripts/qa-permissions.ts <creds.json>` with temporary QA accounts, self-cleaning. Why: RLS and triggers need real-database tests.
- Live updates use `useTableChanges` (`src/lib/backend/realtime.ts`) on tables in the `supabase_realtime` publication; providers refetch on change, visitors also re-poll occupancy each minute; dropped channels are re-opened with backoff and on online/visible under never-reused topics; an unanswered join restarts the socket; each attempt re-sends the current session token, and while disconnected providers re-read data every 30 s. Why: RLS-scoped realtime, no page refresh, guests never receive booking rows.
- App-wide React contexts are created with `stableContext` (`src/lib/stable-context.ts`). Why: hot reloads re-evaluating a provider module must not orphan mounted providers ("provider is missing" crash).
- The destination guide keeps cited research, project-owned real photo pointers and lazy language catalogs in `src/lib/destination/`; English/Arabic are authored and other guide catalogs are editorial translations, never dashboard input. Why: traceable facts and photo licensing without loading guide text on other pages.
