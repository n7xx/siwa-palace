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

/** Owner-entered labels (beds, amenities): use the catalog translation when one exists, otherwise the owner's own words. */
export function ownerLabel(lang: SiteLang, text: string): string {
  const key = text.trim();
  if (!key) return "";
  return hasInterfaceKey(key) ? interfaceCopy(lang, key) : key;
}
