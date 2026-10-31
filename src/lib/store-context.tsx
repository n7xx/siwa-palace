import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { StoreData } from "./types";
import { loadStore, resetStore, saveStore, seedData } from "./store";
import { useBooking } from './booking/db';
import { applySiteChanges, connectedSiteData } from './dashboard-data';
import { importListingEditorial } from './booking-listing';

interface StoreCtx {
  data: StoreData;
  update: (fn: (d: StoreData) => StoreData) => void;
  reset: () => void;
  ready: boolean;
}

const Ctx = createContext<StoreCtx | null>(null);

// SSR/first-render fallback: an in-memory seed (never persisted).
const ssrSeed: StoreData = importListingEditorial(seedData());

export function StoreProvider({ children }: { children: ReactNode }) {
  const { data: booking, update: updateBooking } = useBooking();
  const [data, setData] = useState<StoreData>(ssrSeed);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const refresh = () => setData(loadStore());
    refresh();
    setReady(true);
    window.addEventListener('storage', refresh);
    window.addEventListener('siwa-editorial-change', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('siwa-editorial-change', refresh);
    };
  }, []);

  const update = useCallback((fn: (d: StoreData) => StoreData) => {
    const previous = connectedSiteData(loadStore(), booking);
    const next = fn(previous);
    const updated = applySiteChanges(booking, previous, next);
    if (updated !== booking) updateBooking(() => updated);
    saveStore(next);
    setData(next);
  }, [booking, updateBooking]);

  const reset = useCallback(() => {
    setData(resetStore());
  }, []);

  return (
    <Ctx.Provider value={{ data: connectedSiteData(data, booking), update, reset, ready }}>
      {children}
    </Ctx.Provider>
  );
}

// Read-only fallback so a provider-less render (e.g. during hot reload) never throws or blanks the page.
const FALLBACK: StoreCtx = { data: ssrSeed, update: () => {}, reset: () => {}, ready: false };

export function useStore(): StoreCtx {
  return useContext(Ctx) ?? FALLBACK;
}
