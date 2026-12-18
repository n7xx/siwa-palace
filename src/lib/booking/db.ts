import {
  createElement,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { stableContext } from "@/lib/stable-context";
import type { BookingData } from "./types";
import { emptyBookingData } from "./seed";
import { backendErrorKey } from "@/lib/site-defaults";
import { useStaffRole } from "@/lib/backend/roles";
import { useGuestAuth } from "@/lib/auth-context";
import { useTableChanges } from "@/lib/backend/realtime";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiBookingData } from "@/lib/api/public-data";

const STAFF_TABLES = [
  "reservations",
  "payments",
  "audit_events",
  "physical_rooms",
  "room_categories",
  "rate_plans",
  "inventory_blocks",
  "booking_settings",
] as const;
const PUBLIC_TABLES = [
  "physical_rooms",
  "room_categories",
  "rate_plans",
  "inventory_blocks",
  "booking_settings",
] as const;

export type SaveResult = { ok: true } | { ok: false; reason: string };

interface BookingCtx {
  data: BookingData;
  /** True once the first backend read finished. */
  ready: boolean;
  /** Load failure, if the backend could not be reached. */
  error: string | null;
  /** True once a read has succeeded; false + error means nothing to show yet. */
  loaded: boolean;
  /** Staff/admin edits: applied optimistically, persisted to the database, reverted on refusal. */
  update: (fn: (d: BookingData) => BookingData) => Promise<SaveResult>;
  refresh: () => Promise<void>;
}

const Ctx = stableContext<BookingCtx | null>("Booking", null);

export function BookingProvider({ children }: { children: ReactNode }) {
  const { user } = useGuestAuth();
  const role = useStaffRole();
  const staff = role.isStaff;
  const admin = role.isAdmin;
  const [data, setData] = useState<BookingData>(() => emptyBookingData());
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(data);
  latest.current = data;

  const refresh = useCallback(async () => {
    try {
      if (!independentApiEnabled()) {
        // Booking data is independent-API only; never fall back to the
        // retired legacy database when the cutover flag is off.
        throw new Error("independent_api_disabled");
      }
      const next = await fetchApiBookingData(staff, admin);
      setData(next);
      setLoaded(true);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "unavailable");
    } finally {
      setReady(true);
    }
  }, [staff, admin]);

  useEffect(() => {
    if (role.loading) return;
    void refresh();
    const onFocus = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => document.removeEventListener("visibilitychange", onFocus);
  }, [refresh, role.loading, user?.id]);

  // Live updates: staff hear every booking change; visitors hear room, price and closure changes.
  useTableChanges(
    staff ? STAFF_TABLES : PUBLIC_TABLES,
    () => {
      void refresh();
    },
    !role.loading,
  );
  // Visitors cannot read other guests' bookings, so occupancy is re-checked every minute while the tab is visible.
  useEffect(() => {
    if (role.loading || staff) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);
    return () => clearInterval(id);
  }, [refresh, role.loading, staff]);

  const update = useCallback(
    async (fn: (d: BookingData) => BookingData): Promise<SaveResult> => {
      const before = latest.current;
      const next = fn(before);
      if (next === before) return { ok: true };
      if (!staff) return { ok: false, reason: "row-level security" };
      setData(next);
      try {
        if (!independentApiEnabled()) {
          throw new Error("independent_api_disabled");
        }
        // Diff persistence over the admin CRUD contracts; unsupported
        // reservation edits are refused before any write.
        // Admin write contracts load only for staff saves, never on
        // public pages.
        const { persistApiBookingDiff } = await import("@/lib/api/admin-data");
        await persistApiBookingDiff(before, next);
        await refresh();
        return { ok: true };
      } catch (e) {
        const reason = backendErrorKey(e);
        console.error("Booking save refused", e);
        const { toast } = await import("sonner");
        toast.error(saveErrorMessage(reason));
        await refresh();
        return { ok: false, reason };
      }
    },
    [staff, refresh],
  );

  return createElement(
    Ctx.Provider,
    { value: { data, ready, error, loaded, update, refresh } },
    children,
  );
}

export function saveErrorMessage(reason: string): string {
  const map: Record<string, string> = {
    invalid_status_transition: "That status change is not allowed.",
    refund_exceeds_payment: "A refund cannot exceed the original payment.",
    invalid_refund_source: "Refunds must reference a settled payment in the same currency.",
    payment_immutable: "Recorded payments cannot be edited.",
    reservation_not_payable:
      "Payments cannot be recorded for a cancelled, expired or refunded reservation.",
    gateway_only: "Online payments can only be recorded by the payment provider.",
    room_category_mismatch: "That room belongs to a different room type.",
    reservations_no_double_room: "That room is already booked for these dates.",
    assignee_not_staff: "Bookings can only be assigned to staff members.",
    last_admin: "At least one admin must remain.",
    "violates foreign key": "This item is still used by bookings or rooms. Deactivate it instead.",
    "row-level security": "Your account is not allowed to make this change.",
  };
  return map[reason] ?? "The change could not be saved. Please try again.";
}

export function useBooking(): BookingCtx {
  const ctx = useContext(Ctx);
  if (ctx) return ctx;
  return {
    data: emptyBookingData(),
    ready: false,
    error: null,
    loaded: false,
    update: async () => ({ ok: false, reason: "unknown" }),
    refresh: async () => {},
  };
}
