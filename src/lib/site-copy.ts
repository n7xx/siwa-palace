import { useI18n } from "./i18n";
import { localize, type SiteLang } from "./locales";
import { englishSiteData, tupleText } from "./tuple-copy";

/**
 * Public-site editorial copy. English ships in the main bundle for SSR and
 * as the source text extra locales translate from; the other six authored
 * languages load per locale via tuple-copy. Only destination facts that are
 * publicly documented and the property's own name/location appear here, no
 * invented hotel facts.
 */
export const COPY = englishSiteData;

export type CopyKey = keyof typeof COPY;

export function copyFor(lang: SiteLang, key: CopyKey): string {
  // Editorial copy never substitutes English for a missing translation;
  // callers provide a localized generic fallback where one is required.
  return localize(
    lang,
    (base) => {
      const text = tupleText(base, "siteData", key) || "";
      return base === "ru"
        ? text
            .replaceAll("Siwa Palace Ecolodges Houses", "Экологичный отель Сива Палас")
            .replaceAll("Siwa Palace", "Сива Палас")
            .replaceAll("XIII", "13")
        : text;
    },
    false,
  );
}

export function useCopy() {
  const { lang } = useI18n();
  return (key: CopyKey) => copyFor(lang, key);
}
