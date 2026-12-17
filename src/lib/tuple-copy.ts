import type { Lang } from "./types";
import {
  dashboardData as enDashboard,
  exchangeData as enExchange,
  guestData as enGuest,
  interfaceData as enInterface,
  listingData as enListing,
  opsData as enOps,
  reservationData as enReservation,
  siteData as enSite,
} from "./tuple-copy/en";

/**
 * Tuple copy split per locale, following the i18n catalog pattern from
 * PR 29. English is the SSR and fallback copy, so it ships in the main
 * bundle; the other six languages load on demand, one chunk each, instead
 * of every visitor downloading all seven. A language only becomes active
 * after its copy has loaded (see loadBaseLang in i18n.tsx), so pages
 * never mix languages.
 */
export const englishInterfaceData = enInterface;
export const englishSiteData = enSite;
export const englishDashboardData = enDashboard;
export const englishGuestData = enGuest;
export const englishOpsData = enOps;
export const englishExchangeData = enExchange;
export const englishReservationData = enReservation;
export const englishListingData = enListing;

export type TupleKind =
  | "interfaceData"
  | "siteData"
  | "dashboardData"
  | "guestData"
  | "opsData"
  | "exchangeData"
  | "reservationData"
  | "listingData";

type CopyData = Record<TupleKind, Record<string, string>>;

const ENGLISH: CopyData = {
  interfaceData: enInterface,
  siteData: enSite,
  dashboardData: enDashboard,
  guestData: enGuest,
  opsData: enOps,
  exchangeData: enExchange,
  reservationData: enReservation,
  listingData: enListing,
};

const DATA: Partial<Record<Lang, CopyData>> = { en: ENGLISH };

const LOADERS: Record<Exclude<Lang, "en">, () => Promise<CopyData>> = {
  ar: () => import("./tuple-copy/ar"),
  fr: () => import("./tuple-copy/fr"),
  de: () => import("./tuple-copy/de"),
  it: () => import("./tuple-copy/it"),
  es: () => import("./tuple-copy/es"),
  ru: () => import("./tuple-copy/ru"),
};

export async function loadTupleCopy(lang: Lang): Promise<void> {
  if (DATA[lang]) return;
  DATA[lang] = await LOADERS[lang as Exclude<Lang, "en">]();
}

/** Loads every hand-written language, for one-time imports that persist all of them. */
export async function loadAllTupleCopy(): Promise<void> {
  await Promise.all((Object.keys(LOADERS) as Lang[]).map((lang) => loadTupleCopy(lang)));
}

export function isTupleCopyLoaded(lang: Lang): boolean {
  return Boolean(DATA[lang]);
}

export function tupleText(lang: Lang, kind: TupleKind, key: string): string | undefined {
  return DATA[lang]?.[kind][key];
}

/** Localized text, falling back to English only before that language has loaded. */
export function tupleCopyFor(lang: Lang, kind: TupleKind, key: string): string {
  return tupleText(lang, kind, key) ?? ENGLISH[kind][key] ?? "";
}

export function hasInterfaceKey(key: string): boolean {
  return key in enInterface;
}
