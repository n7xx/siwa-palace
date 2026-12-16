import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { stableContext } from "@/lib/stable-context";
import { toast } from "sonner";
import type { StoreData } from "./types";
import { useBooking, saveErrorMessage } from "./booking/db";
import { applySiteChanges, connectedSiteData } from "./dashboard-data";
import { supabase } from "@/lib/backend/supabase-client";
import {
  backendErrorKey,
  defaultSiteSettings,
  fetchSiteData,
  persistSiteDiff,
} from "@/lib/backend/booking-repo";
import { useStaffRole } from "@/lib/backend/roles";
import { useTableChanges } from "@/lib/backend/realtime";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiSiteData } from "@/lib/api/public-data";
import { fetchApiAdminSiteData, persistApiSiteDiff } from "@/lib/api/admin-data";

const SITE_TABLES = ["site_content", "faqs", "gallery_items", "site_settings"] as const;

interface StoreCtx {
  data: StoreData;
  update: (fn: (d: StoreData) => StoreData) => Promise<boolean>;
  ready: boolean;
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
  const latest = useRef(data);
  latest.current = data;

  const isAdmin = role.isAdmin;
  const refresh = useCallback(async () => {
    try {
      if (independentApiEnabled()) {
        const publicData = await fetchApiSiteData();
        // Admins edit drafts too; the public projection hides them.
        setData(isAdmin ? await fetchApiAdminSiteData(publicData) : publicData);
      } else {
        setData(await fetchSiteData(supabase));
      }
    } catch (e) {
      console.error("Website content unavailable", e);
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
        if (independentApiEnabled()) await persistApiSiteDiff(previous, next);
        else await persistSiteDiff(supabase, previous, next);
        await refresh();
        return true;
      } catch (e) {
        console.error("Website save refused", e);
        toast.error(saveErrorMessage(backendErrorKey(e)));
        await refresh();
        return false;
      }
    },
    [booking, updateBooking, refresh],
  );

  return (
    <Ctx.Provider value={{ data: connectedSiteData(data, booking), update, ready }}>
      {children}
    </Ctx.Provider>
  );
}

const FALLBACK: StoreCtx = { data: empty, update: async () => false, ready: false };

export function useStore(): StoreCtx {
  return useContext(Ctx) ?? FALLBACK;
}
