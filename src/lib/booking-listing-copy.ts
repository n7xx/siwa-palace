import { useI18n, pick } from "./i18n";
import { isExtraLang, localize, type SiteLang } from "./locales";
import type { Lang } from "./types";
import { registerEnglishTuple, tupleCopyFor, tupleText } from "./tuple-copy";
import { listingData as englishListingData } from "./tuple-copy/en-listing";

const order: Lang[] = ["en", "ar", "fr", "de", "it", "es", "ru"];

/** English listing copy; other locales load per language via tuple-copy. */
registerEnglishTuple("listingData", englishListingData);
export const listingCopy = englishListingData;
export type ListingCopyKey = keyof typeof listingCopy;

export function listingCopyFor(lang: SiteLang, key: ListingCopyKey): string {
  return localize(lang, (base) => tupleCopyFor(base, "listingData", key));
}

/**
 * Full seven-language record. Languages that have not loaded yet stay
 * empty rather than holding English, so a persisted record never presents
 * English as a translation; callers that persist records must load every
 * language first (loadAllTupleCopy).
 */
export function listingRecord(key: ListingCopyKey): Record<Lang, string> {
  return Object.fromEntries(
    order.map((lang) => [lang, tupleText(lang, "listingData", key) ?? ""]),
  ) as Record<Lang, string>;
}

/** Only known imported catalog records can use machine translations; owner text never falls back. */
export function importedText(record: Partial<Record<Lang, string>>, lang: SiteLang): string {
  if (!isExtraLang(lang)) return pick(record, lang);
  const key = (Object.keys(listingCopy) as ListingCopyKey[]).find(
    (key) => listingCopy[key] === record.en,
  );
  return key ? listingCopyFor(lang, key) : pick(record, lang);
}

/**
 * Imported photo captions such as "Siwa Palace gallery photo 12",
 * "About Siwa Palace photo 3" or "Siwa Palace eco-lodge hero" describe
 * nothing about the image and leak English into every other language.
 * Treat them as missing so callers show a localized descriptive fallback
 * (category or section title) as alt text and visible caption instead.
 */
const GENERIC_PHOTO_CAPTION = /(\bphoto\s+\d+|\bhero)\s*$/i;

export function isGenericPhotoCaption(text: string): boolean {
  return GENERIC_PHOTO_CAPTION.test(text.trim());
}

export function photoCaptionText(
  record: Partial<Record<Lang, string>>,
  lang: SiteLang,
  fallback: string,
): string {
  const text = importedText(record, lang).trim();
  if (!text || isGenericPhotoCaption(text)) return fallback;
  // A caption stored only in English (for example "Rooms at Siwa Palace")
  // falls back to English for Arabic and the extra languages. Showing it
  // leaks untranslated text into alt attributes and visible captions, so
  // use the localized descriptive fallback until a translation exists.
  // Known catalog captions still pass: importedText returns their real
  // translation, which differs from the stored English.
  const ownText = isExtraLang(lang) ? "" : record[lang]?.trim();
  const englishText = record.en?.trim();
  if (lang !== "en" && !ownText && englishText && text === englishText) return fallback;
  // Some imported records carry the English caption copied into the Arabic
  // slot, so an Arabic page can still resolve to pure English. Arabic text
  // must contain Arabic script; anything else is untranslated.
  if (lang === "ar" && !/[\u0600-\u06FF]/.test(text)) return fallback;
  // Same leak in reverse: an Arabic-only caption on the English page.
  const arabicText = record.ar?.trim();
  if (lang === "en" && !englishText && arabicText && text === arabicText) return fallback;
  return text;
}

export function listingValue(text: string, lang: SiteLang): string {
  const key = (Object.keys(listingCopy) as ListingCopyKey[]).find(
    (key) => listingCopy[key] === text,
  );
  return key ? listingCopyFor(lang, key) : "";
}

export function useListingCopy() {
  const { lang } = useI18n();
  return (key: ListingCopyKey) => listingCopyFor(lang, key);
}
