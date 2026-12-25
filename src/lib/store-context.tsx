import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { stableContext } from "@/lib/stable-context";
import type { StoreData } from "./types";
import { useBooking } from "./booking/db";
import { applySiteChanges, connectedSiteData } from "./dashboard-data";
import { defaultSiteSettings } from "@/lib/site-defaults";
import { useI18n } from "@/lib/i18n";
import type { SaveResult } from "@/lib/save-errors";
import { useStaffRole } from "@/lib/backend/roles";
import { useTableChanges } from "@/lib/backend/realtime";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiSiteData } from "@/lib/api/public-data";

const SITE_TABLES = [
  "site_content",
  "faqs",
  "gallery_items",
  "gallery_categories",
  "site_settings",
] as const;

interface StoreCtx {
  data: StoreData;
  update: (fn: (d: StoreData) => StoreData) => Promise<SaveResult>;
  ready: boolean;
  /** True once a read has succeeded; false + error means nothing to show yet. */
  loaded: boolean;
  error: unknown;
  refresh: () => Promise<void>;
}

const Ctx = stableContext<StoreCtx | null>("Store", null);
const empty: StoreData = {
  version: 3,
  rooms: [],
  bookings: [],
  gallery: [],
  galleryCategories: [],
  content: [],
  faqs: [],
  settings: defaultSiteSettings(),
};

/** Website content from the owner's database; dashboard edits persist there and appear publicly at once. */
export function StoreProvider({
  children,
  initialData,
}: {
  children: ReactNode;
  initialData?: StoreData | null;
}) {
  const { lang } = useI18n();
  const { data: booking, update: updateBooking } = useBooking();
  const role = useStaffRole();
  const [data, setData] = useState<StoreData>(initialData ?? empty);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(Boolean(initialData));
  const [error, setError] = useState<unknown>(null);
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
      setError(e);
    } finally {
      setReady(true);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (!role.loading) void refresh();
  }, [refresh, role.loading, role.userId]);
  // Public gallery/room photos are short-lived signed URLs (5 minutes).
  // A visitor who lingers before scrolling to a lazy-loaded photo would
  // otherwise request an expired link and never see the owner's image,
  // so re-fetch public site data before the signatures lapse. Admins
  // are excluded: their model holds durable storage:// references and
  // a background refresh could race an in-flight dashboard save.
  useEffect(() => {
    if (isAdmin || role.loading) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 240_000);
    return () => window.clearInterval(timer);
  }, [isAdmin, refresh, role.loading]);
  useTableChanges(
    SITE_TABLES,
    () => {
      void refresh();
    },
    !role.loading,
  );

  const update = useCallback(
    async (fn: (d: StoreData) => StoreData) => {
      if (!isAdmin) {
        const { saveErrorInfo } = await import("@/lib/save-errors");
        const error = saveErrorInfo(new Error("admin_required"), lang, {
          context: "website",
        });
        return { ok: false, reason: error.code, error };
      }
      const previous = connectedSiteData(latest.current, booking);
      const next = fn(previous);
      const updatedBooking = applySiteChanges(booking, previous, next);
      setData(next);
      try {
        if (updatedBooking !== booking) {
          const result = await updateBooking(() => updatedBooking);
          if (!result.ok) {
            await refresh();
            return result;
          }
        }
        if (!independentApiEnabled()) {
          throw new Error("independent_api_disabled");
        }
        const { persistApiSiteDiff } = await import("@/lib/api/admin-data");
        await persistApiSiteDiff(previous, next);
        await refresh();
        return { ok: true as const };
      } catch (e) {
        console.error("Website save refused", e);
        // No toast here either: the caller shows the one exact
        // explanation, under its field when the field is known.
        const { saveErrorInfo } = await import("@/lib/save-errors");
        const error = saveErrorInfo(e, lang, { context: "website" });
        await refresh();
        return { ok: false, reason: error.code, error };
      }
    },
    [booking, updateBooking, refresh, lang, isAdmin],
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
  update: async () => {
    const { saveErrorInfo } = await import("@/lib/save-errors");
    const error = saveErrorInfo(new Error("independent_api_disabled"), "en", {
      context: "website",
    });
    return { ok: false, reason: error.code, error };
  },
  ready: false,
  loaded: false,
  error: null,
  refresh: async () => {},
};

export function useStore(): StoreCtx {
  return useContext(Ctx) ?? FALLBACK;
}
