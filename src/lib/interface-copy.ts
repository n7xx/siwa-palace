import { useI18n } from "./i18n";
import { localize, type SiteLang } from "@/lib/locales";
import { englishInterfaceData, hasInterfaceKey, tupleText } from "./tuple-copy";

/** English interface copy; other locales load per language via tuple-copy. */
export const interfaceText = englishInterfaceData;

export function interfaceCopy(lang: SiteLang, key: string): string {
  // Missing copy falls back to the English interface text (then the key
  // itself, which is English source text) instead of a blank label.
  const known = hasInterfaceKey(key);
  if (!known) {
    return localize(lang, (base) => tupleText(base, "interfaceData", "Missing translation") ?? "");
  }
  return (
    localize(lang, (base) => tupleText(base, "interfaceData", key) ?? "") ||
    englishInterfaceData[key as keyof typeof englishInterfaceData] ||
    key
  );
}

export function useInterfaceCopy() {
  const { lang } = useI18n();
  return (key: string) => interfaceCopy(lang, key);
}

/**
 * Owner-entered labels (beds, amenities): use the catalog translation when
 * one exists, otherwise the owner's own words. Bed labels typed with
 * different case or punctuation ("1 Double Bed", "king-bed") still match
 * the catalog, so Arabic pages never show the English bed label.
 */
export function ownerLabel(lang: SiteLang, text: string): string {
  const key = text.trim();
  if (!key) return "";
  if (hasInterfaceKey(key)) return interfaceCopy(lang, key);
  const normalized = key
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[.!]+$/, "")
    .trim();
  const catalogKey = Object.keys(interfaceText).find(
    (candidate) => candidate.toLowerCase() === normalized,
  );
  return catalogKey ? interfaceCopy(lang, catalogKey) : key;
}
