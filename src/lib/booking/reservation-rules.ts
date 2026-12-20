import { z } from "zod";
import { isValidPhone, normalizePhone } from "@/lib/phone";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Server-validated public booking request. Never trust the browser's copy of these rules alone. */
export const reservationRequestSchema = z.object({
  clientRequestId: z.string().uuid(),
  categoryId: z.string().min(1).max(120),
  ratePlanId: z.string().min(1).max(120),
  checkIn: isoDate,
  checkOut: isoDate,
  adults: z.number().int().min(1).max(60),
  children: z.number().int().min(0).max(60),
  rooms: z.number().int().min(1).max(10),
  guest: z
    .object({
      name: z.string().trim().min(1).max(120),
      email: z.string().trim().toLowerCase().email().max(254),
      phone: z
        .string()
        .trim()
        .max(30)
        .refine((value) => isValidPhone(value), "Enter a valid phone number."),
      country: z.string().trim().max(80),
      arrivalTime: z
        .string()
        .trim()
        .regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/),
      requests: z.string().trim().max(1000),
    })
    .transform((guest) => ({
      ...guest,
      phone: normalizePhone(guest.phone, guest.country || "EG") ?? guest.phone,
    })),
  /** Honeypot: humans never see or fill this field. */
  website: z.string().max(0).optional().default(""),
  captchaToken: z.string().max(4096).optional(),
});
export type ReservationRequest = z.infer<typeof reservationRequestSchema>;

export const lookupSchema = z.object({
  reference: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^SP-[A-Z0-9]{6}$/),
  email: z.string().trim().toLowerCase().email().max(254),
});

/** Limits per anonymous visitor (by network address) and per guest email. */
export const RATE_LIMITS = {
  createPerIp: { limit: 5, windowSeconds: 600 },
  createPerEmail: { limit: 3, windowSeconds: 3600 },
  lookupPerIp: { limit: 30, windowSeconds: 600 },
} as const;

export type ReservationErrorCode =
  | "invalid"
  | "rate_limited"
  | "captcha"
  | "captcha_unavailable"
  | "sold_out"
  | "unavailable"
  | "invalid_dates"
  | "stay_length"
  | "room_unavailable"
  | "occupancy"
  | "server";

export function mapReservationError(message: string): ReservationErrorCode {
  if (
    message.includes("invalid_reservation_request") ||
    message.includes("invalid_hold_request") ||
    message.includes("invalid_quote_request") ||
    message.includes("hold_id_and_token_required_together")
  )
    return "invalid";
  if (message.includes("booking_not_configured")) return "unavailable";
  if (message.includes("sold_out")) return "sold_out";
  if (
    message.includes("room_unavailable") ||
    message.includes("reservations_no_double_room") ||
    message.includes("room_blocked")
  )
    return "room_unavailable";
  if (message.includes("stay_length")) return "stay_length";
  if (message.includes("invalid_dates") || message.includes("past_dates")) return "invalid_dates";
  if (message.includes("occupancy") || message.includes("invalid_rooms")) return "occupancy";
  if (
    message.includes("category_unavailable") ||
    message.includes("rate_unavailable") ||
    message.includes("invalid_rate")
  )
    return "unavailable";
  return "server";
}
