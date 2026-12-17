import { useI18n } from "./i18n";
import { useStore } from "./store-context";
import { convertFromEGP, localeFor } from "./currency";
import { useExchangeRates } from "./use-exchange-rates";
import { formatMinor } from "./booking/copy";

/** Presentation only: never writes converted values back into bookings. */
export function usePriceDisplay(indicative = false) {
  const { currency, lang } = useI18n();
  const { data } = useStore();
  const live = useExchangeRates(indicative);
  const rates = indicative ? live.data?.rates : data.settings.demoRates;
  const convert = (egpMinor: number) =>
    currency === "EGP" ? egpMinor : rates ? convertFromEGP(egpMinor, currency, rates) : undefined;
  const price = (egpMinor: number) => {
    const minor = convert(egpMinor);
    if (minor === undefined) return `— ${currency}`;
    return `${indicative && currency !== "EGP" ? "≈ " : ""}${formatMinor(minor, lang, currency)}`;
  };
  return { price, convert, currency, locale: localeFor(lang) };
}
