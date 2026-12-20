// Public origin used when VITE_SITE_URL is not configured. Set
// VITE_SITE_URL to the real public domain before a production build.
const FALLBACK_ORIGIN = "https://siwapalace.com";
const SOCIAL_IMAGE_PATH = "/og-share-v2.webp";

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
    { property: "og:image:type", content: "image/webp" },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    {
      property: "og:image:alt",
      content: "Aerial view of Siwa Palace ecolodge, palm groves and spring pool in Siwa Oasis",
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
      content: "Aerial view of Siwa Palace ecolodge, palm groves and spring pool in Siwa Oasis",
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

export const SEO_LANGUAGES = ["en", "ar", "fr", "de", "it", "es", "ru"] as const;

export function localizedUrl(path: string, lang: (typeof SEO_LANGUAGES)[number]): string {
  const url = new URL(canonicalUrl(path));
  if (lang !== "en") url.searchParams.set("lang", lang);
  return url.href;
}

/** Canonical, hreflang cluster and matching Open Graph URL for one public path. */
export function canonicalMetadata(path: string) {
  return {
    meta: [{ property: "og:url", content: canonicalUrl(path) }],
    links: [
      { rel: "canonical", href: canonicalUrl(path) },
      ...SEO_LANGUAGES.map((lang) => ({
        rel: "alternate",
        hrefLang: lang === "ar" ? "ar-EG" : lang,
        href: localizedUrl(path, lang),
      })),
      { rel: "alternate", hrefLang: "x-default", href: canonicalUrl(path) },
    ],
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
        alternateName: ["Siwa Palace Lodge", "فندق سيوة بالاس", "سيوة بالاس"],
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
          "Siwa Palace Ecolodges Houses in Siwa Oasis, Egypt. Current rooms, prices and availability are shown on the booking pages.",
        image: socialImageUrl(),
        logo: `${origin}/icon-512.png`,
        numberOfRooms: 15,
        currenciesAccepted: "USD",
        availableLanguage: ["en", "ar", "fr", "de", "it", "es", "ru"],
        address: {
          "@type": "PostalAddress",
          streetAddress: "El-Shahayem Street",
          addressLocality: "Siwa Oasis",
          addressRegion: "Matrouh Governorate",
          postalCode: "51714",
          addressCountry: "EG",
        },
        geo: {
          "@type": "GeoCoordinates",
          latitude: 29.18165,
          longitude: 25.502354,
        },
        hasMap: "https://www.google.com/maps/search/?api=1&query=Siwa+Palace+Eco-Lodge+Siwa+Oasis",
        sameAs: [
          "https://www.instagram.com/siwa_palace/",
          "https://www.facebook.com/siwapalace/",
          "https://www.booking.com/hotel/eg/siwa-palace-lodge.html",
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
          result: { "@type": "LodgingReservation", name: "Reservation" },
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

/** Room-category structured data using verified occupancy rules only. */
export function roomCategoriesJsonLd() {
  const origin = siteOrigin();
  const rooms = [
    ["Single room", 1, 1],
    ["Double room", 1, 2],
    ["Triple room", 2, 3],
  ] as const;
  return jsonLdScript({
    "@context": "https://schema.org",
    "@type": "ItemList",
    "@id": `${origin}/rooms#room-types`,
    name: "Room types at Siwa Palace",
    url: `${origin}/rooms`,
    numberOfItems: rooms.length,
    itemListElement: rooms.map(([name, minValue, maxValue], index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "HotelRoom",
        name,
        url: `${origin}/book`,
        containedInPlace: { "@id": `${origin}/#lodging` },
        occupancy: { "@type": "QuantitativeValue", minValue, maxValue, unitText: "guests" },
      },
    })),
  });
}
