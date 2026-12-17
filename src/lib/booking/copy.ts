import { useI18n } from "../i18n";
import { localize, intlLocale, type SiteLang } from "@/lib/locales";
import { bookingText, englishBookingDict } from "./copy-loader";

export const en: Record<string, string> = englishBookingDict;

export function bookingCopy(lang: SiteLang, key: string): string {
  return localize(lang, (base) => bookingText(base, key));
}

export function useBc(): (key: string) => string {
  const { lang } = useI18n();
  return (key: string) => bookingCopy(lang, key);
}

/** Format actual minor units, without converting or rounding away cents. */
export function formatMinor(minor: number, lang: SiteLang, currency = "EGP"): string {
  return new Intl.NumberFormat(intlLocale(lang), {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}
