import type { L7, PaymentRecord, Reservation } from "./types";
import { BLOCKING_STATUSES, todayISO } from "./engine";
import { reservationPaymentState } from "./payment-state";
import { emptyBookingData } from "./seed";
import { classifyPersistedMedia } from "@/lib/legacy-media";

export interface GuestBookingView {
  reservation: Reservation;
  payments: PaymentRecord[];
  category: { id: string; name: L7; photo: string } | null;
  /** Legacy alias of changeRequestable. */
  cancellable: boolean;
  changeRequestable: boolean;
  payment: ReturnType<typeof reservationPaymentState>;
}

/** Guest-safe projection: internal notes, staff assignment and recorder identities are removed. */
export function guestView(
  reservation: Reservation,
  payments: PaymentRecord[],
  category: { id: string; name: unknown; photos: string[] } | null,
  today = todayISO(),
  proofAllowsChangeRequest = true,
): GuestBookingView {
  const safe: Reservation = { ...reservation, notes: "", assignedTo: null };
  const safePayments = payments.map((p) => ({ ...p, note: "", recordedBy: null }));
  const data = { ...emptyBookingData(), reservations: [safe], payments: safePayments };
  const changeRequestable =
    proofAllowsChangeRequest && BLOCKING_STATUSES.includes(safe.status) && safe.checkOut > today;
  return {
    reservation: safe,
    payments: safePayments,
    category: category
      ? {
          id: category.id,
          name: category.name as L7,
          photo:
            category.photos
              .map((url) => classifyPersistedMedia(url, false))
              .find((photo) => photo.url && !photo.isPlaceholder)?.url ?? "",
        }
      : null,
    cancellable: changeRequestable,
    changeRequestable,
    payment: reservationPaymentState(data, safe),
  };
}
