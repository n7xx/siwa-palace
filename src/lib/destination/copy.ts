import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import type { SiteLang } from '@/lib/locales';
import source from './copy.json';

type Dictionary = Record<string, string>;
const catalogs: Partial<Record<SiteLang, Dictionary>> = { en: source.en, ar: source.ar };
const loaders = import.meta.glob<{ default: Dictionary }>('./translations/*.json');
const pending = new Map<SiteLang, Promise<void>>();

async function load(lang: SiteLang): Promise<void> {
  if (catalogs[lang]) return;
  const existing = pending.get(lang);
  if (existing) return existing;
  const loader = loaders[`./translations/${lang}.json`];
  if (!loader) throw new Error(`Destination catalog missing for ${lang}`);
  const request = loader().then(module => { catalogs[lang] = module.default; }).finally(() => { pending.delete(lang); });
  pending.set(lang, request);
  return request;
}

/** Separate lazy editorial catalogs keep the expanded guide out of other pages. */
export function useDestinationCopy() {
  const { lang } = useI18n();
  const [, refresh] = useState(0);
  const [failed, setFailed] = useState<SiteLang | null>(null);
  useEffect(() => {
    let active = true;
    void load(lang).then(() => { if (active) refresh(value => value + 1); }).catch(() => { if (active) setFailed(lang); });
    return () => { active = false; };
  }, [lang]);
  const dictionary = catalogs[lang];
  return { ready: Boolean(dictionary), failed: failed === lang, text: (key: string) => dictionary?.[key] ?? '' };
}