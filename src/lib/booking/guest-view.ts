import type { L7, PaymentRecord, Reservation } from "./types";
import { canTransition, todayISO } from "./engine";
import { reservationPaymentState } from "./payment-state";
import { emptyBookingData } from "./seed";
import { classifyPersistedMedia } from "@/lib/legacy-media";

export interface GuestBookingView {
  reservation: Reservation;
  payments: PaymentRecord[];
  category: { id: string; name: L7; photo: string } | null;
  cancellable: boolean;
  payment: ReturnType<typeof reservationPaymentState>;
}

/** Guest-safe projection: internal notes, staff assignment and recorder identities are removed. */
export function guestView(
  reservation: Reservation,
  payments: PaymentRecord[],
  category: { id: string; name: unknown; photos: string[] } | null,
  today = todayISO(),
): GuestBookingView {
  const safe: Reservation = { ...reservation, notes: "", assignedTo: null };
  const safePayments = payments.map((p) => ({ ...p, note: "", recordedBy: null }));
  const data = { ...emptyBookingData(), reservations: [safe], payments: safePayments };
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
    cancellable:
      canTransition(safe.status, "cancelled") &&
      safe.ratePlanSnapshot.cancellation === "flexible" &&
      safe.checkIn > today,
    payment: reservationPaymentState(data, safe),
  };
}
