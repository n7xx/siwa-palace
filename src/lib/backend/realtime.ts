import { useEffect, useRef, useSyncExternalStore } from "react";
import {
  isSupabaseConfigured,
  loadLegacySupabase,
  type LegacySupabaseClient,
} from "./supabase-config";
import { independentApiEnabled } from "@/lib/api/config";

/** Live connection state shared by every subscription, shown in the dashboard header. */
export type LiveState = "connecting" | "live" | "offline";
let state: LiveState = "connecting";
const listeners = new Set<() => void>();
const channelStates = new Map<string, LiveState>();
function recompute() {
  const values = [...channelStates.values()];
  const next: LiveState =
    values.length === 0
      ? "connecting"
      : values.includes("offline")
        ? "offline"
        : values.every((v) => v === "live")
          ? "live"
          : "connecting";
  if (next !== state) {
    state = next;
    listeners.forEach((l) => l());
  }
}
export function useLiveState(): LiveState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => "connecting",
  );
}

/** Wait before re-opening a dropped live channel: 2s, 4s, 8s … capped at 30s. */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(30_000, 2_000 * 2 ** Math.max(0, attempt));
}

/** A short drop (sleeping laptop, background tab, Wi-Fi blip) shows "connecting"; only a lasting one shows offline. */
export const OFFLINE_AFTER_MS = 15_000;

/** A join that gets no answer within this time counts as failed and is retried. */
export const JOIN_TIMEOUT_MS = 12_000;

/** While the live link is down (some networks block it), data is re-read this often instead. */
export const FALLBACK_REFRESH_MS = 30_000;

/** Asks every live channel to reconnect now (the dashboard badge is clickable). */
const retryHandlers = new Set<() => void>();
export function retryLiveNow() {
  retryHandlers.forEach((h) => h());
}

/**
 * Calls `onChange` (debounced) whenever any row in the given public tables changes.
 * Row-level security applies: a subscriber only hears about rows it may read.
 * A dropped channel is replaced by a fresh one with backoff, and immediately when the
 * browser comes back online or the tab becomes visible again.
 *
 * Independent API mode rides the backend SSE streams
 * (/api/public/events, /api/admin/events) with reconnect backoff and
 * Last-Event-ID resume; polling covers stream outages.
 */
export function useTableChanges(
  tables: readonly string[],
  onChange: () => void,
  enabled = true,
  debounceMs = 400,
) {
  const cb = useRef(onChange);
  cb.current = onChange;
  const key = tables.join(",");
  useEffect(() => {
    if (!enabled || !key) return;
    if (independentApiEnabled()) {
      // Independent backend SSE: staff tables ride the authenticated
      // admin stream, everything else the public stream. Event data
      // carries only { resource, action, subjectId }; a matching
      // resource (or a resync) triggers the same debounced refetch
      // the legacy channel did. Polling remains the fallback while
      // the stream is down.
      const wanted = new Set(key.split(","));
      const staffStream = ["reservations", "payments", "audit_events", "contact_messages"].some(
        (table) => wanted.has(table),
      );
      const url = staffStream ? "/api/admin/events" : "/api/public/events";
      const name = `sse-${key}-${Math.random().toString(36).slice(2)}`;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let disposed = false;
      let attempt = 0;
      let lastEventId = "";
      const controller = new AbortController();
      const fire = () => {
        clearTimeout(timer);
        timer = setTimeout(() => cb.current(), debounceMs);
      };
      const wake = () => {
        if (document.visibilityState === "visible") fire();
      };
      const setState = (next: LiveState) => {
        channelStates.set(name, next);
        recompute();
      };
      setState("connecting");
      const poll = setInterval(() => {
        if (channelStates.get(name) !== "live") wake();
      }, FALLBACK_REFRESH_MS);
      retryHandlers.add(fire);
      window.addEventListener("online", wake);
      document.addEventListener("visibilitychange", wake);
      void (async () => {
        while (!disposed) {
          try {
            const response = await fetch(url, {
              credentials: "same-origin",
              headers: {
                accept: "text/event-stream",
                ...(lastEventId ? { "last-event-id": lastEventId } : {}),
              },
              signal: controller.signal,
            });
            if (!response.ok || !response.body) throw new Error(`events ${response.status}`);
            attempt = 0;
            setState("live");
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              let boundary = buffer.indexOf("\n\n");
              while (boundary >= 0) {
                const frame = buffer.slice(0, boundary);
                buffer = buffer.slice(boundary + 2);
                boundary = buffer.indexOf("\n\n");
                let eventName = "";
                let data = "";
                for (const line of frame.split("\n")) {
                  if (line.startsWith("id:")) lastEventId = line.slice(3).trim();
                  else if (line.startsWith("event:")) eventName = line.slice(6).trim();
                  else if (line.startsWith("data:")) data += line.slice(5).trim();
                }
                if (eventName === "resync" || eventName === "revoked") {
                  fire();
                  continue;
                }
                if (!data) continue;
                try {
                  const parsed = JSON.parse(data) as { resource?: unknown };
                  if (typeof parsed.resource === "string" && wanted.has(parsed.resource)) fire();
                } catch {
                  // Heartbeats and malformed frames never trigger refetch.
                }
              }
            }
            throw new Error("events stream ended");
          } catch {
            if (disposed) return;
            setState(attempt >= 3 ? "offline" : "connecting");
            attempt += 1;
            await new Promise((resolve) => setTimeout(resolve, reconnectDelayMs(attempt)));
          }
        }
      })();
      return () => {
        disposed = true;
        controller.abort();
        clearTimeout(timer);
        clearInterval(poll);
        retryHandlers.delete(fire);
        window.removeEventListener("online", wake);
        document.removeEventListener("visibilitychange", wake);
        channelStates.delete(name);
        recompute();
      };
    }
    // Legacy realtime needs a configured project; without one there is
    // nothing to subscribe to and public pages must stay silent.
    if (!isSupabaseConfigured) return;
    const name = `live-${key}-${Math.random().toString(36).slice(2)}`;
    let supabase: LegacySupabaseClient | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let offlineTimer: ReturnType<typeof setTimeout> | undefined;
    let joinTimer: ReturnType<typeof setTimeout> | undefined;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let attempt = 0;
    let topicSeq = 0;
    let disposed = false;
    let channel: ReturnType<LegacySupabaseClient["channel"]> | null = null;
    const fire = () => {
      clearTimeout(timer);
      timer = setTimeout(() => cb.current(), debounceMs);
    };
    const setState = (s: LiveState) => {
      channelStates.set(name, s);
      recompute();
    };

    /** Not connected (error, timeout, silent stall): show it and try again with backoff. */
    const fail = (stalled = false, reason?: string) => {
      if (disposed) return;
      if (reason) console.warn("Live updates interrupted:", reason);
      clearTimeout(joinTimer);
      joinTimer = undefined;
      // A join with no answer means the socket is frozen (half-open link, slept laptop): drop it so
      // the retry opens a fresh one instead of queueing behind the dead socket forever.
      if (supabase && (stalled || !supabase.realtime.isConnected()))
        void supabase.realtime.disconnect().catch(() => undefined);
      if (channelStates.get(name) !== "offline") setState("connecting");
      if (!offlineTimer)
        offlineTimer = setTimeout(() => {
          if (!disposed) setState("offline");
        }, OFFLINE_AFTER_MS);
      // Keep the data fresh by re-reading it until the live link is back.
      if (!pollTimer)
        pollTimer = setInterval(() => {
          if (document.visibilityState === "visible") cb.current();
        }, FALLBACK_REFRESH_MS);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => void open(), reconnectDelayMs(attempt++));
    };

    const open = async () => {
      if (disposed) return;
      // Load the legacy client chunk on demand (legacy mode only).
      if (!supabase) {
        try {
          supabase = await loadLegacySupabase();
        } catch {
          fail(false, "legacy client failed to load");
          return;
        }
        if (disposed) return;
      }
      const client = supabase;
      // A token that expired while the laptop slept is refused by the live server: hand it the current one.
      try {
        const { data } = await client.auth.getSession();
        if (disposed) return;
        await client.realtime.setAuth(data.session?.access_token ?? null);
      } catch {
        /* keep the previous token */
      }
      if (disposed) return;
      clearTimeout(retryTimer);
      clearTimeout(joinTimer);
      const previous = channel;
      channel = null;
      if (previous) void client.removeChannel(previous);
      try {
        // Every attempt gets a never-reused topic: the client hands back an existing channel
        // for a known topic, and a half-closed one would never report "connected".
        let next = client.channel(`${name}-${topicSeq++}`);
        for (const table of key.split(",")) {
          next = next.on("postgres_changes", { event: "*", schema: "public", table }, fire);
        }
        channel = next;
        // A join that never answers would otherwise leave the badge on "connecting" forever.
        joinTimer = setTimeout(() => {
          if (channel === next) fail(true);
        }, JOIN_TIMEOUT_MS);
        next.subscribe((status, err) => {
          if (disposed || channel !== next) return;
          if (status === "SUBSCRIBED") {
            attempt = 0;
            clearTimeout(joinTimer);
            joinTimer = undefined;
            clearTimeout(offlineTimer);
            offlineTimer = undefined;
            clearInterval(pollTimer);
            pollTimer = undefined;
            setState("live");
            fire(); // catch up on anything missed while disconnected
            return;
          }
          if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED")
            fail(status === "TIMED_OUT", `${status}${err?.message ? ` ${err.message}` : ""}`);
        });
      } catch (e) {
        fail(false, e instanceof Error ? e.message : String(e));
      }
    };
    const wake = () => {
      if (!disposed && channelStates.get(name) !== "live") {
        attempt = 0;
        void open();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") wake();
    };

    setState("connecting");
    void open();
    retryHandlers.add(wake);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(retryTimer);
      clearTimeout(offlineTimer);
      clearTimeout(joinTimer);
      clearInterval(pollTimer);
      retryHandlers.delete(wake);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", onVisible);
      channelStates.delete(name);
      recompute();
      if (channel && supabase) void supabase.removeChannel(channel);
    };
  }, [key, enabled, debounceMs]);
}
