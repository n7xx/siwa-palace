# Frontend-only migration into this project
- [x] Import source archive, excluding old backend credentials, project link and migration tooling.
- [x] Make guest accounts show "awaiting backend integration" with no backend connected (all 43 languages).
- [x] Re-host all 80 images in this project; verify every route, the test-booking journey and 93 tests.
- [ ] Connect the owner's own Supabase project — waiting for the owner's instructions.

# Account sign-out and gallery autoplay
- [x] Move sign-out to a standalone control at the bottom of the account content, on both profile and bookings views.
- [x] Add opt-in autoplay and pause to enlarged gallery images with safe close/reopen behavior and all 43 languages.
- [x] Verify authenticated sign-out, automatic advance/wrap/pause/manual browsing/reopen, Arabic/German/Japanese narrow layouts; 20 focused tests and automatic build passed.

# Guest navigation detail refinement
- [x] Keep the photo-backed Home link compact and align the location separately.
- [x] Polish profile/booking selectors and separate booking lookup from sign-out; verified both themes, four languages, desktop/narrow layouts, signed-in navigation and sign-out; 11 focused tests and automatic build passed.

# Screenshot-led public and guest refinement
- [x] Refine room cards, homepage welcome, shared navigation and guest sign-in/account presentation.
- [x] Refine booking lookup and contact form with existing facts, languages and demo behavior preserved.
- [x] Verify both themes, English/Arabic/German/Japanese and narrow layouts, profile save/readback, contact drafts and complete test booking/lookup; 84 tests passed.

# Fix portable image build failure
- [x] Resolve each image from its owning project instead of one previous remix origin.
- [x] Add regression coverage; six tests passed, 17 real images packaged, sign-in logos verified in both themes and automatic build passed.

# Guest countries, history and sign-in logos
- [x] Add worldwide country typeahead with flags and localized country names; retain ISO values for account and checkout.
- [x] Show account-linked local test bookings, upcoming stays and history with frozen totals and clear empty states.
- [x] Replace sign-in placeholder symbols with official Google and Apple logos.
- [x] Verify profile save/readback, booking-history isolation, country keyboard selection, languages and layouts; 80 tests passed.

# Guest experience visual refinement
- [x] Refine sign-in, signup, account, room actions, booking progress and search/calendar layouts shown in the screenshots.
- [x] Add a translated Home action to desktop navigation without duplicating the mobile Home link; measure translated header height for safe page clearance.
- [x] Verify desktop/mobile, both themes, Arabic, private profile save/readback, Home navigation and the complete simulated booking; 73 tests passed.

# Guest sign-in and booking journey
- [x] Add Google, Apple and email sign-in, signup, confirmation and password reset with private saved guest profiles.
- [x] Add a four-step booking journey with preserved selections, back navigation and optional signed-in guest autofill.
- [x] Complete 43-language translations; verify email sign-in, profile read/write isolation, sign-out, test booking, themes and mobile layouts; 73 tests passed.
- [x] Explain Facebook login is unsupported in Lovable Cloud.
- [ ] Verify Google/Apple account round trips and delivered confirmation/recovery links: requires the user's provider accounts and a real inbox.

# FAQ and accommodation refinement
- [x] Refine FAQ topics, expandable answers, help area and practical facts.
- [x] Improve shared room cards and room-list layout without changing photos, facts or booking rules.
- [x] Verify answers, room details and booking buttons in both themes, Arabic and mobile layouts; 63 tests passed.

# Professional public-site refinement
- [x] Refine the shared navigation, homepage photography, booking actions and section hierarchy shown in the screenshots.
- [x] Improve facilities, policies, gallery and journey layouts while preserving existing facts, languages and booking logic.
- [x] Verify desktop/mobile, light/dark, Arabic layout and the complete test-booking journey; 63 existing tests passed.

# Desert and sky color palette
- [x] Apply the owner's five-color palette to public, booking and dashboard themes without changing content or booking rules.
- [x] Verify both themes, readable controls and the booking journey.

# Booking.com property content
- [x] Import sourced Siwa Palace information and hotel photography without overwriting owner edits.
- [x] Add Booking-inspired property information, room types, facilities and policies using the website identity.
- [x] Complete translations and verify imported media, persistence and booking boundaries.

# Correct booking payment amounts
- [x] Separate the frozen booking total from online payment due, settled payments and property balance.
- [x] Remove misleading zero-price checkout and false confirmed states; block invalid prices.
- [x] Test full prepayment, deposits, property payment and repeat visits through persisted booking journeys.

# Deployment media and brand identity
- [x] Make CDN-backed images portable to Vercel and self-hosted deployments.
- [x] Generate matching browser icons and add route-specific sharing images.
- [x] Verify image loading and metadata; document external hosting requirements.

# Consistent selected language
- [x] Audit and complete all seven interface dictionaries and visible labels.
- [x] Remove foreign-language record fallbacks and localize system/sample labels.
- [x] Verify public, booking and dashboard pages across seven languages; preserve owner-entered text and technical identifiers.

# Gallery, About logo and booking entry points
- [x] Replace Arabic lodge terminology with familiar hotel wording.
- [x] Show room photos in the main gallery, keeping reference labels and owner priority.
- [x] Reuse the navbar logo on About and remove fixed dates from editorial search.
- [x] Verify gallery, both logo themes and earliest availability from the active booking search; preserve manual edits.

# Logo and nearest available stay
- [x] Make dark-surface logo lettering white, preserving transparent artwork.
- [x] Default stay search to actual nearest availability and preserve visitor-selected dates.
- [x] Verify logo rendering and persisted availability through the search page.

# Selected-currency price display
- [x] Apply selected currency to booking prices and owner financial summaries while preserving original receipts.
- [x] Verify currency switching, persisted preference and unchanged stored prices.

# Real indicative currency conversion
- [x] Connect a public currency-rate source with timestamps and clear unavailable/stale states.
- [x] Add bidirectional conversion and approximate EGP values to currency accounts without revaluing historical payments.
- [x] Test calculations and the real API-to-dashboard flow.

# Multi-currency payments and accounts
- [x] Freeze payment currency, conversion rate and base equivalent on each movement.
- [x] Add guest currency selection and matching confirmation receipts.
- [x] Show separate currency accounts and preserve refund currencies.
- [x] Test multi-currency calculations, persistence and payment-to-ledger journey.

# Room photography
- [x] Source real reusable traditional room photographs and store through CDN assets.
- [x] Add photos to preference cards and open dedicated detail galleries without creating inventory.
- [x] Add accessible carousel, thumbnails and enlarged gallery for room details.
- [x] Verify card-to-gallery journey and image loading.

# Room availability calendars
- [x] Add localized available / occupied calendars to room details and booking rooms.
- [x] Select check-in and check-out without crossing occupied nights; carry dates into booking.
- [x] Test blocked dates, checkout boundaries, and the calendar-to-booking journey.

# Persistent reservation occupancy
- [x] Correct date-only calculations and reservation/hold/block counting.
- [x] Show saved booked dates in red, retaining remaining-room availability.
- [x] Verify booking persistence, reload, duplicate prevention and cancellation.

# Integrated owner dashboard
- [x] Improve shared navigation, controls, page layouts and light/dark contrast.
- [x] Centralize accurate per-reservation financial summaries.
- [x] Add realistic labeled sample data shared with the website, preserving owner edits.
- [x] Connect rooms, settings, content, gallery, tools and reservations.
- [x] Test persistence, financial scenarios and dashboard-to-website journeys.

# Modern informative footer
- [x] Redesign the footer with useful travel and booking links, owner-managed contacts and accessible social actions.
- [x] Verify light/dark contrast, Arabic layout and footer navigation.