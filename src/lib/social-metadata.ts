// Public origin used when VITE_SITE_URL is not configured. Set
// VITE_SITE_URL to the real public domain before a production build.
import {
  HOTEL_FACTS,
  PRICE_RANGE_USD,
  PUBLIC_CONTENT_LASTMOD,
  ROOM_TYPE_FACTS,
  type RoomTypeFact,
} from "./seo-facts";

const FALLBACK_ORIGIN = "https://siwapalace.com";
const SOCIAL_IMAGE_PATH = "/og-share-v3.jpg";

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

const OG_LOCALES: Record<string, string> = {
  en: "en_US",
  ar: "ar_EG",
  fr: "fr_FR",
  de: "de_DE",
  it: "it_IT",
  es: "es_ES",
  ru: "ru_RU",
};

export function brandImageMetadata(lang = "en") {
  const locale = OG_LOCALES[lang] ?? "en_US";
  const url = socialImageUrl();
  return [
    { name: "language", content: lang === "ar" ? "ar-EG" : lang },
    { httpEquiv: "content-language", content: lang === "ar" ? "ar-EG" : lang },
    { property: "og:image", content: url },
    { property: "og:image:secure_url", content: url },
    { property: "og:image:type", content: "image/jpeg" },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    {
      property: "og:image:alt",
      content:
        lang === "ar"
          ? "منظر جوي لفندق سيوة بالاس وبساتين النخيل وحمام الينبوع في واحة سيوة"
          : "Aerial view of Siwa Palace ecolodge, palm groves and spring pool in Siwa Oasis",
    },
    { property: "og:site_name", content: "Siwa Palace" },
    { property: "og:locale", content: locale },
    // The site ships seven locales on the same URLs (client switch,
    // no per-locale paths), so og:locale:alternate is the truthful
    // signal; hreflang would need distinct locale URLs.
    ...Object.values(OG_LOCALES)
      .filter((alternate) => alternate !== locale)
      .map((alternate) => ({
        property: "og:locale:alternate",
        content: alternate,
      })),
    { name: "twitter:image", content: url },
    {
      name: "twitter:image:alt",
      content:
        lang === "ar"
          ? "منظر جوي لفندق سيوة بالاس وبساتين النخيل وحمام الينبوع في واحة سيوة"
          : "Aerial view of Siwa Palace ecolodge, palm groves and spring pool in Siwa Oasis",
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
export function canonicalMetadata(path: string, lang = "en") {
  const selfUrl =
    lang !== "en" && (SEO_LANGUAGES as readonly string[]).includes(lang)
      ? localizedUrl(path, lang as (typeof SEO_LANGUAGES)[number])
      : canonicalUrl(path);
  return {
    meta: [{ property: "og:url", content: selfUrl }],
    links: [
      { rel: "canonical", href: selfUrl },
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

/**
 * Room pages publish the owner-confirmed tax-inclusive nightly rate as
 * an Offer. The home Hotel entity deliberately omits makesOffer:
 * Google Hotels expects dated LodgingReservation pricing and a Price
 * Feed identifier there, and neither is available or invented here.
 */
/**
 * Factual room-type description for Product structured data, built only
 * from owner-confirmed facts. Search Console reported Product snippets
 * missing description; no live availability, shipping, returns or
 * price-valid-until date is claimed, because none is verified.
 */
function roomDescription(room: RoomTypeFact): string {
  const sleeps =
    room.minGuests === room.maxGuests
      ? "1 guest"
      : `${room.minGuests} to ${room.maxGuests} guests`;
  return `${room.nameEn} (${room.nameAr}) at Siwa Palace Eco-Lodge in Siwa Oasis, Egypt. ${room.count} rooms of this type, sleeps ${sleeps}. USD ${room.totalUsd.toFixed(2)} per room per night including 14% tax. Book direct on the official website with a 25% deposit or full payment.`;
}

const ROOM_BRAND = { "@type": "Brand", name: "Siwa Palace" } as const;

function roomOffer(room: RoomTypeFact, origin: string) {
  return {
    "@type": "Offer",
    name: `${room.nameEn} at Siwa Palace`,
    url: `${origin}${room.path}`,
    priceCurrency: "USD",
    price: room.totalUsd.toFixed(2),
    availabilityStarts: PUBLIC_CONTENT_LASTMOD,
    validFrom: PUBLIC_CONTENT_LASTMOD,
    priceSpecification: {
      "@type": "UnitPriceSpecification",
      price: room.totalUsd.toFixed(2),
      priceCurrency: "USD",
      unitText: "per room per night including 14% tax",
      valueAddedTaxIncluded: true,
    },
    itemOffered: {
      "@type": ["HotelRoom", "Product"],
      "@id": `${origin}${room.path}#room-type`,
      identifier: `siwapalace.com-${room.slug}-room`,
      name: room.nameEn,
      alternateName: room.nameAr,
      description: roomDescription(room),
      brand: ROOM_BRAND,
      url: `${origin}${room.path}`,
      image: socialImageUrl(),
      containedInPlace: { "@id": `${origin}/#lodging` },
      occupancy: {
        "@type": "QuantitativeValue",
        minValue: room.minGuests,
        maxValue: room.maxGuests,
        unitText: "guests",
      },
    },
  };
}

/**
 * Factual lodging structured data. Rates are the owner-confirmed
 * per-room nightly totals including 14% tax, also shown as visible
 * text on the home and rooms pages. No self-serving aggregate rating
 * and no live availability are claimed.
 */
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
        alternateName: [...HOTEL_FACTS.alternateNames],
        publisher: { "@id": `${origin}/#lodging` },
        inLanguage: ["en", "ar", "fr", "de", "it", "es", "ru"],
      },
      {
        "@type": ["LodgingBusiness", "Hotel"],
        "@id": `${origin}/#lodging`,
        identifier: "siwapalace.com",
        name: "Siwa Palace Eco-Lodge",
        alternateName: [...HOTEL_FACTS.alternateNames],
        url: `${origin}/`,
        mainEntityOfPage: { "@id": `${origin}/#website` },
        description:
          "Siwa Palace Eco-Lodge (سيوة بالاس) in Siwa Oasis, Egypt. Official direct booking for 15 rooms: 5 Single, 5 Double and 5 Triple.",
        image: socialImageUrl(),
        logo: `${origin}/icon-512.png`,
        numberOfRooms: HOTEL_FACTS.totalRooms,
        checkinTime: "14:00",
        checkoutTime: "12:00",
        priceRange: PRICE_RANGE_USD,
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
        hasMap:
          "https://www.google.com/maps/search/?api=1&query=Siwa+Palace+Eco-Lodge+Siwa+Oasis&query_place_id=ChIJT5-LFFOvehQRFcbLvtw2lMY",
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

/** Room-category structured data with verified occupancy and rates. */
export function roomCategoriesJsonLd() {
  const origin = siteOrigin();
  return jsonLdScript({
    "@context": "https://schema.org",
    "@type": "ItemList",
    "@id": `${origin}/rooms#room-types`,
    name: "Room types at Siwa Palace",
    url: `${origin}/rooms`,
    numberOfItems: ROOM_TYPE_FACTS.length,
    itemListElement: ROOM_TYPE_FACTS.map((room, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": ["HotelRoom", "Product"],
        "@id": `${origin}${room.path}#room-type`,
        identifier: `siwapalace.com-${room.slug}-room`,
        name: room.nameEn,
        alternateName: room.nameAr,
        description: roomDescription(room),
        brand: ROOM_BRAND,
        url: `${origin}${room.path}`,
        image: socialImageUrl(),
        containedInPlace: { "@id": `${origin}/#lodging` },
        occupancy: {
          "@type": "QuantitativeValue",
          minValue: room.minGuests,
          maxValue: room.maxGuests,
          unitText: "guests",
        },
        offers: roomOffer(room, origin),
      },
    })),
  });
}

/** One room type with its verified tax-inclusive direct booking offer. */
export function roomTypeJsonLd(slug: string) {
  const room = ROOM_TYPE_FACTS.find((entry) => entry.slug === slug);
  if (!room) return null;
  const origin = siteOrigin();
  return jsonLdScript({
    "@context": "https://schema.org",
    "@type": ["HotelRoom", "Product"],
    "@id": `${origin}${room.path}#room-type`,
    identifier: `siwapalace.com-${room.slug}-room`,
    name: room.nameEn,
    alternateName: room.nameAr,
    description: roomDescription(room),
    brand: ROOM_BRAND,
    url: `${origin}${room.path}`,
    image: socialImageUrl(),
    containedInPlace: { "@id": `${origin}/#lodging` },
    occupancy: {
      "@type": "QuantitativeValue",
      minValue: room.minGuests,
      maxValue: room.maxGuests,
      unitText: "guests",
    },
    offers: roomOffer(room, origin),
  });
}

/** Language named by ?lang= in a route head match, defaulting to English. */
export function headLang(match: { search?: { lang?: unknown } }): string {
  const lang = match.search?.["lang"];
  return typeof lang === "string" && (SEO_LANGUAGES as readonly string[]).includes(lang)
    ? lang
    : "en";
}
