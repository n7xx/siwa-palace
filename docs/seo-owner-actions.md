# Siwa Palace SEO owner actions

No provider can guarantee first place. Ranking depends on relevance, content quality, reviews, links, competition, location and time.

## Owner-only setup

1. Google Search Console: add Domain property `siwapalace.com`, verify by DNS TXT at Namecheap without changing PremiumDNS nameservers, submit `https://siwapalace.com/sitemap.xml`, inspect `/`, `/rooms`, `/book`, `/destination`, request indexing after production deploy.
2. Google Business Profile: claim or create the real hotel listing, exact name/address/phone/website `https://siwapalace.com`, category Hotel, photos, check-in/out, amenities, attributes. Keep name/address/phone identical everywhere.
3. Bing Webmaster Tools: import from Search Console and submit the same sitemap.
4. Reviews: ask real guests for Google reviews, reply to every review, never buy or invent reviews.
5. Backlinks and citations: Booking.com, Expedia, TripAdvisor, Egypt tourism directories, Siwa travel guides, 4 Creative, Facebook and Instagram bios linking to the apex domain.
6. Content: publish useful Siwa guides and real hotel updates, keep prices, policies, contact details and photos current.
7. Monitor Search Console queries, coverage, Core Web Vitals and rich results monthly.

## Implemented in code

Canonical apex URLs, localized `?lang=` alternates with hreflang, XML sitemap with language and image entries, robots policy, staging/preview noindex, Hotel and room structured data, breadcrumbs, FAQ and destination schema, Open Graph and Twitter cards, descriptive titles and descriptions, WebP/srcSet images and internal public links.

## External registrations checklist (owner approval and real data required)

Do not create or claim accounts without the owner. Exact name, address, phone, coordinates, check-in/out, amenities, final prices, deposit percentages and cancellation/refund policy must come from the owner and match everywhere.

- Google Search Console Domain property and Google Business Profile.
- Bing Webmaster Tools (import from Search Console or verify independently; submit sitemap; IndexNow status).
- Yandex Webmaster (add site, verify, submit sitemap; IndexNow notifies updates but does not replace the account).
- Apple Business Connect and Apple Maps.
- TripAdvisor hotel listing.
- Booking.com, Expedia/Hotels.com, Agoda and Hostelworld where the property fits each platform rules.
- Egypt tourism directories, Siwa travel guides and reputable hotel/travel directories.
- Facebook and Instagram for Siwa Palace plus 4 Creative, with bio/profile website set to `https://siwapalace.com`.
- Real guest reviews and replies; no bought or invented reviews.
- Real citations/backlinks from listings, guides and partners.

## IndexNow

Production serves the IndexNow key file at the domain root. After a production deploy, run `node scripts/indexnow-submit.mjs`. It first verifies the live key file, then submits public URLs and language alternates to IndexNow for participating engines such as Bing and Yandex. Google does not participate. IndexNow is a crawl hint, not an indexing or ranking guarantee.

Optional verification meta values can be set at build time with `VITE_GOOGLE_SITE_VERIFICATION`, `VITE_BING_SITE_VERIFICATION`, and `VITE_YANDEX_SITE_VERIFICATION`. No placeholder values are shipped.
