import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { BookingData } from "./types";
import { enrichBookingDemo } from "../dashboard-demo";
import { seedBookingData, emptyBookingData, BOOKING_SCHEMA_VERSION } from "./seed";
import { importListingBooking } from '../booking-listing';

export const BOOKING_KEY = "siwa_palace_booking_v1";
const CHANGE_EVENT = "siwa-booking-change";

function validate(d: unknown): d is BookingData {
  const b = d as BookingData;
  return (
    !!b &&
    b.version === BOOKING_SCHEMA_VERSION &&
    Array.isArray(b.categories) &&
    Array.isArray(b.rooms) &&
    Array.isArray(b.ratePlans) &&
    Array.isArray(b.blocks) &&
    Array.isArray(b.reservations) &&
    Array.isArray(b.payments) &&
    Array.isArray(b.holds) &&
    !!b.settings &&
    Array.isArray(b.audit)
  );
}

export function loadBooking(): BookingData {
  try {
    const raw = localStorage.getItem(BOOKING_KEY);
    if (!raw) {
      // First visit: pre-load the clearly-labeled sample dataset so the full
      // booking journey can be tried immediately. Owner can reset to empty
      // from Admin → Development tools.
      const fresh = importListingBooking(enrichBookingDemo(seedBookingData()));
      localStorage.setItem(BOOKING_KEY, JSON.stringify(fresh));
      localStorage.setItem(BOOKING_KEY + '.dashboard-demo-v1', 'true');
      return fresh;
    }
    const parsed = JSON.parse(raw);
    if (validate(parsed)) {
      // Additive top-up: browsers seeded before new sample rooms/rates existed
      // get the missing sample records merged in; owner edits and existing
      // bookings are preserved. Marker prevents re-adding deleted samples.
      if (!localStorage.getItem(BOOKING_KEY + ".seed-v2")) {
        const sample = seedBookingData();
        const merged: BookingData = {
          ...parsed,
          categories: [...parsed.categories, ...sample.categories.filter((c) => !parsed.categories.some((e) => e.id === c.id))],
          rooms: [...parsed.rooms, ...sample.rooms.filter((r) => !parsed.rooms.some((e) => e.id === r.id))],
          ratePlans: [...parsed.ratePlans, ...sample.ratePlans.filter((p) => !parsed.ratePlans.some((e) => e.id === p.id))],
        };
        localStorage.setItem(BOOKING_KEY + ".seed-v2", "true");
        localStorage.setItem(BOOKING_KEY, JSON.stringify(merged));
        return importListingBooking(merged);
      }
      if (!localStorage.getItem(BOOKING_KEY + '.dashboard-demo-v1')) {
        const enriched = importListingBooking(enrichBookingDemo(parsed));
        localStorage.setItem(BOOKING_KEY, JSON.stringify(enriched));
        localStorage.setItem(BOOKING_KEY + '.dashboard-demo-v1', 'true');
        return enriched;
      }
      const imported = importListingBooking(parsed);
      if (imported !== parsed) localStorage.setItem(BOOKING_KEY, JSON.stringify(imported));
      return imported;
    }
    localStorage.setItem(BOOKING_KEY + ".backup-" + Date.now(), raw);
    const fresh = importListingBooking(emptyBookingData());
    localStorage.setItem(BOOKING_KEY, JSON.stringify(fresh));
    return fresh;
  } catch {
    return importListingBooking(emptyBookingData());
  }
}

export function saveBooking(data: BookingData): void {
  // Do not show a successful booking when persistence failed.
  localStorage.setItem(BOOKING_KEY, JSON.stringify(data));
  window.dispatchEvent(new CustomEvent(CHANGE_EVENT));
}

export function resetBooking(withSample: boolean): BookingData {
  const fresh = importListingBooking(withSample ? enrichBookingDemo(seedBookingData()) : emptyBookingData());
  localStorage.setItem(BOOKING_KEY + ".dashboard-demo-v1", "true");
  localStorage.setItem(BOOKING_KEY + ".seed-v2", "true");
  saveBooking(fresh);
  return fresh;
}

export function exportBooking(): string {
  return JSON.stringify(loadBooking(), null, 2);
}

export function importBooking(json: string): { ok: boolean; error?: string } {
  try {
    const parsed = JSON.parse(json);
    if (!validate(parsed)) return { ok: false, error: "invalid_schema" };
    saveBooking(parsed);
    return { ok: true };
  } catch {
    return { ok: false, error: "invalid_json" };
  }
}

interface BookingCtx {
  data: BookingData;
  update: (fn: (d: BookingData) => BookingData) => void;
}

const Ctx = createContext<BookingCtx | null>(null);

export function BookingProvider({ children }: { children: ReactNode }) {
  // Start empty on both server and client to avoid hydration mismatches;
  // the real (possibly seeded) data loads right after mount.
  const [data, setData] = useState<BookingData>(() => emptyBookingData());

  useEffect(() => {
    setData(loadBooking());
    const onChange = () => setData(loadBooking());
    window.addEventListener(CHANGE_EVENT, onChange);
    window.addEventListener("storage", onChange);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onChange);
      window.removeEventListener("storage", onChange);
    };
  }, []);

  const update = useCallback((fn: (d: BookingData) => BookingData) => {
    const next = fn(loadBooking());
    saveBooking(next);
    setData(next);
  }, []);

  return createElement(Ctx.Provider, { value: { data, update } }, children);
}

export function useBooking(): BookingCtx {
  const ctx = useContext(Ctx);
  if (ctx) return ctx;
  // Provider-less fallback (hot reload): read-only snapshot.
  return {
    data: typeof window === "undefined" ? emptyBookingData() : loadBooking(),
    update: () => {},
  };
}
