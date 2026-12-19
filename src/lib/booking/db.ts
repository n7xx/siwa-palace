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
import { useStaffRole } from "@/lib/backend/roles";
import { useGuestAuth } from "@/lib/auth-context";
import { useTableChanges } from "@/lib/backend/realtime";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiBookingData } from "@/lib/api/public-data";
import { useI18n } from "@/lib/i18n";
import type { SaveResult } from "@/lib/save-errors";

export type { SaveResult } from "@/lib/save-errors";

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
  refresh: () => Promise<BookingData | null>;
}

const Ctx = stableContext<BookingCtx | null>("Booking", null);

export function BookingProvider({ children }: { children: ReactNode }) {
  const { lang } = useI18n();
  const { user } = useGuestAuth();
  const role = useStaffRole();
  // Read scope includes viewer; write scope does not.
  const staff = role.isDashboardUser;
  const canWrite = role.canWrite;
  const isViewer = role.isViewer;
  const admin = role.isAdmin;
  const [data, setData] = useState<BookingData>(() => emptyBookingData());
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(data);
  latest.current = data;

  const refresh = useCallback(async (): Promise<BookingData | null> => {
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
      return next;
    } catch (e) {
      setError(e instanceof Error ? e.message : "unavailable");
      return null;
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
      if (!canWrite) {
        const { saveErrorInfo } = await import("@/lib/save-errors");
        const error = saveErrorInfo(
          new Error(isViewer ? "viewer_read_only" : "dashboard_access_required"),
          lang,
          { context: "booking" },
        );
        return { ok: false, reason: error.code, error };
      }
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
        console.error("Booking save refused", e);
        // No toast here: the caller owns the one visible explanation
        // (field error in its modal, or one exact toast), so the same
        // refusal is never announced twice.
        const { saveErrorInfo } = await import("@/lib/save-errors");
        const error = saveErrorInfo(e, lang, { context: "booking" });
        const refreshed = await refresh();
        // A diff save writes several rows in sequence; a later step can
        // fail after the row the admin just created already landed, and
        // reporting plain failure invites a duplicate retry. When the
        // refreshed data already carries the intended catalog change,
        // report a recovered success so the UI closes and confirms.
        if (refreshed && intendedCatalogChangePresent(before, next, refreshed)) {
          return { ok: true, recovered: true };
        }
        return { ok: false, reason: error.code, error };
      }
    },
    [canWrite, isViewer, refresh, lang],
  );

  return createElement(
    Ctx.Provider,
    { value: { data, ready, error, loaded, update, refresh } },
    children,
  );
}

export function useBooking(): BookingCtx {
  const ctx = useContext(Ctx);
  if (ctx) return ctx;
  return {
    data: emptyBookingData(),
    ready: false,
    error: null,
    loaded: false,
    update: async () => {
      const { saveErrorInfo } = await import("@/lib/save-errors");
      const error = saveErrorInfo(new Error("independent_api_disabled"), "en", {
        context: "booking",
      });
      return { ok: false, reason: error.code, error };
    },
    refresh: async () => null,
  };
}

/**
 * True when every catalog row this save added or changed is already in
 * the refreshed server data (matched by id for edits, by name/label for
 * creates whose server id differs from the client id).
 */
function intendedCatalogChangePresent(
  before: BookingData,
  next: BookingData,
  refreshed: BookingData,
): boolean {
  const nameOf = (row: { name: Record<string, string> }) =>
    (row.name["en"] ?? "").trim().toLowerCase();
  let intended = 0;
  const checkNamed = <T extends { id: string; name: Record<string, string> }>(
    prev: T[],
    wanted: T[],
    actual: T[],
  ) => {
    for (const row of wanted) {
      const existing = prev.find((x) => x.id === row.id);
      if (existing && nameOf(existing) === nameOf(row)) continue;
      intended += 1;
      const found = existing
        ? actual.some((x) => x.id === row.id && nameOf(x) === nameOf(row))
        : !prev.some((x) => nameOf(x) === nameOf(row)) &&
          actual.some((x) => nameOf(x) === nameOf(row));
      if (!found) return false;
    }
    return true;
  };
  if (!checkNamed(before.categories, next.categories, refreshed.categories)) return false;
  if (!checkNamed(before.ratePlans, next.ratePlans, refreshed.ratePlans)) return false;
  for (const room of next.rooms) {
    const existing = before.rooms.find((x) => x.id === room.id);
    if (existing && existing.label === room.label) continue;
    intended += 1;
    const found = existing
      ? refreshed.rooms.some((x) => x.id === room.id && x.label === room.label)
      : !before.rooms.some((x) => x.label === room.label) &&
        refreshed.rooms.some((x) => x.label === room.label);
    if (!found) return false;
  }
  return intended > 0;
}
