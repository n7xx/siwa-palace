import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { SiteLang } from "@/lib/locales";
import source from "./copy.json";

type Dictionary = Record<string, string>;
const catalogs: Partial<Record<SiteLang, Dictionary>> = { en: source.en, ar: source.ar };
const loaders = import.meta.glob<{ default: Dictionary }>("./translations/*.json");
const pending = new Map<SiteLang, Promise<void>>();

/** Languages with a dedicated destination catalog, including en/ar. */
export const DESTINATION_CATALOG_LANGS: SiteLang[] = [
  "en",
  "ar",
  ...Object.keys(loaders)
    .map((path) => path.replace("./translations/", "").replace(".json", "") as SiteLang)
    .sort(),
];

/**
 * Resolve the catalog that will actually render for a selected language.
 * Supported languages without a dedicated destination catalog, and invalid
 * runtime values, explicitly fall back to the English catalog instead of
 * crashing the guide. The selected site language itself is not changed.
 */
export function destinationCatalogLang(lang: unknown): SiteLang {
  if (typeof lang !== "string") return "en";
  return DESTINATION_CATALOG_LANGS.includes(lang as SiteLang) ? (lang as SiteLang) : "en";
}

export function isDestinationFallback(lang: unknown): boolean {
  return destinationCatalogLang(lang) !== lang;
}

async function load(lang: SiteLang): Promise<void> {
  if (catalogs[lang]) return;
  const existing = pending.get(lang);
  if (existing) return existing;
  const loader = loaders[`./translations/${lang}.json`];
  if (!loader) return;
  const request = loader()
    .then((module) => {
      catalogs[lang] = module.default;
    })
    .finally(() => {
      pending.delete(lang);
    });
  pending.set(lang, request);
  return request;
}

/** Load and return the effective destination catalog for any selected language. */
export async function loadDestinationCatalog(lang: unknown): Promise<{
  catalogLang: SiteLang;
  dictionary: Dictionary;
  fallback: boolean;
}> {
  const catalogLang = destinationCatalogLang(lang);
  await load(catalogLang);
  return {
    catalogLang,
    dictionary: catalogs[catalogLang] ?? source.en,
    fallback: catalogLang !== lang,
  };
}

/** Separate lazy editorial catalogs keep the expanded guide out of other pages. */
export function useDestinationCopy() {
  const { lang } = useI18n();
  const catalogLang = destinationCatalogLang(lang);
  const [, refresh] = useState(0);
  const [failed, setFailed] = useState<SiteLang | null>(null);
  useEffect(() => {
    let active = true;
    void load(catalogLang)
      .then(() => {
        if (active) refresh((value) => value + 1);
      })
      .catch(() => {
        if (active) setFailed(catalogLang);
      });
    return () => {
      active = false;
    };
  }, [catalogLang]);
  const dictionary = catalogs[catalogLang];
  return {
    ready: Boolean(dictionary),
    failed: failed === catalogLang,
    catalogLang,
    fallback: catalogLang !== lang,
    text: (key: string) => dictionary?.[key] ?? "",
  };
}
