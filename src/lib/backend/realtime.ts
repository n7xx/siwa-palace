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
 * Calls `onChange` (debounced) whenever a matching backend resource changes.
 * The independent API rides the backend SSE streams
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
      // Only staff-only resources select the authenticated stream.
      // physical_rooms, inventory_blocks and booking_settings are
      // public invalidations too: classifying them as staff sent
      // anonymous visitors into a permanent /api/admin/events 401
      // retry loop (production PageSpeed, 2026-12-18). Staff booking
      // still selects the admin stream via reservations/payments.
      const staffStream = [
        "reservations",
        "payments",
        "audit_events",
        "contact_messages",
        "email_outbox",
        "notification_settings",
        "user_roles",
        "invitations",
        "storage_objects",
      ].some((table) => wanted.has(table));
      const url = staffStream ? "/api/admin/events" : "/api/public/events";
      const name = `sse-${key}-${Math.random().toString(36).slice(2)}`;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let disposed = false;
      let attempt = 0;
      let lastEventId = "";
      let controller = new AbortController();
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
      if (staffStream) setState("connecting");
      const poll = setInterval(() => {
        if (channelStates.get(name) !== "live") wake();
      }, FALLBACK_REFRESH_MS);
      let lastFrameAt = Date.now();
      const watchdog = setInterval(() => {
        if (channelStates.get(name) === "live" && Date.now() - lastFrameAt > 35_000) {
          setState("connecting");
          controller.abort();
        }
      }, 5_000);
      const retry = () => {
        fire();
        if (channelStates.get(name) !== "live") controller.abort();
      };
      retryHandlers.add(retry);
      window.addEventListener("online", wake);
      document.addEventListener("visibilitychange", wake);
      void (async () => {
        if (!staffStream) {
          // Anonymous visitors get fresh server-rendered content, so the
          // long-lived public stream waits for first engagement instead
          // of opening on a timer: an idle timer still opened it inside
          // page-audit windows, where the long-lived fetch logged
          // ERR_TIMED_OUT console errors (production PageSpeed stayed
          // at Best Practices 96 after the 5s deferral). Polling above
          // covers visitors who never interact; staff streams stay
          // immediate.
          await new Promise<void>((resolve) => {
            function done() {
              window.removeEventListener("pointerdown", done);
              window.removeEventListener("keydown", done);
              window.removeEventListener("scroll", done);
              resolve();
            }
            window.addEventListener("pointerdown", done, {
              once: true,
              passive: true,
            });
            window.addEventListener("keydown", done, { once: true });
            window.addEventListener("scroll", done, {
              once: true,
              passive: true,
            });
          });
          if (disposed) return;
          setState("connecting");
        }
        while (!disposed) {
          try {
            controller = new AbortController();
            // A stream whose headers never arrive (proxy buffering,
            // half-open socket) must fail fast and retry instead of
            // sitting in Connecting until the 35s watchdog.
            const joinTimer = setTimeout(() => controller.abort(), 8_000);
            const response = await fetch(url, {
              credentials: "same-origin",
              headers: {
                accept: "text/event-stream",
                ...(lastEventId ? { "last-event-id": lastEventId } : {}),
              },
              signal: controller.signal,
            });
            clearTimeout(joinTimer);
            if (!response.ok || !response.body) throw new Error(`events ${response.status}`);
            attempt = 0;
            setState("live");
            fire();
            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              lastFrameAt = Date.now();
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
                if (eventName === "revoked") {
                  disposed = true;
                  window.dispatchEvent(new Event("siwa:identity-revoked"));
                  controller.abort();
                  return;
                }
                if (eventName === "resync") {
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
            const delay = reconnectDelayMs(attempt);
            attempt += 1;
            await new Promise((resolve) => setTimeout(resolve, delay));
          }
        }
      })();
      return () => {
        disposed = true;
        controller.abort();
        clearTimeout(timer);
        clearInterval(poll);
        clearInterval(watchdog);
        retryHandlers.delete(retry);
        window.removeEventListener("online", wake);
        document.removeEventListener("visibilitychange", wake);
        channelStates.delete(name);
        recomputeLiveState();
      };
    }
    // Independent-API only: with the cutover flag off there is no legacy
    // realtime fallback. Report offline honestly and keep visible tabs
    // fresh through the same bounded polling fallback used during SSE
    // outages, rather than loading the retired Supabase browser client.
    const name = `offline-${key}-${Math.random().toString(36).slice(2)}`;
    const wake = () => {
      if (document.visibilityState === "visible") cb.current();
    };
    channelStates.set(name, "offline");
    recomputeLiveState();
    const poll = setInterval(wake, FALLBACK_REFRESH_MS);
    retryHandlers.add(wake);
    window.addEventListener("online", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      clearInterval(poll);
      retryHandlers.delete(wake);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
      channelStates.delete(name);
      recomputeLiveState();
    };
  }, [key, enabled, debounceMs]);
}
