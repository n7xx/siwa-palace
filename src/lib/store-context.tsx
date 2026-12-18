import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { stableContext } from "@/lib/stable-context";
import type { StoreData } from "./types";
import { useBooking, saveErrorMessage } from "./booking/db";
import { applySiteChanges, connectedSiteData } from "./dashboard-data";
import { backendErrorKey, defaultSiteSettings } from "@/lib/site-defaults";
import { useStaffRole } from "@/lib/backend/roles";
import { useTableChanges } from "@/lib/backend/realtime";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiSiteData } from "@/lib/api/public-data";

const SITE_TABLES = ["site_content", "faqs", "gallery_items", "site_settings"] as const;

interface StoreCtx {
  data: StoreData;
  update: (fn: (d: StoreData) => StoreData) => Promise<boolean>;
  ready: boolean;
  /** True once a read has succeeded; false + error means nothing to show yet. */
  loaded: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const Ctx = stableContext<StoreCtx | null>("Store", null);
const empty: StoreData = {
  version: 3,
  rooms: [],
  bookings: [],
  gallery: [],
  content: [],
  faqs: [],
  settings: defaultSiteSettings(),
};

/** Website content from the owner's database; dashboard edits persist there and appear publicly at once. */
export function StoreProvider({ children }: { children: ReactNode }) {
  const { data: booking, update: updateBooking } = useBooking();
  const role = useStaffRole();
  const [data, setData] = useState<StoreData>(empty);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(data);
  latest.current = data;

  const isAdmin = role.isAdmin;
  const refresh = useCallback(async () => {
    try {
      if (!independentApiEnabled()) throw new Error("independent_api_disabled");
      const publicData = await fetchApiSiteData();
      // Admins edit drafts too; the public projection hides them.
      // The admin data module loads only for admins, never publicly.
      if (isAdmin) {
        const { fetchApiAdminSiteData } = await import("@/lib/api/admin-data");
        setData(await fetchApiAdminSiteData(publicData));
      } else {
        setData(publicData);
      }
      // Independent-API mode is the only site-data path. With the
      // cutover flag off, keep the empty state instead of falling back
      // to the retired legacy database, and surface the failure so
      // dashboard sections can show an error with retry.
      setLoaded(true);
      setError(null);
    } catch (e) {
      console.error("Website content unavailable", e);
      setError(e instanceof Error ? e.message : "unavailable");
    } finally {
      setReady(true);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!role.loading) void refresh();
  }, [refresh, role.loading, role.userId]);
  useTableChanges(
    SITE_TABLES,
    () => {
      void refresh();
    },
    !role.loading,
  );

  const update = useCallback(
    async (fn: (d: StoreData) => StoreData) => {
      const previous = connectedSiteData(latest.current, booking);
      const next = fn(previous);
      const updatedBooking = applySiteChanges(booking, previous, next);
      setData(next);
      try {
        if (updatedBooking !== booking) {
          const result = await updateBooking(() => updatedBooking);
          if (!result.ok) {
            await refresh();
            return false;
          }
        }
        if (!independentApiEnabled()) {
          throw new Error("independent_api_disabled");
        }
        const { persistApiSiteDiff } = await import("@/lib/api/admin-data");
        await persistApiSiteDiff(previous, next);
        await refresh();
        return true;
      } catch (e) {
        console.error("Website save refused", e);
        const { toast } = await import("sonner");
        toast.error(saveErrorMessage(backendErrorKey(e)));
        await refresh();
        return false;
      }
    },
    [booking, updateBooking, refresh],
  );

  return (
    <Ctx.Provider
      value={{ data: connectedSiteData(data, booking), update, ready, loaded, error, refresh }}
    >
      {children}
    </Ctx.Provider>
  );
}

const FALLBACK: StoreCtx = {
  data: empty,
  update: async () => false,
  ready: false,
  loaded: false,
  error: null,
  refresh: async () => {},
};

export function useStore(): StoreCtx {
  return useContext(Ctx) ?? FALLBACK;
}
