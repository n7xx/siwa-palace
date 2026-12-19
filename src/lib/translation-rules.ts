import type { Lang } from "./types";
import { EXTRA_LANGUAGES, type SiteLang } from "./locales";

/** Every language the public website offers: the seven hand-written ones plus the machine-translated extras. */
const HAND_WRITTEN: Lang[] = ["ar", "en", "fr", "de", "it", "es", "ru"];
export const ALL_SITE_LANGS: SiteLang[] = [...HAND_WRITTEN, ...EXTRA_LANGUAGES.map((l) => l.code)];

export type LocalizedText = Partial<Record<SiteLang, string>>;

/** Languages that still have no text for this field. */
export function missingSiteLangs(rec: LocalizedText): SiteLang[] {
  return ALL_SITE_LANGS.filter((code) => !rec[code]?.trim());
}

/**
 * Which languages to send for automatic translation from `source`.
 * Fill mode only touches empty languages, so wording the owner corrected by hand is never replaced.
 */
export function translationTargets(
  rec: LocalizedText,
  source: SiteLang,
  overwrite: boolean,
): SiteLang[] {
  if (!rec[source]?.trim()) return [];
  return ALL_SITE_LANGS.filter((code) => code !== source && (overwrite || !rec[code]?.trim()));
}

/** Merge translated text back, keeping only requested languages and non-empty answers. */
export function mergeTranslations<T extends LocalizedText>(
  rec: T,
  translated: Record<string, unknown>,
  targets: SiteLang[],
  maxLength?: number,
): T {
  const next: LocalizedText = { ...rec };
  for (const code of targets) {
    const value = translated[code];
    if (typeof value === "string" && value.trim()) {
      // A translation can run longer than its source; never let it
      // exceed the field cap the backend will enforce on save.
      next[code] = maxLength ? value.trim().slice(0, maxLength) : value.trim();
    }
  }
  return next as T;
}
