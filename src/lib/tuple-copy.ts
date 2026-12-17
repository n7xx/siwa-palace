import type { Lang } from "./types";
import { interfaceData as enInterface, siteData as enSite } from "./tuple-copy/en";

/**
 * Interface and site copy split per locale, following the i18n catalog
 * pattern from PR 29. English is the SSR and fallback copy, so it ships in
 * the main bundle; the other six languages load on demand, one chunk each,
 * instead of every visitor downloading all seven. A language only becomes
 * active after its copy has loaded (see loadBaseLang in i18n.tsx), so pages
 * never mix languages.
 */
export const englishInterfaceData = enInterface;
export const englishSiteData = enSite;

type CopyData = {
  interfaceData: Record<string, string>;
  siteData: Record<string, string>;
};

const DATA: Partial<Record<Lang, CopyData>> = {
  en: { interfaceData: enInterface, siteData: enSite },
};

const LOADERS: Record<Exclude<Lang, "en">, () => Promise<CopyData>> = {
  ar: () => import("./tuple-copy/ar"),
  fr: () => import("./tuple-copy/fr"),
  de: () => import("./tuple-copy/de"),
  it: () => import("./tuple-copy/it"),
  es: () => import("./tuple-copy/es"),
  ru: () => import("./tuple-copy/ru"),
};

export async function loadTupleCopy(lang: Lang): Promise<void> {
  if (DATA[lang]) return;
  DATA[lang] = await LOADERS[lang as Exclude<Lang, "en">]();
}

export function tupleText(
  lang: Lang,
  kind: "interfaceData" | "siteData",
  key: string,
): string | undefined {
  return DATA[lang]?.[kind][key];
}

export function hasInterfaceKey(key: string): boolean {
  return key in enInterface;
}
