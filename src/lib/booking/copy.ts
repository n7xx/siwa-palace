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

/**
 * Format USD minor units. The legacy currency argument is ignored so no
 * other operational currency can leak into the UI: prices and payments
 * are USD only, never EGP. Arabic gets one stable form
 * ("2.28 دولار أمريكي") instead of the bidi-marked "2.28 US$" that
 * Intl produces and that renders scrambled inside RTL text.
 */
export function formatMinor(minor: number, lang: SiteLang, _currency = "USD"): string {
  if (lang === "ar") {
    const amount = new Intl.NumberFormat(intlLocale(lang), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(minor / 100);
    return `${amount} دولار أمريكي`;
  }
  return new Intl.NumberFormat(intlLocale(lang), {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

/** Count label with CLDR plural form (1 night / 2 nights, ليلة / ليلتان / 3 ليالٍ). */
export function bookingCount(
  lang: SiteLang,
  count: number,
  key:
    | "bk.results.nights"
    | "bk.search.guests"
    | "bk.search.rooms"
    | "bk.search.adults"
    | "bk.search.children",
): string {
  // Arabic dual/one forms already carry the number (ليلتان / ليلة واحدة);
  // prefixing the numeral would read "2 ليلتان".
  if (lang === "ar" && (count === 1 || count === 2)) {
    return bookingCopy(lang, `${key}.${count === 1 ? "one" : "two"}`);
  }
  return formatCount(lang, count, {
    one: bookingCopy(lang, `${key}.one`),
    two: bookingCopy(lang, `${key}.two`),
    few: bookingCopy(lang, `${key}.few`),
    many: bookingCopy(lang, `${key}.many`),
    // The base key is a field label ("Rooms"), not a counted noun, so the
    // CLDR "other" category (English plurals) uses the many form, and
    // Arabic zero ("0 أطفال") uses the few form.
    other: bookingCopy(lang, `${key}.many`),
    zero: bookingCopy(lang, `${key}.few`),
  });
}
