import type { Currency, Lang } from "./types";
import { intlLocale, isExtraLang, type SiteLang } from "./locales";

export const CURRENCIES: Currency[] = ["EGP", "USD", "EUR", "GBP"];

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

/** Convert an EGP amount to the display currency using configured demo rates. */
export function convertFromEGP(
  amountEGP: number,
  currency: Currency,
  rates: Record<Currency, number>,
): number {
  return amountEGP * (rates[currency] ?? 1);
}

export function formatMoney(
  amountEGP: number,
  currency: Currency,
  rates: Record<Currency, number>,
  lang: SiteLang,
): string {
  const converted = convertFromEGP(amountEGP, currency, rates);
  return new Intl.NumberFormat(localeFor(lang), {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "EGP" ? 0 : 2,
  }).format(converted);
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
