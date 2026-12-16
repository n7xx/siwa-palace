import type { Lang } from "./types";

/** Languages beyond the seven hand-written ones; machine-translated from English. */
export const EXTRA_LANGUAGES = [
  { code: "en-GB", label: "English (UK)", flag: "gb", intl: "en-GB" },
  { code: "nl", label: "Nederlands", flag: "nl", intl: "nl-NL" },
  { code: "es-AR", label: "Español (AR)", flag: "ar", intl: "es-AR" },
  { code: "es-MX", label: "Español (MX)", flag: "mx", intl: "es-MX" },
  { code: "pt-PT", label: "Português (PT)", flag: "pt", intl: "pt-PT" },
  { code: "pt-BR", label: "Português (BR)", flag: "br", intl: "pt-BR" },
  { code: "no", label: "Norsk", flag: "no", intl: "nb-NO" },
  { code: "fi", label: "Suomi", flag: "fi", intl: "fi-FI" },
  { code: "sv", label: "Svenska", flag: "se", intl: "sv-SE" },
  { code: "da", label: "Dansk", flag: "dk", intl: "da-DK" },
  { code: "cs", label: "Čeština", flag: "cz", intl: "cs-CZ" },
  { code: "hu", label: "Magyar", flag: "hu", intl: "hu-HU" },
  { code: "ro", label: "Română", flag: "ro", intl: "ro-RO" },
  { code: "ja", label: "日本語", flag: "jp", intl: "ja-JP" },
  { code: "zh-CN", label: "简体中文", flag: "cn", intl: "zh-CN" },
  { code: "zh-TW", label: "繁體中文", flag: "tw", intl: "zh-TW" },
  { code: "pl", label: "Polski", flag: "pl", intl: "pl-PL" },
  { code: "el", label: "Ελληνικά", flag: "gr", intl: "el-GR" },
  { code: "tr", label: "Türkçe", flag: "tr", intl: "tr-TR" },
  { code: "bg", label: "Български", flag: "bg", intl: "bg-BG" },
  { code: "ko", label: "한국어", flag: "kr", intl: "ko-KR" },
  { code: "lv", label: "Latviešu", flag: "lv", intl: "lv-LV" },
  { code: "uk", label: "Українська", flag: "ua", intl: "uk-UA" },
  { code: "hi", label: "हिन्दी", flag: "in", intl: "hi-IN" },
  { code: "id", label: "Bahasa Indonesia", flag: "id", intl: "id-ID" },
  { code: "ms", label: "Bahasa Malaysia", flag: "my", intl: "ms-MY" },
  { code: "th", label: "ภาษาไทย", flag: "th", intl: "th-TH" },
  { code: "et", label: "Eesti", flag: "ee", intl: "et-EE" },
  { code: "hr", label: "Hrvatski", flag: "hr", intl: "hr-HR" },
  { code: "lt", label: "Lietuvių", flag: "lt", intl: "lt-LT" },
  { code: "sk", label: "Slovenčina", flag: "sk", intl: "sk-SK" },
  { code: "sr", label: "Srpski", flag: "rs", intl: "sr-Latn-RS" },
  { code: "sl", label: "Slovenščina", flag: "si", intl: "sl-SI" },
  { code: "vi", label: "Tiếng Việt", flag: "vn", intl: "vi-VN" },
  { code: "tl", label: "Filipino", flag: "ph", intl: "fil-PH" },
  { code: "is", label: "Íslenska", flag: "is", intl: "is-IS" },
] as const;

export type ExtraLang = (typeof EXTRA_LANGUAGES)[number]["code"];
export type SiteLang = Lang | ExtraLang;

const EXTRA_CODES = new Set<string>(EXTRA_LANGUAGES.map((l) => l.code));
export function isExtraLang(lang: string): lang is ExtraLang {
  return EXTRA_CODES.has(lang);
}

/** Lazily loaded dictionaries: English source text -> translation. */
const loaders = import.meta.glob<{ default: Record<string, string> }>("./locales/*.json");
const dicts: Partial<Record<ExtraLang, Record<string, string>>> = {};

export async function loadExtraLang(lang: ExtraLang): Promise<void> {
  if (dicts[lang]) return;
  const load = loaders[`./locales/${lang}.json`];
  dicts[lang] = load ? (await load()).default : {};
}

/** Translate English interface text into an extra language; never falls back to English. */
export function tx(lang: ExtraLang, english: string): string {
  if (!english) return "";
  return dicts[lang]?.[english] ?? "";
}

/** Map a site language to the English source column used by the hand-written catalogs. */
export function baseOf(lang: SiteLang): Lang {
  return isExtraLang(lang) ? "en" : lang;
}

/** Wrap a base-language lookup so extra languages translate the English result. */
export function localize(lang: SiteLang, lookup: (base: Lang) => string): string {
  return isExtraLang(lang) ? tx(lang, lookup("en")) : lookup(lang);
}

const INTL: Record<Lang, string> = {
  ar: "ar-EG",
  en: "en-US",
  fr: "fr-FR",
  de: "de-DE",
  it: "it-IT",
  es: "es-ES",
  ru: "ru-RU",
};
export function intlLocale(lang: SiteLang): string {
  return isExtraLang(lang) ? EXTRA_LANGUAGES.find((l) => l.code === lang)!.intl : INTL[lang];
}
