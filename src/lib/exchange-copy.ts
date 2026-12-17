import { useI18n } from "./i18n";
import { localize } from "@/lib/locales";
import { englishExchangeData, tupleCopyFor } from "./tuple-copy";

/** English exchange copy; other locales load per language via tuple-copy. */
export const copy = englishExchangeData;

export function useExchangeCopy() {
  const { lang } = useI18n();
  return (key: keyof typeof copy) =>
    localize(lang, (base) => tupleCopyFor(base, "exchangeData", key));
}
