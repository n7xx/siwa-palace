import { useEffect, useRef, useSyncExternalStore } from "react";
import { supabase } from "./supabase-client";

/** Live connection state shared by every subscription, shown in the dashboard header. */
export type LiveState = "connecting" | "live" | "offline";
let state: LiveState = "connecting";
const listeners = new Set<() => void>();
const channelStates = new Map<string, LiveState>();
function recompute() {
  const values = [...channelStates.values()];
  const next: LiveState = values.length === 0 ? "connecting" : values.includes("offline") ? "offline" : values.every((v) => v === "live") ? "live" : "connecting";
  if (next !== state) { state = next; listeners.forEach((l) => l()); }
}
export function useLiveState(): LiveState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state, () => "connecting");
}

/** Wait before re-opening a dropped live channel: 2s, 4s, 8s … capped at 30s. */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(30_000, 2_000 * 2 ** Math.max(0, attempt));
}

/** A short drop (sleeping laptop, background tab, Wi-Fi blip) shows "connecting"; only a lasting one shows offline. */
export const OFFLINE_AFTER_MS = 15_000;

/**
 * Calls `onChange` (debounced) whenever any row in the given public tables changes.
 * Row-level security applies: a subscriber only hears about rows it may read.
 * A dropped channel is replaced by a fresh one with backoff, and immediately when the
 * browser comes back online or the tab becomes visible again.
 */
export function useTableChanges(tables: readonly string[], onChange: () => void, enabled = true, debounceMs = 400) {
  const cb = useRef(onChange);
  cb.current = onChange;
  const key = tables.join(",");
  useEffect(() => {
    if (!enabled || !key) return;
    const name = `live-${key}-${Math.random().toString(36).slice(2)}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let offlineTimer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let disposed = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const fire = () => { clearTimeout(timer); timer = setTimeout(() => cb.current(), debounceMs); };
    const setState = (s: LiveState) => { channelStates.set(name, s); recompute(); };

    const open = () => {
      if (disposed) return;
      clearTimeout(retryTimer);
      const previous = channel;
      if (previous) void supabase.removeChannel(previous);
      // Each attempt gets its own topic so a half-closed old channel can never be reused.
      let next = supabase.channel(`${name}-${attempt}`);
      for (const table of key.split(",")) {
        next = next.on("postgres_changes", { event: "*", schema: "public", table }, fire);
      }
      channel = next;
      next.subscribe((status) => {
        if (disposed || channel !== next) return;
        if (status === "SUBSCRIBED") {
          attempt = 0;
          clearTimeout(offlineTimer); offlineTimer = undefined;
          setState("live");
          fire(); // catch up on anything missed while disconnected
          return;
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setState("connecting");
          if (!offlineTimer) offlineTimer = setTimeout(() => { if (!disposed) setState("offline"); }, OFFLINE_AFTER_MS);
          clearTimeout(retryTimer);
          retryTimer = setTimeout(open, reconnectDelayMs(attempt++));
        }
      });
    };
    const wake = () => { if (!disposed && channelStates.get(name) !== "live") { attempt = 0; open(); } };
    const onVisible = () => { if (document.visibilityState === "visible") wake(); };

    setState("connecting");
    open();
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      clearTimeout(timer); clearTimeout(retryTimer); clearTimeout(offlineTimer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", onVisible);
      channelStates.delete(name); recompute();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [key, enabled, debounceMs]);
}
