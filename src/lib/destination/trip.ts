import { useEffect, useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { SiteLang } from "@/lib/locales";
import english from "./trip/en.json";

export interface TripCopy {
  brand: string;
  tagline: string;
  slogan: string;
  title: string;
  days: { title: string; items: string[] }[];
  featuresTitle: string;
  features: string[];
  safariNote: string;
}

const catalogs: Partial<Record<SiteLang, TripCopy>> = { en: english };
const loaders = import.meta.glob<{ default: TripCopy }>("./trip/*.json");
const pending = new Map<SiteLang, Promise<void>>();

/**
 * Poster trip copy ships for every supported site language (the seven
 * hand-written catalogs plus all 36 extra locales), one lazy chunk each,
 * so the itinerary never falls back to English for a supported language.
 * Only an unknown runtime value falls back to English.
 */
export const TRIP_CATALOG_LANGS: SiteLang[] = Object.keys(loaders)
  .map((path) => path.replace("./trip/", "").replace(".json", "") as SiteLang)
  .sort();

export function tripCatalogLang(lang: unknown): SiteLang {
  if (typeof lang !== "string") return "en";
  return TRIP_CATALOG_LANGS.includes(lang as SiteLang) ? (lang as SiteLang) : "en";
}

export function isTripFallback(lang: unknown): boolean {
  return tripCatalogLang(lang) !== lang;
}

async function load(lang: SiteLang): Promise<void> {
  if (catalogs[lang]) return;
  const existing = pending.get(lang);
  if (existing) return existing;
  const loader = loaders[`./trip/${lang}.json`];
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

/** Load and return the effective trip catalog for any selected language. */
export async function loadTripCatalog(lang: unknown): Promise<{
  catalogLang: SiteLang;
  copy: TripCopy;
  fallback: boolean;
}> {
  const catalogLang = tripCatalogLang(lang);
  await load(catalogLang);
  return {
    catalogLang,
    copy: catalogs[catalogLang] ?? english,
    fallback: catalogLang !== lang,
  };
}

/**
 * Trip copy for the active language. English renders immediately while the
 * selected language chunk loads, then swaps in place; the section is never
 * blank and never presents English as a translation once loaded.
 */
export function useTripCopy(): { copy: TripCopy; catalogLang: SiteLang; fallback: boolean } {
  const { lang } = useI18n();
  const catalogLang = tripCatalogLang(lang);
  const [, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    void load(catalogLang)
      .then(() => {
        if (active) refresh((value) => value + 1);
      })
      .catch(() => {
        /* Keep the English poster copy rather than blanking the section. */
      });
    return () => {
      active = false;
    };
  }, [catalogLang]);
  return {
    copy: catalogs[catalogLang] ?? english,
    catalogLang,
    fallback: catalogLang !== lang,
  };
}
