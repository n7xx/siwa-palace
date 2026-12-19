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
 * different case or punctuation ("1 Double Bed", "king-bed"), shorthand
 * without the word bed ("1 queen"), other counts ("2 queen beds"), or
 * combinations ("1 queen bed + 1 single bed") still match the catalog,
 * so Arabic pages never show the English bed label.
 */
function ownerSegment(lang: SiteLang, segment: string): string {
  const key = segment.trim();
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
  if (catalogKey) return interfaceCopy(lang, catalogKey);
  const bed = normalized.match(/^(\d+)?\s*(single|double|king|queen|twin|bunk|sofa)(?:\s+beds?)?$/);
  if (bed) {
    const count = bed[1] ? Number(bed[1]) : undefined;
    const type = bed[2]!;
    if (count === undefined) {
      return interfaceCopy(
        lang,
        type === "twin" ? "Twin beds" : `${type.charAt(0).toUpperCase()}${type.slice(1)} bed`,
      );
    }
    if (count === 1) {
      const singular = `1 ${type} bed`;
      return hasInterfaceKey(singular)
        ? interfaceCopy(lang, singular)
        : interfaceCopy(lang, `${type.charAt(0).toUpperCase()}${type.slice(1)} bed`);
    }
    const counted = `${count} ${type} beds`;
    if (hasInterfaceKey(counted)) return interfaceCopy(lang, counted);
    const pluralType = type === "twin" ? "single" : type;
    return `${count} ${interfaceCopy(lang, `${pluralType} beds`)}`;
  }
  return key;
}

export function ownerLabel(lang: SiteLang, text: string): string {
  const key = text.trim();
  if (!key) return "";
  if (hasInterfaceKey(key)) return interfaceCopy(lang, key);
  const segments = key.split(/\s*(?:\+|&|\band\b)\s*/i).filter(Boolean);
  if (segments.length > 1) {
    return segments.map((segment) => ownerSegment(lang, segment)).join(" + ");
  }
  return ownerSegment(lang, key);
}
