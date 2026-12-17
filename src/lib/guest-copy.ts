import { useI18n } from "./i18n";
import { localize, type SiteLang } from "./locales";
import { englishGuestData, tupleCopyFor } from "./tuple-copy";

/** English guest copy; other locales load per language via tuple-copy. */
export const guestCopy = englishGuestData;
export type GuestCopyKey = keyof typeof guestCopy;

export function guestCopyFor(lang: SiteLang, key: GuestCopyKey) {
  return localize(lang, (base) => tupleCopyFor(base, "guestData", key));
}

export function useGuestCopy() {
  const { lang } = useI18n();
  return (key: GuestCopyKey) => guestCopyFor(lang, key);
}
