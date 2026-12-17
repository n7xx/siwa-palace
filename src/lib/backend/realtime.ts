import { useEffect, useRef, useSyncExternalStore } from "react";
import { independentApiEnabled } from "@/lib/api/config";
import {
  channelStates,
  getLiveState,
  recomputeLiveState,
  reconnectDelayMs,
  retryHandlers,
  subscribeLiveState,
  FALLBACK_REFRESH_MS,
  type LiveState,
} from "./realtime-shared";

export {
  reconnectDelayMs,
  retryLiveNow,
  FALLBACK_REFRESH_MS,
  JOIN_TIMEOUT_MS,
  OFFLINE_AFTER_MS,
  type LiveState,
} from "./realtime-shared";

export function useLiveState(): LiveState {
  return useSyncExternalStore(subscribeLiveState, getLiveState, () => "connecting");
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
    // Independent API only: flag-off mode has no live stream and stays
    // silent instead of falling back to the legacy realtime channel.
    if (!independentApiEnabled()) return;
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
      recomputeLiveState();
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
      recomputeLiveState();
    };
  }, [key, enabled, debounceMs]);
}
