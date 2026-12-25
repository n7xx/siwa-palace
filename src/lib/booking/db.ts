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
  error: unknown;
  /** True once a read has succeeded; false + error means nothing to show yet. */
  loaded: boolean;
  /** Staff/admin edits: applied optimistically, persisted to the database, reverted on refusal. */
  update: (fn: (d: BookingData) => BookingData) => Promise<SaveResult>;
  refresh: () => Promise<BookingData | null>;
}

const Ctx = stableContext<BookingCtx | null>("Booking", null);

export function BookingProvider({
  children,
  initialData,
}: {
  children: ReactNode;
  initialData?: BookingData | null;
}) {
  const { lang } = useI18n();
  const { user } = useGuestAuth();
  const role = useStaffRole();
  // Read scope includes viewer; write scope does not.
  const staff = role.isDashboardUser;
  const canWrite = role.canWrite;
  const isViewer = role.isViewer;
  const admin = role.isAdmin;
  const [data, setData] = useState<BookingData>(() => initialData ?? emptyBookingData());
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(initialData));
  const [error, setError] = useState<unknown>(null);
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
      // Keep the synchronous snapshot current too: an action chained
      // immediately after refresh (for example toast Undo) must diff
      // against the refreshed server rows, not the pre-refresh render.
      latest.current = next;
      setData(next);
      setLoaded(true);
      setError(null);
      return next;
    } catch (e) {
      setError(e);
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
      latest.current = next;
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
 * the refreshed server data. Creates may receive a server id, so they
 * match by English name/label; in both cases every field this save
 * changed must match, never the name alone.
 */
export function intendedCatalogChangePresent(
  before: BookingData,
  next: BookingData,
  refreshed: BookingData,
): boolean {
  const stable = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
    if (value && typeof value === "object") {
      return `{${Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
        .join(",")}}`;
    }
    return JSON.stringify(value) ?? "undefined";
  };
  const changedFieldsMatch = (
    previous: Record<string, unknown> | undefined,
    wanted: Record<string, unknown>,
    actual: Record<string, unknown>,
  ) =>
    Object.keys(wanted).every(
      (key) =>
        key === "id" ||
        (previous && stable(previous[key]) === stable(wanted[key])) ||
        stable(actual[key]) === stable(wanted[key]),
    );
  let intended = 0;
  const check = <T extends { id: string }>(
    prev: T[],
    wantedRows: T[],
    actualRows: T[],
    identity: (row: T) => string,
  ) => {
    for (const row of wantedRows) {
      const existing = prev.find((x) => x.id === row.id);
      if (existing && stable(existing) === stable(row)) continue;
      intended += 1;
      const candidates = existing
        ? actualRows.filter((x) => x.id === row.id)
        : prev.some((x) => identity(x) === identity(row))
          ? []
          : actualRows.filter((x) => identity(x) === identity(row));
      if (
        !candidates.some((actual) =>
          changedFieldsMatch(
            existing as Record<string, unknown> | undefined,
            row as Record<string, unknown>,
            actual as Record<string, unknown>,
          ),
        )
      ) {
        return false;
      }
    }
    return true;
  };
  const nameOf = (row: { name: Record<string, string> }) =>
    (row.name["en"] ?? "").trim().toLowerCase();
  if (!check(before.categories, next.categories, refreshed.categories, nameOf)) return false;
  if (!check(before.ratePlans, next.ratePlans, refreshed.ratePlans, nameOf)) return false;
  if (
    !check(before.rooms, next.rooms, refreshed.rooms, (room) => room.label.trim().toLowerCase())
  ) {
    return false;
  }
  return intended > 0;
}
