import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Lang } from "./types";
import { EXTRA_LANGUAGES, isExtraLang, loadExtraLang, localize, type SiteLang } from "./locales";
import { dict as enDict } from "./i18n-dicts/en";
import { dict as arDict } from "./i18n-dicts/ar";
import { loadTupleCopy } from "./tuple-copy";
import { loadBookingCopy } from "./booking/copy-loader";
export type { SiteLang } from "./locales";

export const LANGUAGES: { code: Lang; label: string; dir: "ltr" | "rtl" }[] = [
  { code: "ar", label: "العربية", dir: "rtl" },
  { code: "en", label: "English", dir: "ltr" },
  { code: "fr", label: "Français", dir: "ltr" },
  { code: "de", label: "Deutsch", dir: "ltr" },
  { code: "it", label: "Italiano", dir: "ltr" },
  { code: "es", label: "Español", dir: "ltr" },
  { code: "ru", label: "Русский", dir: "ltr" },
];

type Dict = Record<string, string>;

/** English is the SSR and fallback catalog, so it ships in the main bundle. */
export const en: Dict = enDict;

/**
 * The other hand-written catalogs load on demand, one chunk per language,
 * instead of every visitor downloading all seven. A language only becomes
 * active after its catalog has loaded, so pages never mix languages.
 */
const DICTS: Partial<Record<Lang, Dict>> = { en, ar: arDict };
const BASE_LOADERS: Record<Exclude<Lang, "en">, () => Promise<{ dict: Dict }>> = {
  ar: () => import("./i18n-dicts/ar"),
  fr: () => import("./i18n-dicts/fr"),
  de: () => import("./i18n-dicts/de"),
  it: () => import("./i18n-dicts/it"),
  es: () => import("./i18n-dicts/es"),
  ru: () => import("./i18n-dicts/ru"),
};

export async function loadBaseLang(lang: Lang): Promise<void> {
  if (lang === "en") return;
  // Catalog and tuple copy load together; the language only activates after
  // both arrive, so interface/site copy never lags behind the catalog.
  const [loaded] = await Promise.all([
    DICTS[lang] ? Promise.resolve(null) : BASE_LOADERS[lang as Exclude<Lang, "en">](),
    loadTupleCopy(lang),
    loadBookingCopy(lang),
  ]);
  if (loaded) DICTS[lang] = loaded.dict;
}

/** Every selectable interface language, hand-written ones first. */
export const ALL_LANGUAGES: {
  code: SiteLang;
  label: string;
  flag: string;
  dir: "ltr" | "rtl";
  machine: boolean;
}[] = [
  { code: "ar", label: "العربية (مصر)", flag: "eg", dir: "rtl", machine: false },
  { code: "en", label: "English (US)", flag: "us", dir: "ltr", machine: false },
  { code: "fr", label: "Français", flag: "fr", dir: "ltr", machine: false },
  { code: "de", label: "Deutsch", flag: "de", dir: "ltr", machine: false },
  { code: "it", label: "Italiano", flag: "it", dir: "ltr", machine: false },
  { code: "es", label: "Español", flag: "es", dir: "ltr", machine: false },
  { code: "ru", label: "Русский", flag: "ru", dir: "ltr", machine: false },
  ...EXTRA_LANGUAGES.map((l) => ({
    code: l.code as SiteLang,
    label: l.label,
    flag: l.flag,
    dir: ("rtl" in l && l.rtl ? "rtl" : "ltr") as "ltr" | "rtl",
    machine: true,
  })),
];

interface I18nCtx {
  lang: SiteLang;
  setLang: (l: SiteLang) => void;
  t: (key: string) => string;
  dir: "ltr" | "rtl";
}

const Ctx = createContext<I18nCtx | null>(null);
const LANG_KEY = "siwapalace.lang";

function readStored<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    if (v && (valid as readonly string[]).includes(v)) return v as T;
  } catch {
    /* ignore */
  }
  return fallback;
}

export function I18nProvider({
  children,
  initialLang = "en",
}: {
  children: ReactNode;
  initialLang?: SiteLang;
}) {
  const [lang, setLangState] = useState<SiteLang>(initialLang);

  useEffect(() => {
    const queryLang = new URLSearchParams(window.location.search).get("lang");
    const stored =
      queryLang && ALL_LANGUAGES.some((l) => l.code === queryLang)
        ? (queryLang as SiteLang)
        : readStored<SiteLang>(
            LANG_KEY,
            ALL_LANGUAGES.map((l) => l.code),
            "en",
          );
    try {
      localStorage.setItem(LANG_KEY, stored);
    } catch {
      /* ignore */
    }
    if (isExtraLang(stored)) void loadExtraLang(stored).then(() => setLangState(stored));
    else if (stored === "en") setLangState(stored);
    else
      void loadBaseLang(stored)
        .then(() => setLangState(stored))
        .catch(() => {
          /* Keep English rather than activating a language with no catalog. */
        });
    try {
      localStorage.removeItem("siwapalace.currency");
    } catch {
      /* ignore */
    }
  }, []);

  const dir = ALL_LANGUAGES.find((l) => l.code === lang)?.dir ?? "ltr";

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
  }, [lang, dir]);

  const setLang = (l: SiteLang) => {
    try {
      localStorage.setItem(LANG_KEY, l);
      const url = new URL(window.location.href);
      if (l === "en") url.searchParams.delete("lang");
      else url.searchParams.set("lang", l);
      window.history.replaceState(window.history.state, "", url);
    } catch {
      /* ignore */
    }
    if (isExtraLang(l)) void loadExtraLang(l).then(() => setLangState(l));
    else if (l === "en") setLangState(l);
    else
      void loadBaseLang(l)
        .then(() => setLangState(l))
        .catch(() => {
          /* Keep the current language rather than mixing in a missing catalog. */
        });
  };
  const t = (key: string): string =>
    localize(lang, (b) => DICTS[b]?.[key] ?? "") ||
    en[key] ||
    localize(lang, (b) => DICTS[b]?.["admin.missingTranslation"] ?? "") ||
    "Missing translation";

  return <Ctx.Provider value={{ lang, setLang, t, dir }}>{children}</Ctx.Provider>;
}

const FALLBACK_CTX: I18nCtx = {
  lang: "en",
  setLang: () => {},
  t: (key) => en[key] ?? key,
  dir: "ltr",
};

export function useI18n(): I18nCtx {
  // Fall back to a safe English context instead of crashing the whole tree
  // if a component ever renders outside the provider (e.g. during HMR).
  return useContext(Ctx) ?? FALLBACK_CTX;
}

/** Never substitute another language for missing editorial translations. */
export function pick(rec: Partial<Record<Lang, string>>, lang: SiteLang): string {
  return (rec as Partial<Record<SiteLang, string>>)[lang]?.trim() || "";
}

/**
 * Admin labels must never expose a database id when the owner has not
 * translated a room/rate name yet: use the active language, then English,
 * then any entered language, then the caller's generic label.
 */
export function pickAdminName(
  rec: Partial<Record<Lang, string>>,
  lang: SiteLang,
  fallback = "",
): string {
  return (
    pick(rec, lang) ||
    rec.en?.trim() ||
    Object.values(rec)
      .find((v) => v?.trim())
      ?.trim() ||
    fallback
  );
}

/** List languages missing a non-empty value for a localized record. */
export function missingLangs(rec: Partial<Record<Lang, string>>): Lang[] {
  return LANGUAGES.map((l) => l.code).filter((c) => !rec[c]?.trim());
}
