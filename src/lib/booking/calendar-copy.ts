import { useEffect, useState } from "react";
import { enUS } from "react-day-picker/locale/en-US";
import type { DayPickerLocale } from "react-day-picker";
type Locale = DayPickerLocale;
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
 * DayPicker locales load on demand, one chunk per language, instead of all
 * forty shipping with the calendar. English is the fallback until the
 * active language's locale arrives.
 */
const LOCALE_LOADERS: Partial<Record<SiteLang, () => Promise<Locale>>> = {
  ar: () => import("react-day-picker/locale/ar").then((m) => m.ar),
  fr: () => import("react-day-picker/locale/fr").then((m) => m.fr),
  de: () => import("react-day-picker/locale/de").then((m) => m.de),
  it: () => import("react-day-picker/locale/it").then((m) => m.it),
  es: () => import("react-day-picker/locale/es").then((m) => m.es),
  ru: () => import("react-day-picker/locale/ru").then((m) => m.ru),
  "en-GB": () => import("react-day-picker/locale/en-GB").then((m) => m.enGB),
  nl: () => import("react-day-picker/locale/nl").then((m) => m.nl),
  "es-AR": () => import("react-day-picker/locale/es").then((m) => m.es),
  "es-MX": () => import("react-day-picker/locale/es").then((m) => m.es),
  "pt-PT": () => import("react-day-picker/locale/pt").then((m) => m.pt),
  "pt-BR": () => import("react-day-picker/locale/pt-BR").then((m) => m.ptBR),
  no: () => import("react-day-picker/locale/nb").then((m) => m.nb),
  fi: () => import("react-day-picker/locale/fi").then((m) => m.fi),
  sv: () => import("react-day-picker/locale/sv").then((m) => m.sv),
  da: () => import("react-day-picker/locale/da").then((m) => m.da),
  cs: () => import("react-day-picker/locale/cs").then((m) => m.cs),
  hu: () => import("react-day-picker/locale/hu").then((m) => m.hu),
  ro: () => import("react-day-picker/locale/ro").then((m) => m.ro),
  ja: () => import("react-day-picker/locale/ja").then((m) => m.ja),
  "zh-CN": () => import("react-day-picker/locale/zh-CN").then((m) => m.zhCN),
  "zh-TW": () => import("react-day-picker/locale/zh-TW").then((m) => m.zhTW),
  pl: () => import("react-day-picker/locale/pl").then((m) => m.pl),
  el: () => import("react-day-picker/locale/el").then((m) => m.el),
  tr: () => import("react-day-picker/locale/tr").then((m) => m.tr),
  bg: () => import("react-day-picker/locale/bg").then((m) => m.bg),
  ko: () => import("react-day-picker/locale/ko").then((m) => m.ko),
  lv: () => import("react-day-picker/locale/lv").then((m) => m.lv),
  uk: () => import("react-day-picker/locale/uk").then((m) => m.uk),
  hi: () => import("react-day-picker/locale/hi").then((m) => m.hi),
  id: () => import("react-day-picker/locale/id").then((m) => m.id),
  ms: () => import("react-day-picker/locale/ms").then((m) => m.ms),
  th: () => import("react-day-picker/locale/th").then((m) => m.th),
  et: () => import("react-day-picker/locale/et").then((m) => m.et),
  hr: () => import("react-day-picker/locale/hr").then((m) => m.hr),
  lt: () => import("react-day-picker/locale/lt").then((m) => m.lt),
  sk: () => import("react-day-picker/locale/sk").then((m) => m.sk),
  sr: () => import("react-day-picker/locale/sr-Latn").then((m) => m.srLatn),
  sl: () => import("react-day-picker/locale/sl").then((m) => m.sl),
  vi: () => import("react-day-picker/locale/vi").then((m) => m.vi),
  is: () => import("react-day-picker/locale/is").then((m) => m.is),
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
