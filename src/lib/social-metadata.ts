import socialImage from "@/assets/siwa-logo-white-text.png";

// Public origin used when VITE_SITE_URL is not configured. Set
// VITE_SITE_URL to the real public domain before a production build.
const FALLBACK_ORIGIN = "https://siwapalace.com";

/** Configure the public host before building externally; never derive crawler tags from browser state. */
export function socialImageUrl(siteUrl = import.meta.env["VITE_SITE_URL"]): string {
  if (siteUrl) {
    try {
      const origin = new URL(siteUrl);
      if (origin.protocol === "https:") return new URL(socialImage, origin.origin).href;
    } catch {
      /* An invalid origin must not produce broken image tags. */
    }
  }
  return new URL(socialImage, FALLBACK_ORIGIN).href;
}

export function brandImageMetadata() {
  const url = socialImageUrl();
  return [
    { property: "og:image", content: url },
    { property: "og:image:secure_url", content: url },
    { property: "og:image:type", content: "image/png" },
    { property: "og:image:alt", content: "Siwa Palace logo" },
    { name: "twitter:image", content: url },
    { name: "twitter:image:alt", content: "Siwa Palace logo" },
  ];
}
