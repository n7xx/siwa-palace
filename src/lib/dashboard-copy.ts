import { useI18n } from "./i18n";
import { localize, type SiteLang } from "@/lib/locales";
import type { Lang } from "./types";
import { englishDashboardData, tupleCopyFor } from "./tuple-copy";

/** English dashboard copy; other locales load per language via tuple-copy. */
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
