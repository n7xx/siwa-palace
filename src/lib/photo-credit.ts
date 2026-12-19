import { interfaceCopy } from "./interface-copy";
import type { SiteLang } from "./locales";

/**
 * Localize the fixed words in a photo credit ("Photo: X, Pexels License,
 * via Pexels") while keeping author names and licence codes untouched, so
 * Arabic pages do not show an English credit line.
 */
export function localizePhotoCredit(credit: string, lang: SiteLang): string {
  return credit
    .replace(/^Photo:\s*/, `${interfaceCopy(lang, "Photo")}: `)
    .replace(/Pexels License/g, interfaceCopy(lang, "Pexels License"))
    .replace(/public domain/g, interfaceCopy(lang, "public domain"))
    .replace(/, via /g, `, ${interfaceCopy(lang, "via")} `);
}

/** Known listing address spellings, compared without case or punctuation. */
function normalizeAddress(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const KNOWN_LISTING_ADDRESSES = new Set([
  normalizeAddress("Marsa Matrouh–Siwa Road, 51714 Siwa, Egypt"),
  normalizeAddress("Marsa Matrouh-Siwa Road 51714 Siwa Egypt"),
  normalizeAddress("Siwa Palace, Siwa Oasis, Egypt"),
]);

/**
 * The owner address, unless it is a known English listing spelling, in
 * which case the caller shows its localized location line instead.
 */
export function ownerAddressOrNull(address: string | undefined | null): string | null {
  const value = address?.trim();
  if (!value || KNOWN_LISTING_ADDRESSES.has(normalizeAddress(value))) return null;
  return value;
}
