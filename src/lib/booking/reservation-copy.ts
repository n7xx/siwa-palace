import { useI18n } from "../i18n";
import { localize, type SiteLang } from "../locales";
import { registerEnglishTuple, tupleCopyFor } from "../tuple-copy";
import { reservationData as englishReservationData } from "../tuple-copy/en-reservation";

/** Booking-request wording: requests are confirmed by the hotel, payments are not taken online. English here; other locales load per language via tuple-copy. */
registerEnglishTuple("reservationData", englishReservationData);
export const RESERVATION_COPY = englishReservationData;
export type ReservationCopyKey = keyof typeof RESERVATION_COPY;

export function reservationText(lang: SiteLang, key: ReservationCopyKey): string {
  return localize(lang, (base) => tupleCopyFor(base, "reservationData", key));
}

export function useReservationCopy() {
  const { lang } = useI18n();
  return (key: ReservationCopyKey) => reservationText(lang, key);
}
