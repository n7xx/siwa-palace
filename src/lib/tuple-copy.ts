import type { Lang } from "./types";
import { interfaceData as enInterface, siteData as enSite } from "./tuple-copy/en";
import { interfaceData as arInterface, siteData as arSite } from "./tuple-copy/ar-public";

/**
 * Tuple copy split per locale, following the i18n catalog pattern from
 * PR 29. Only English interface and site copy ship in the main bundle:
 * every public page needs them for SSR and fallback. The other English
 * surfaces (dashboard, guest, ops, exchange, reservation, listing) are
 * imported directly by their own copy modules, so they ride only in the
 * chunks that use them, and register themselves here as the English
 * fallback. The other six languages load on demand, one chunk each. A
 * language only becomes active after its copy has loaded (see
 * loadBaseLang in i18n.tsx), so pages never mix languages.
 */
export const englishInterfaceData = enInterface;
export const englishSiteData = enSite;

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

const ENGLISH: Partial<CopyData> = {
  interfaceData: enInterface,
  siteData: enSite,
};

const DATA: Partial<Record<Lang, Partial<CopyData>>> = {
  en: ENGLISH,
  ar: { interfaceData: arInterface, siteData: arSite },
};

/**
 * A surface copy module registers its English data on import, so the
 * fallback below works without the main bundle carrying every surface.
 */
export function registerEnglishTuple(kind: TupleKind, data: Record<string, string>): void {
  ENGLISH[kind] = data;
}

const LOADERS: Record<Exclude<Lang, "en">, () => Promise<CopyData>> = {
  ar: () => import("./tuple-copy/ar"),
  fr: () => import("./tuple-copy/fr"),
  de: () => import("./tuple-copy/de"),
  it: () => import("./tuple-copy/it"),
  es: () => import("./tuple-copy/es"),
  ru: () => import("./tuple-copy/ru"),
};

export async function loadTupleCopy(lang: Lang): Promise<void> {
  if (DATA[lang]?.dashboardData) return;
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
  return DATA[lang]?.[kind]?.[key];
}

/** Localized text, falling back to English only before that language has loaded. */
export function tupleCopyFor(lang: Lang, kind: TupleKind, key: string): string {
  return tupleText(lang, kind, key) ?? ENGLISH[kind]?.[key] ?? "";
}

export function hasInterfaceKey(key: string): boolean {
  return key in enInterface;
}
