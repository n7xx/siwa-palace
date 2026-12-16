import { z } from "zod";
import type { GuestInfo } from "./types";

export const GUEST_DRAFT_PREFIX = "siwapalace.guest-draft.";
const guestSchema = z.object({
  name: z.string().max(120),
  email: z.string().max(320),
  phone: z.string().max(30),
  country: z.string().max(80),
  arrivalTime: z.string().max(5),
  requests: z.string().max(4000),
});
export function draftKey(
  stay: {
    categoryId?: string;
    ratePlanId?: string;
    checkIn?: string;
    checkOut?: string;
    adults?: number;
    children?: number;
    rooms?: number;
  },
  userId: string | null,
) {
  return GUEST_DRAFT_PREFIX + (userId ?? "guest") + "." + encodeURIComponent(JSON.stringify(stay));
}
export function readGuestDraft(key: string): GuestInfo | null {
  try {
    const result = guestSchema.safeParse(JSON.parse(sessionStorage.getItem(key) ?? "null"));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
export function saveGuestDraft(key: string, guest: GuestInfo) {
  try {
    sessionStorage.setItem(key, JSON.stringify(guestSchema.parse(guest)));
  } catch {
    /* A draft failure must not prevent booking. */
  }
}
export function clearGuestDrafts() {
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith(GUEST_DRAFT_PREFIX))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    /* Storage may be unavailable. */
  }
}
