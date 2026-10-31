# Component rules

- ThemeProvider persists system-default light/dark; BrandLogo uses CSS tokens. Why: no hydration-dependent images.
- Public PageShell owns the mobile dock and measured two-tier header; pages with a closing booking section disable its footer banner; anchors use the measured header height. Why: wrapped translated navigation never covers content.
- CountryPicker stores ISO region codes, localized via Intl.DisplayNames; flags use country-flag-icons. StayDatePicker/ArrivalTimePicker keep ISO dates/HH:mm. Why: stable stored values.
- GuestPropertyBackdrop uses the owner-managed hero slot for sign-in, account and lookup. Why: consistent hotel identity.
- Enlarged gallery playback uses a client-only opt-in timer that resets on close and pauses on manual navigation or hidden tabs. Why: no background slideshows.
- FAQ topics use shared Radix accordions; details use the shared Embla gallery with thumbnails and enlarged dialog. Why: accessible, consistent UI.
