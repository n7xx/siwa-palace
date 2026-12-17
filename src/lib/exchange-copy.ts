import { useI18n } from "./i18n";
import { localize } from "@/lib/locales";
import { registerEnglishTuple, tupleCopyFor } from "./tuple-copy";
import { exchangeData as englishExchangeData } from "./tuple-copy/en-exchange";

/** English exchange copy; other locales load per language via tuple-copy. */
registerEnglishTuple("exchangeData", englishExchangeData);
export const copy = englishExchangeData;

export function useExchangeCopy() {
  const { lang } = useI18n();
  return (key: keyof typeof copy) =>
    localize(lang, (base) => tupleCopyFor(base, "exchangeData", key));
}
