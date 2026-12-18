import { useI18n } from "./i18n";
import { formatCount, localize, type SiteLang } from "@/lib/locales";
import type { Lang } from "./types";
import { registerEnglishTuple, tupleCopyFor } from "./tuple-copy";
import { dashboardData as englishDashboardData } from "./tuple-copy/en-dashboard";

/** English dashboard copy; other locales load per language via tuple-copy. */
registerEnglishTuple("dashboardData", englishDashboardData);
export const dashboardText = englishDashboardData;
export type DashboardKey = keyof typeof dashboardText;

export function dashboardCopyFor(lang: SiteLang, key: DashboardKey): string {
  return localize(lang, (base) => tupleCopyFor(base, "dashboardData", key));
}

export function useDashboardCopy() {
  const { lang } = useI18n();
  return (key: DashboardKey): string => dashboardCopyFor(lang, key);
}

export function demoL(
  en: string,
  ar: string,
  fr: string,
  de: string,
  it: string,
  es: string,
  ru: string,
): Record<Lang, string> {
  return { en, ar, fr, de, it, es, ru };
}

/** Count label with CLDR plural form, e.g. "1 room" / "3 rooms" / "٣ غرف". */
export function dashboardCount(
  lang: SiteLang,
  count: number,
  key: "units" | "languagesCount",
): string {
  return formatCount(lang, count, {
    one: dashboardCopyFor(lang, `${key}One`),
    two: dashboardCopyFor(lang, `${key}Two`),
    few: dashboardCopyFor(lang, `${key}Few`),
    many: dashboardCopyFor(lang, `${key}Many`),
    other: dashboardCopyFor(lang, key),
  });
}
