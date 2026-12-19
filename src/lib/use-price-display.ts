import { useI18n } from "./i18n";
import { OPERATIONAL_CURRENCY, localeFor } from "./currency";
import { formatMinor } from "./booking/copy";

/** Operational prices are stored and shown in USD minor units only. */
export function usePriceDisplay() {
  const { lang } = useI18n();
  const convert = (usdMinor: number) => usdMinor;
  const price = (usdMinor: number) => formatMinor(usdMinor, lang, OPERATIONAL_CURRENCY);
  return {
    price,
    convert,
    currency: lang === "ar" ? "دولار أمريكي" : OPERATIONAL_CURRENCY,
    locale: localeFor(lang),
  };
}
