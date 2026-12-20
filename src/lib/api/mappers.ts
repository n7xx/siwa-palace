import type { ApiGuestReservationView, ApiMyReservation } from "./contracts-core";
import {
  isRecord,
  isoDate,
  l7,
  num,
  requiredStr,
  RESERVATION_STATUSES,
  str,
  toPrice,
} from "./data-helpers";
import { guestView, type GuestBookingView } from "@/lib/booking/guest-view";
import type { Reservation, ReservationSourceChannel, ReservationStatus } from "@/lib/booking/types";

/**
 * Reservation-row mappers used only by account, lookup and staff
 * surfaces. They stay out of public-data.ts because the root providers
 * preload that module on every public page.
 */

/** Full staff reservation row (GET /api/admin/reservations) onto the app model. */
export function mapApiAdminReservation(row: Record<string, unknown>): Reservation {
  const status = RESERVATION_STATUSES.includes(row["status"] as ReservationStatus)
    ? (row["status"] as ReservationStatus)
    : "pending";
  const snapshot = isRecord(row["rate_plan_snapshot"]) ? row["rate_plan_snapshot"] : {};
  return {
    id: requiredStr(row, "id"),
    reference: str(row, "reference"),
    categoryId: str(row, "category_id"),
    roomId: typeof row["room_id"] === "string" ? row["room_id"] : null,
    roomIds: Array.isArray(snapshot["roomIds"])
      ? snapshot["roomIds"].filter((x): x is string => typeof x === "string")
      : typeof row["room_id"] === "string"
        ? [row["room_id"]]
        : [],
    roomLabels: Array.isArray(snapshot["roomLabels"])
      ? snapshot["roomLabels"].filter((x): x is string => typeof x === "string")
      : [],
    ratePlanId: str(row, "rate_plan_id"),
    checkIn: isoDate(row["check_in"]),
    checkOut: isoDate(row["check_out"]),
    nights: num(row, "nights"),
    rooms: num(row, "rooms"),
    adults: num(row, "adults"),
    children: num(row, "children"),
    guest: {
      name: str(row, "guest_name"),
      email: str(row, "guest_email"),
      phone: str(row, "guest_phone"),
      country: str(row, "guest_country"),
      arrivalTime: str(row, "guest_arrival_time"),
      requests: str(row, "guest_requests"),
    },
    ...(typeof row["guest_user_id"] === "string" && row["guest_user_id"]
      ? { guestUserId: row["guest_user_id"] }
      : {}),
    status,
    price: toPrice(row["price"]),
    ratePlanSnapshot: {
      name: l7(snapshot["name"]),
      cancellation: snapshot["cancellation"] === "non_refundable" ? "non_refundable" : "flexible",
      payment:
        snapshot["payment"] === "deposit" || snapshot["payment"] === "full_prepay"
          ? snapshot["payment"]
          : "pay_at_property",
      depositPercent: num(snapshot, "depositPercent"),
      paymentChoice:
        snapshot["paymentChoice"] === "deposit" || snapshot["paymentChoice"] === "full"
          ? snapshot["paymentChoice"]
          : null,
      categoryId: str(row, "category_id"),
      roomIds: Array.isArray(snapshot["roomIds"])
        ? snapshot["roomIds"].filter((x): x is string => typeof x === "string")
        : [],
      roomLabels: Array.isArray(snapshot["roomLabels"])
        ? snapshot["roomLabels"].filter((x): x is string => typeof x === "string")
        : [],
    },
    createdAt: str(row, "created_at"),
    updatedAt: str(row, "updated_at"),
    notes: str(row, "notes"),
    assignedTo: typeof row["assigned_to"] === "string" ? row["assigned_to"] : null,
    paymentDueAt: typeof row["payment_due_at"] === "string" ? row["payment_due_at"] : null,
    tabPaymentLinkUrl:
      typeof row["tab_payment_link_url"] === "string" ? row["tab_payment_link_url"] : null,
    tabPaymentLinkSentAt:
      typeof row["tab_payment_link_sent_at"] === "string" ? row["tab_payment_link_sent_at"] : null,
    tabPaymentLinkEmailDeliveredAt:
      typeof row["tab_payment_link_email_delivered_at"] === "string"
        ? row["tab_payment_link_email_delivered_at"]
        : null,
    tabPaymentLinkEmailDeliveryFailedAt:
      typeof row["tab_payment_link_email_delivery_failed_at"] === "string"
        ? row["tab_payment_link_email_delivery_failed_at"]
        : null,
    tabPaymentLinkAccountSeenAt:
      typeof row["tab_payment_link_account_seen_at"] === "string"
        ? row["tab_payment_link_account_seen_at"]
        : null,
    archivedAt: typeof row["archived_at"] === "string" ? row["archived_at"] : null,
    source: row["source"] === "staff" ? "staff" : "website",
    sourceChannel: (
      [
        "website",
        "phone",
        "walk_in",
        "email",
        "messenger",
        "whatsapp",
        "instagram",
        "booking_com",
        "expedia",
        "other",
      ] as const
    ).includes(row["source_channel"] as ReservationSourceChannel)
      ? (row["source_channel"] as ReservationSourceChannel)
      : row["source"] === "staff"
        ? "other"
        : "website",
    externalReference:
      typeof row["external_reference"] === "string" ? row["external_reference"] : null,
    commissionMinor: num(row, "commission_minor"),
    calendarColor: typeof row["calendar_color"] === "string" ? row["calendar_color"] : null,
  };
}

/** Lookup/cancel payload onto the existing guest booking view. */
export async function mapApiGuestView(view: ApiGuestReservationView): Promise<GuestBookingView> {
  const { mapApiPayment } = await import("./admin-data");
  return guestView(
    mapApiAdminReservation(view.reservation),
    view.payments.map(mapApiPayment),
    view.category,
    undefined,
    view.changeRequestable,
  );
}

/**
 * A guest's own reservation from /api/me/reservations. The contract has
 * no guest details or category, but it does carry the real rate-plan
 * snapshot and a settled-payment summary, so balances are shown from
 * backend numbers rather than invented or hidden.
 */
export function mapApiMyReservation(row: ApiMyReservation, accountEmail: string): Reservation {
  const status = RESERVATION_STATUSES.includes(row.status as ReservationStatus)
    ? (row.status as ReservationStatus)
    : "pending";
  return {
    id: row.id,
    reference: row.reference,
    categoryId: row.category_id,
    roomId: null,
    roomIds: [],
    roomLabels: [],
    ratePlanId: "",
    checkIn: row.check_in.slice(0, 10),
    checkOut: row.check_out.slice(0, 10),
    nights: row.nights,
    rooms: row.rooms,
    adults: row.adults,
    children: row.children,
    guest: { name: "", email: accountEmail, phone: "", country: "", arrivalTime: "", requests: "" },
    status,
    price: toPrice(row.price),
    ratePlanSnapshot: (() => {
      const snapshot = isRecord(row.rate_plan_snapshot) ? row.rate_plan_snapshot : {};
      return {
        name: l7(snapshot["name"]),
        cancellation:
          snapshot["cancellation"] === "non_refundable"
            ? ("non_refundable" as const)
            : ("flexible" as const),
        payment:
          snapshot["payment"] === "deposit" || snapshot["payment"] === "full_prepay"
            ? snapshot["payment"]
            : ("pay_at_property" as const),
        depositPercent: num(snapshot, "depositPercent"),
      };
    })(),
    createdAt: row.created_at,
    updatedAt: row.created_at,
    notes: "",
    assignedTo: null,
    paymentDueAt: row.payment_due_at ?? null,
    tabPaymentLinkUrl: row.payment_link_url ?? null,
    tabPaymentLinkSentAt: row.payment_link_sent_at ?? null,
    source: "website",
  };
}
