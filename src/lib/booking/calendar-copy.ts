import { useEffect, useState } from "react";
import { enUS, type Locale } from "date-fns/locale";
import { useI18n } from "@/lib/i18n";
import { localize, type SiteLang } from "@/lib/locales";
import { calendarText } from "./copy-loader";

export type CalendarCopyKey =
  | "title"
  | "available"
  | "booked"
  | "remaining"
  | "saveError"
  | "occupied"
  | "selected"
  | "arrival"
  | "departure"
  | "reset"
  | "continue"
  | "invalid"
  | "empty"
  | "category";

export function useCalendarCopy() {
  const { lang } = useI18n();
  return (key: CalendarCopyKey) => localize(lang, (base) => calendarText(base, key));
}

/**
 * date-fns locales load on demand, one chunk per language, instead of all
 * forty shipping with the calendar. English is the fallback until the
 * active language's locale arrives.
 */
const LOCALE_LOADERS: Partial<Record<SiteLang, () => Promise<Locale>>> = {
  ar: () => import("date-fns/locale/ar").then((m) => m.ar),
  fr: () => import("date-fns/locale/fr").then((m) => m.fr),
  de: () => import("date-fns/locale/de").then((m) => m.de),
  it: () => import("date-fns/locale/it").then((m) => m.it),
  es: () => import("date-fns/locale/es").then((m) => m.es),
  ru: () => import("date-fns/locale/ru").then((m) => m.ru),
  "en-GB": () => import("date-fns/locale/en-GB").then((m) => m.enGB),
  nl: () => import("date-fns/locale/nl").then((m) => m.nl),
  "es-AR": () => import("date-fns/locale/es").then((m) => m.es),
  "es-MX": () => import("date-fns/locale/es").then((m) => m.es),
  "pt-PT": () => import("date-fns/locale/pt").then((m) => m.pt),
  "pt-BR": () => import("date-fns/locale/pt-BR").then((m) => m.ptBR),
  no: () => import("date-fns/locale/nb").then((m) => m.nb),
  fi: () => import("date-fns/locale/fi").then((m) => m.fi),
  sv: () => import("date-fns/locale/sv").then((m) => m.sv),
  da: () => import("date-fns/locale/da").then((m) => m.da),
  cs: () => import("date-fns/locale/cs").then((m) => m.cs),
  hu: () => import("date-fns/locale/hu").then((m) => m.hu),
  ro: () => import("date-fns/locale/ro").then((m) => m.ro),
  ja: () => import("date-fns/locale/ja").then((m) => m.ja),
  "zh-CN": () => import("date-fns/locale/zh-CN").then((m) => m.zhCN),
  "zh-TW": () => import("date-fns/locale/zh-TW").then((m) => m.zhTW),
  pl: () => import("date-fns/locale/pl").then((m) => m.pl),
  el: () => import("date-fns/locale/el").then((m) => m.el),
  tr: () => import("date-fns/locale/tr").then((m) => m.tr),
  bg: () => import("date-fns/locale/bg").then((m) => m.bg),
  ko: () => import("date-fns/locale/ko").then((m) => m.ko),
  lv: () => import("date-fns/locale/lv").then((m) => m.lv),
  uk: () => import("date-fns/locale/uk").then((m) => m.uk),
  hi: () => import("date-fns/locale/hi").then((m) => m.hi),
  id: () => import("date-fns/locale/id").then((m) => m.id),
  ms: () => import("date-fns/locale/ms").then((m) => m.ms),
  th: () => import("date-fns/locale/th").then((m) => m.th),
  et: () => import("date-fns/locale/et").then((m) => m.et),
  hr: () => import("date-fns/locale/hr").then((m) => m.hr),
  lt: () => import("date-fns/locale/lt").then((m) => m.lt),
  sk: () => import("date-fns/locale/sk").then((m) => m.sk),
  sr: () => import("date-fns/locale/sr-Latn").then((m) => m.srLatn),
  sl: () => import("date-fns/locale/sl").then((m) => m.sl),
  vi: () => import("date-fns/locale/vi").then((m) => m.vi),
  is: () => import("date-fns/locale/is").then((m) => m.is),
};

const loadedLocales = new Map<SiteLang, Locale>();

export async function loadCalendarLocale(lang: SiteLang): Promise<Locale> {
  const cached = loadedLocales.get(lang);
  if (cached) return cached;
  const loader = LOCALE_LOADERS[lang];
  if (!loader) return enUS;
  const locale = await loader();
  loadedLocales.set(lang, locale);
  return locale;
}

export function useCalendarLocale(): Locale {
  const { lang } = useI18n();
  const [locale, setLocale] = useState<Locale>(() => loadedLocales.get(lang) ?? enUS);
  useEffect(() => {
    let cancelled = false;
    const cached = loadedLocales.get(lang);
    if (cached) {
      setLocale(cached);
      return;
    }
    void loadCalendarLocale(lang)
      .then((loaded) => {
        if (!cancelled) setLocale(loaded);
      })
      .catch(() => {
        if (!cancelled) setLocale(enUS);
      });
    return () => {
      cancelled = true;
    };
  }, [lang]);
  return locale;
}
