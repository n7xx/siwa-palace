import type { Currency, Lang } from "./types";
import { intlLocale, isExtraLang, type SiteLang } from "./locales";

/** The only operational currency for prices, bookings and payments. */
export const OPERATIONAL_CURRENCY = "USD" as const;
/** Currencies available only inside the dashboard converter. */
export const CONVERTER_CURRENCIES: Currency[] = ["USD", "EGP", "EUR", "GBP"];

const localeMap: Record<Lang, string> = {
  ar: "ar-EG-u-nu-latn",
  en: "en-GB",
  fr: "fr-FR",
  de: "de-DE",
  it: "it-IT",
  es: "es-ES",
  ru: "ru-RU",
};

export function localeFor(lang: SiteLang): string {
  return isExtraLang(lang) ? intlLocale(lang) : localeMap[lang];
}

export function formatMoney(amountUSD: number, lang: SiteLang): string {
  // One Arabic form everywhere ("2.28 دولار أمريكي"). Intl currency
  // formatting yields a bidi-marked "2.28 US$" that scrambles inside
  // RTL sentences, which is exactly what the audit flagged on /book.
  if (lang === "ar") {
    const amount = new Intl.NumberFormat(localeFor(lang), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amountUSD);
    return `${amount} دولار أمريكي`;
  }
  return new Intl.NumberFormat(localeFor(lang), {
    style: "currency",
    currency: OPERATIONAL_CURRENCY,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amountUSD);
}

export function formatDate(iso: string, lang: SiteLang): string {
  return new Intl.DateTimeFormat(localeFor(lang), {
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(iso + "T00:00:00"));
}

export function nightsBetween(checkIn: string, checkOut: string): number {
  const a = new Date(checkIn + "T00:00:00").getTime();
  const b = new Date(checkOut + "T00:00:00").getTime();
  return Math.round((b - a) / 86400000);
}
