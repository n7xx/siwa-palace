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

/**
 * Calls `onChange` (debounced) whenever any row in the given public tables changes.
 * Row-level security applies: a subscriber only hears about rows it may read.
 */
export function useTableChanges(tables: readonly string[], onChange: () => void, enabled = true, debounceMs = 400) {
  const cb = useRef(onChange);
  cb.current = onChange;
  const key = tables.join(",");
  useEffect(() => {
    if (!enabled || !key) return;
    const name = `live-${key}-${Math.random().toString(36).slice(2)}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fire = () => { clearTimeout(timer); timer = setTimeout(() => cb.current(), debounceMs); };
    let channel = supabase.channel(name);
    for (const table of key.split(",")) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, fire);
    }
    channelStates.set(name, "connecting"); recompute();
    let disposed = false;
    channel.subscribe((status) => {
      if (disposed) return;
      console.info("[live]", name.slice(0, 30), status);
      channelStates.set(name, status === "SUBSCRIBED" ? "live" : status === "CLOSED" ? "connecting" : status === "CHANNEL_ERROR" || status === "TIMED_OUT" ? "offline" : "connecting");
      recompute();
      // After a reconnect, catch up on anything missed while disconnected.
      if (status === "SUBSCRIBED") fire();
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      channelStates.delete(name); recompute();
      void supabase.removeChannel(channel);
    };
  }, [key, enabled, debounceMs]);
}
