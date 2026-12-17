import { useI18n } from "./i18n";
import { localize, type SiteLang } from "./locales";
import { registerEnglishTuple, tupleCopyFor } from "./tuple-copy";
import { guestData as englishGuestData } from "./tuple-copy/en-guest";

/** English guest copy; other locales load per language via tuple-copy. */
registerEnglishTuple("guestData", englishGuestData);
export const guestCopy = englishGuestData;
export type GuestCopyKey = keyof typeof guestCopy;

export function guestCopyFor(lang: SiteLang, key: GuestCopyKey) {
  return localize(lang, (base) => tupleCopyFor(base, "guestData", key));
}

export function useGuestCopy() {
  const { lang } = useI18n();
  return (key: GuestCopyKey) => guestCopyFor(lang, key);
}
