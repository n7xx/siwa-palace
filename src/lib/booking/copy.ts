import { useI18n } from "../i18n";
import { formatCount, localize, intlLocale, type SiteLang } from "@/lib/locales";
import { bookingText, englishBookingDict } from "./copy-loader";

export const en: Record<string, string> = englishBookingDict;

export function bookingCopy(lang: SiteLang, key: string): string {
  return localize(lang, (base) => bookingText(base, key));
}

export function useBc(): (key: string) => string {
  const { lang } = useI18n();
  return (key: string) => bookingCopy(lang, key);
}

/** Format USD minor units. The legacy currency argument is ignored so no other operational currency can leak into the UI. */
export function formatMinor(minor: number, lang: SiteLang, _currency = "USD"): string {
  return new Intl.NumberFormat(intlLocale(lang), {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

/** Count label with CLDR plural form for nights/guests in the dashboard. */
export function bookingCount(
  lang: SiteLang,
  count: number,
  key: "bk.results.nights" | "bk.search.guests",
): string {
  return formatCount(lang, count, {
    one: bookingCopy(lang, `${key}.one`),
    two: bookingCopy(lang, `${key}.two`),
    few: bookingCopy(lang, `${key}.few`),
    many: bookingCopy(lang, `${key}.many`),
    other: bookingCopy(lang, key),
  });
}
