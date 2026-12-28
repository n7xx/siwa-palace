import type { Lang } from "../types";
import {
  dict as enDict,
  calendarCopy as enCalendar,
  currencyCopy as enCurrency,
} from "./copy-dicts/en";
import {
  dict as arDict,
  calendarCopy as arCalendar,
  currencyCopy as arCurrency,
} from "./copy-dicts/ar";

export type BookingCopyData = {
  dict: Record<string, string>;
  calendarCopy: Record<string, string>;
  currencyCopy: Record<string, string>;
};

/**
 * Booking, calendar and currency copy split per locale, following the
 * i18n catalog pattern from PR 29. English is the SSR and fallback copy,
 * so it ships in the main bundle; the other six languages load on demand,
 * one chunk each, instead of every visitor downloading all seven. A
 * language only becomes active after its copy has loaded (see
 * loadBaseLang in i18n.tsx), so pages never mix languages.
 */
export const englishBookingDict = enDict;

const DATA: Partial<Record<Lang, BookingCopyData>> = {
  en: { dict: enDict, calendarCopy: enCalendar, currencyCopy: enCurrency },
  ar: { dict: arDict, calendarCopy: arCalendar, currencyCopy: arCurrency },
};

const LOADERS: Record<Exclude<Lang, "en">, () => Promise<BookingCopyData>> = {
  ar: () => import("./copy-dicts/ar"),
  fr: () => import("./copy-dicts/fr"),
  de: () => import("./copy-dicts/de"),
  it: () => import("./copy-dicts/it"),
  es: () => import("./copy-dicts/es"),
  ru: () => import("./copy-dicts/ru"),
};

export async function loadBookingCopy(lang: Lang): Promise<void> {
  if (DATA[lang]) return;
  DATA[lang] = await LOADERS[lang as Exclude<Lang, "en">]();
}

export function isBookingCopyLoaded(lang: Lang): boolean {
  return Boolean(DATA[lang]);
}

export function bookingText(lang: Lang, key: string): string {
  // Checkout copy must never render blank because a key landed in the
  // wrong bucket of a locale file (the bk.account/bk.payChoice keys were
  // appended to currencyCopy, which this lookup never read). The dict is
  // the canonical home; the other buckets are only a defensive fallback,
  // then English, so a misplaced or untranslated key still shows text.
  const localized =
    DATA[lang]?.dict[key] ?? DATA[lang]?.currencyCopy[key] ?? DATA[lang]?.calendarCopy[key];
  if (localized?.trim()) return localized;
  return enDict[key] ?? enCurrency[key] ?? enCalendar[key] ?? "";
}

export function calendarText(lang: Lang, key: string): string {
  return DATA[lang]?.calendarCopy[key] ?? enCalendar[key] ?? "";
}

export function currencyText(lang: Lang, key: string): string {
  return DATA[lang]?.currencyCopy[key] ?? enCurrency[key] ?? "";
}
