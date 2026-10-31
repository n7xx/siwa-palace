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

- ThemeProvider persists system-default light/dark preferences; BrandLogo uses CSS tokens. Why: consistent themes without hydration-dependent images.

- Frontend-only phase: Lovable Cloud must never be enabled; guest auth/profiles go through `src/lib/backend/` (owner's own Supabase via VITE_SUPABASE_* / SUPABASE_* env), and when unconfigured every account feature shows the `backendPending` notice instead of faking success. Editorial and booking stores remain local demos. Why: the owner will connect their own Supabase later; reference schema lives in `docs/backend-reference/`.
- One root GuestAuthProvider verifies identities and owns auth events/cache teardown; account routes use the client-only gate in `_authenticated/route.tsx`. Why: no duplicate subscribers or leaked cached profiles.
- BookingJourney maps search/rates, details, payment and confirmation to four stages; URL carries selections, account-scoped session drafts preserve guest edits and clear on sign-out/create. Why: resumable journey without changing the booking engine.
- GuestPropertyBackdrop resolves the owner-managed hero slot for sign-in, account and booking lookup; compact results expose calendars in disclosures. Why: consistent hotel identity and faster comparison without new facts or altered availability rules.
- CountryPicker stores ISO region codes and localizes labels through Intl.DisplayNames; flags use country-flag-icons. Guest history filters explicit guestUserId attribution without email claiming. Why: stable country values and account-separated local demonstrations, not server authorization or cross-device booking storage.
- Image pointers in `src/assets/*.asset.json` must be owned by this project (re-upload via lovable-assets when importing). Why: pointers owned by another project 404 here.
- Business logic stays in library modules, never components. Why: testable, replaceable rules.
- i18n: 7 hand-written catalogs; extras use `src/lib/locales/<code>.json`, regenerated with `python3 scripts/translate-locales.py` after English changes. Owner content stays 7-language; `pick()` never falls back. Why: no mixed-language pages.
- usePriceDisplay converts EGP prices to selected currency: demo rates for booking, daily API estimates for finance; receipts retain original currency. Why: consistent display without ledger changes.
- Theme roles live in `src/styles.css`; components use semantic tokens, and photo overlays use ink-foreground independently of primary-foreground. Why: global retheming keeps both themes readable.
- Rooms without owner photos may use clearly labeled real style references from `src/lib/room-reference-media.ts`; owner photos take precedence; main gallery includes deduplicated room photos. Why: never misrepresent hotel photography.
- ContentBlock/FAQ status: draft → needs_verification → approved → published; only published records appear publicly. Schema v2 migrates v1 published booleans. Why: prevent unverified hotel claims.
- Media slots use visible gallery categories; welcome reuses about-story. Why: owner-controlled photos.
- Enlarged gallery playback uses a client-only opt-in timer hook, resetting on close and pausing for manual navigation or hidden tabs. Why: controllable slideshows without background playback.
- Public-site copy lives in `src/lib/site-copy.ts` as 7-language tuples (en, ar, fr, de, it, es, ru); TypeScript enforces every language. Why: guarantees complete translations on public pages.
- FAQ topics use shared Radix accordion groups with existing localized answers; listed room cards retain source facts and owner images. Why: accessible expandable content and consistent room comparison without invented claims.
- Destination imagery is labeled illustrative; property images come from owner uploads or the owner-supplied listing. Why: contextual photos are not hotel photos.
- Booking lives in `src/lib/booking/`, persisted separately as `siwa_palace_booking_v1` via BookingProvider. Engine handles availability, integer-minor-unit prices and state transitions, not components. First visits seed labeled samples; Development tools can reset to empty. Provider starts empty and loads after mount. Why: testable, replaceable logic without hydration mismatches.
- `/book` renders `<Outlet />`; search lives in `book.index.tsx`. Why: child booking pages must render independently.
- Payments are simulations: records carry `simulated: true`; UI shows "TEST MODE — NO REAL MONEY MOVES"; never collect real card data. Freeze reservation prices; seed records carry `sample: true` and visible labels. Why: no real-payment or production-security claims.
- Public PageShell owns the mobile dock and measured two-tier header; pages with a closing booking section disable its footer booking banner. Property anchors and page clearance use the measured header height. Shared actions use Button and translated copy. Why: translated navigation can wrap without covering content, with no duplicate booking actions.
- Contact messages are validated with the shared Zod schema and prepared for user-driven copying/email, never marked as delivered. Why: preserves the frontend-only model and prevents false delivery confirmations.
- Missing inventory uses explicitly unconfirmed room-preference cards, passing preferences to the request form rather than creating synthetic rooms. Why: lets visitors express single/double/triple needs without fabricating hotel inventory.
- Preference cards open `preference-{category}` in the room detail route; all details use the shared Embla gallery with thumbnails and enlarged dialog. Why: adds a visual journey without synthetic inventory.
- Calendars use engine occupancy, UTC date math and exclusive checkout; booked dates stay red. Writes precede navigation. Search defaults to the nearest sellable stay after loading; URL dates and guest edits win. Why: truthful local tests.

- BookingProvider wraps StoreProvider; dashboard-data projects categories, inventory, active rates and shared settings to the website and maps edits back. Why: one room source of truth, separate persistence.
- Finance uses settled movements and per-booking debts, excluding pending/failed money. Why: cancelled receipts cannot offset another guest’s debt.
- Payments freeze currency, minor amount, demo FX and EGP equivalent; refunds retain original charge currency/rate. Currency accounts sum original amounts; debts use frozen EGP. Why: no mixed sums or revaluation.
- Payment-state derives online due from frozen payment terms and settled receipts; booking totals remain visible even when no online payment is due. Why: never show zero as the room price or confuse confirmation with payment.
- Dashboard samples are additive/version-marked, with fictional contacts and labeled reference media; backups include both stores. Why: preserve owner edits without implying verified facts.

- StayDatePicker/ArrivalTimePicker use localized labels and ISO dates/HH:mm. Why: branded inputs preserve booking values.

- Build-only portableAssetsPlugin resolves each pointer through its owning project and packages bytes at original URLs; leaf heads use branded metadata and a configurable public origin. Why: remixes retain portable old/new images and crawler previews without stale source hosts.
- Listing imports are revision-marked, preserve edits, and add descriptions without stock or rates; sourced records use a translated catalog. Why: facts are not live availability.
