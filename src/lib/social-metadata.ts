// Public origin used when VITE_SITE_URL is not configured. Set
// VITE_SITE_URL to the real public domain before a production build.
const FALLBACK_ORIGIN = "https://siwapalace.com";
const SOCIAL_IMAGE_PATH = "/og-image.jpg";

/** Canonical public origin. Never derive crawler tags from browser state. */
export function siteOrigin(siteUrl = import.meta.env["VITE_SITE_URL"]): string {
  if (siteUrl) {
    try {
      const origin = new URL(siteUrl);
      const hostname = origin.hostname.toLowerCase();
      if (origin.protocol !== "https:") return FALLBACK_ORIGIN;
      if (hostname === "staging.siwapalace.com" || hostname.startsWith("staging.")) {
        return FALLBACK_ORIGIN;
      }
      if (hostname === "siwapalace.com" || hostname === "www.siwapalace.com") {
        return FALLBACK_ORIGIN;
      }
      return origin.origin;
    } catch {
      /* An invalid origin must not produce broken crawler tags. */
    }
  }
  return FALLBACK_ORIGIN;
}

export function canonicalUrl(path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return new URL(normalized, `${siteOrigin()}/`).href;
}

/** Configure the public host before building externally; never derive crawler tags from browser state. */
export function socialImageUrl(siteUrl = import.meta.env["VITE_SITE_URL"]): string {
  return new URL(SOCIAL_IMAGE_PATH, `${siteOrigin(siteUrl)}/`).href;
}

export function brandImageMetadata() {
  const url = socialImageUrl();
  return [
    { property: "og:image", content: url },
    { property: "og:image:secure_url", content: url },
    { property: "og:image:type", content: "image/jpeg" },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    {
      property: "og:image:alt",
      content: "Old Shali and palm groves in Siwa Oasis at sunset",
    },
    { property: "og:site_name", content: "Siwa Palace" },
    { property: "og:locale", content: "en_US" },
    // The site ships seven locales on the same URLs (client switch,
    // no per-locale paths), so og:locale:alternate is the truthful
    // signal; hreflang would need distinct locale URLs.
    ...["ar_EG", "fr_FR", "de_DE", "it_IT", "es_ES", "ru_RU"].map((locale) => ({
      property: "og:locale:alternate",
      content: locale,
    })),
    { name: "twitter:image", content: url },
    {
      name: "twitter:image:alt",
      content: "Old Shali and palm groves in Siwa Oasis at sunset",
    },
  ];
}

/** Matching Open Graph and Twitter title/description for one public page. */
export function pageSocialMetadata(title: string, description: string, type = "website") {
  return [
    { property: "og:title", content: title },
    { property: "og:description", content: description },
    { property: "og:type", content: type },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "twitter:title", content: title },
    { name: "twitter:description", content: description },
  ];
}

/** Canonical link plus matching Open Graph URL for one public path. */
export function canonicalMetadata(path: string) {
  return {
    meta: [{ property: "og:url", content: canonicalUrl(path) }],
    links: [{ rel: "canonical", href: canonicalUrl(path) }],
  };
}

export function jsonLdScript(data: Record<string, unknown>) {
  return {
    type: "application/ld+json",
    children: JSON.stringify(data).replace(/</g, "\\u003c"),
  };
}

/** Factual lodging structured data. No rates, ratings, or availability are claimed. */
export function lodgingJsonLd() {
  const origin = siteOrigin();
  return jsonLdScript({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${origin}/#website`,
        url: `${origin}/`,
        name: "Siwa Palace",
        publisher: { "@id": `${origin}/#lodging` },
        inLanguage: ["en", "ar", "fr", "de", "it", "es", "ru"],
      },
      {
        "@type": ["LodgingBusiness", "Hotel"],
        "@id": `${origin}/#lodging`,
        name: "Siwa Palace Ecolodges Houses",
        alternateName: "Siwa Palace Lodge",
        url: `${origin}/`,
        mainEntityOfPage: { "@id": `${origin}/#website` },
        description:
          "An eco-lodge in Siwa Oasis, Egypt, with double and triple rooms, an outdoor pool and a hot spring bath. Stay requests are confirmed directly by the lodge.",
        address: {
          "@type": "PostalAddress",
          addressLocality: "Siwa Oasis",
          addressRegion: "Matrouh Governorate",
          addressCountry: "EG",
        },
        sameAs: ["https://www.instagram.com/siwa_palace/", "https://www.facebook.com/siwapalace/"],
        amenityFeature: [
          { "@type": "LocationFeatureSpecification", name: "Outdoor pool" },
          { "@type": "LocationFeatureSpecification", name: "Hot spring bath" },
        ],
        potentialAction: {
          "@type": "ReserveAction",
          name: "Request a stay",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${origin}/book`,
            actionPlatform: [
              "http://schema.org/DesktopWebPlatform",
              "http://schema.org/MobileWebPlatform",
            ],
          },
          result: { "@type": "LodgingReservation", name: "Stay request" },
        },
      },
    ],
  });
}

/** Breadcrumb structured data for one public page. Home is always first. */
export function breadcrumbJsonLd(
  path: string,
  name: string,
  parent?: { path: string; name: string },
) {
  const items = [{ name: "Home", item: canonicalUrl("/") }];
  if (parent) items.push({ name: parent.name, item: canonicalUrl(parent.path) });
  if (path !== "/") items.push({ name, item: canonicalUrl(path) });
  return jsonLdScript({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((entry, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: entry.name,
      item: entry.item,
    })),
  });
}

/**
 * Destination guide structured data. Places link to their on-page anchors;
 * no opening hours, admission prices or live access are claimed.
 */
export function destinationJsonLd(places: readonly { id: string; name: string }[]) {
  const origin = siteOrigin();
  return jsonLdScript({
    "@context": "https://schema.org",
    "@type": "ItemList",
    "@id": `${origin}/destination#places`,
    name: "Twelve places to explore in Siwa Oasis",
    url: `${origin}/destination`,
    numberOfItems: places.length,
    itemListOrder: "https://schema.org/ItemListOrderAscending",
    itemListElement: places.map((place, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "TouristAttraction",
        "@id": `${origin}/destination#${place.id}`,
        name: place.name,
        url: `${origin}/destination#${place.id}`,
        isPartOf: { "@id": `${origin}/destination#places` },
        touristType: "Visitors to Siwa Oasis",
      },
    })),
  });
}
