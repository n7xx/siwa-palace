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

const STAFF_RESOURCES = [
  "reservations",
  "payments",
  "audit_events",
  "contact_messages",
  "support_inbox",
  "email_outbox",
  "notification_settings",
  "user_roles",
  "invitations",
  "storage_objects",
] as const;

const CUSTOMER_RESOURCES = ["tab_payment_link", "support_chat"] as const;

/**
 * Shared SSE connections, multiplexed by stream URL. Every hook used to
 * open its own fetch stream (dashboard: 8+ simultaneous streams per tab);
 * now all subscribers on /api/admin/events share one connection and all
 * public subscribers share another. Dispatch is by resource name, with
 * Last-Event-ID resume, jittered reconnect backoff, a heartbeat watchdog,
 * and per-subscriber polling fallback while the stream is down.
 */
interface Subscriber {
  wanted: Set<string>;
  fire: () => void;
}

interface SharedStream {
  url: string;
  staff: boolean;
  name: string;
  subscribers: Set<Subscriber>;
  controller: AbortController;
  disposed: boolean;
  lastEventId: string;
  lastFrameAt: number;
  watchdog: ReturnType<typeof setInterval>;
  retry: () => void;
}

const streams = new Map<string, SharedStream>();

function setStreamState(stream: SharedStream, next: LiveState) {
  channelStates.set(stream.name, next);
  recomputeLiveState();
}

function fireAll(stream: SharedStream) {
  for (const sub of stream.subscribers) sub.fire();
}

async function waitForEngagement(): Promise<void> {
  // Anonymous visitors get fresh server-rendered content, so the
  // long-lived public stream waits for first engagement instead of
  // opening on a timer (page-audit windows logged ERR_TIMED_OUT).
  await new Promise<void>((resolve) => {
    function done() {
      window.removeEventListener("pointerdown", done);
      window.removeEventListener("keydown", done);
      window.removeEventListener("scroll", done);
      resolve();
    }
    window.addEventListener("pointerdown", done, { once: true, passive: true });
    window.addEventListener("keydown", done, { once: true });
    window.addEventListener("scroll", done, { once: true, passive: true });
  });
}

function ensureStream(url: string, staff: boolean): SharedStream {
  const existing = streams.get(url);
  if (existing) return existing;
  const stream: SharedStream = {
    url,
    staff,
    name: `sse-${url}`,
    subscribers: new Set(),
    controller: new AbortController(),
    disposed: false,
    lastEventId: "",
    lastFrameAt: Date.now(),
    watchdog: setInterval(() => {
      if (channelStates.get(stream.name) === "live" && Date.now() - stream.lastFrameAt > 35_000) {
        setStreamState(stream, "connecting");
        stream.controller.abort();
      }
    }, 5_000),
    retry: () => {
      fireAll(stream);
      if (channelStates.get(stream.name) !== "live") stream.controller.abort();
    },
  };
  streams.set(url, stream);
  retryHandlers.add(stream.retry);
  if (staff) setStreamState(stream, "connecting");
  void runStream(stream);
  return stream;
}

function teardownStream(stream: SharedStream) {
  stream.disposed = true;
  stream.controller.abort();
  clearInterval(stream.watchdog);
  retryHandlers.delete(stream.retry);
  channelStates.delete(stream.name);
  recomputeLiveState();
  if (streams.get(stream.url) === stream) streams.delete(stream.url);
}

async function runStream(stream: SharedStream): Promise<void> {
  if (!stream.staff) {
    await waitForEngagement();
    if (stream.disposed) return;
    setStreamState(stream, "connecting");
  }
  let attempt = 0;
  while (!stream.disposed) {
    try {
      stream.controller = new AbortController();
      const joinTimer = setTimeout(() => stream.controller.abort(), 8_000);
      const response = await fetch(stream.url, {
        credentials: "same-origin",
        headers: {
          accept: "text/event-stream",
          ...(stream.lastEventId ? { "last-event-id": stream.lastEventId } : {}),
        },
        signal: stream.controller.signal,
      });
      clearTimeout(joinTimer);
      if (!response.ok || !response.body) {
        const error = new Error(`events ${response.status}`) as Error & { status?: number };
        error.status = response.status;
        throw error;
      }
      attempt = 0;
      stream.lastFrameAt = Date.now();
      setStreamState(stream, "live");
      fireAll(stream);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        stream.lastFrameAt = Date.now();
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.indexOf("\n\n");
        while (boundary >= 0) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          boundary = buffer.indexOf("\n\n");
          let eventName = "";
          let data = "";
          for (const line of frame.split("\n")) {
            if (line.startsWith("id:")) stream.lastEventId = line.slice(3).trim();
            else if (line.startsWith("event:")) eventName = line.slice(6).trim();
            else if (line.startsWith("data:")) data += line.slice(5).trim();
          }
          if (eventName === "revoked") {
            window.dispatchEvent(new Event("siwa:identity-revoked"));
            teardownStream(stream);
            return;
          }
          if (eventName === "resync") {
            fireAll(stream);
            continue;
          }
          if (!data) continue;
          try {
            const parsed = JSON.parse(data) as { resource?: unknown };
            if (typeof parsed.resource === "string") {
              for (const sub of stream.subscribers) {
                if (sub.wanted.has(parsed.resource)) sub.fire();
              }
            }
          } catch {
            // Heartbeats and malformed frames never trigger refetch.
          }
        }
      }
      throw new Error("events stream ended");
    } catch (error) {
      if (stream.disposed) return;
      const status = (error as { status?: unknown } | null)?.status;
      if (status === 401 || status === 403) {
        // Auth refusal is not transient: retrying only spams the
        // console with 401s. Polling fallback keeps subscribers
        // fresh, and a later sign-in mounts a fresh stream.
        setStreamState(stream, "offline");
        teardownStream(stream);
        return;
      }
      setStreamState(stream, attempt >= 3 ? "offline" : "connecting");
      const delay = reconnectDelayMs(attempt);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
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
      const wanted = new Set(key.split(","));
      // Only staff-only resources select the authenticated stream.
      // physical_rooms, inventory_blocks and booking_settings are
      // public invalidations too: classifying them as staff sent
      // anonymous visitors into a permanent /api/admin/events 401
      // retry loop (production PageSpeed, 2026-12-18).
      const customerStream = CUSTOMER_RESOURCES.some((table) => wanted.has(table));
      const staffStream = !customerStream && STAFF_RESOURCES.some((table) => wanted.has(table));
      const url = customerStream
        ? "/api/me/events"
        : staffStream
          ? "/api/admin/events"
          : "/api/public/events";
      let timer: ReturnType<typeof setTimeout> | undefined;
      const subscriber: Subscriber = {
        wanted,
        fire: () => {
          clearTimeout(timer);
          timer = setTimeout(() => cb.current(), debounceMs);
        },
      };
      const stream = ensureStream(url, staffStream || customerStream);
      stream.subscribers.add(subscriber);
      const wake = () => {
        if (document.visibilityState === "visible") subscriber.fire();
      };
      const poll = setInterval(() => {
        if (channelStates.get(stream.name) !== "live") wake();
      }, FALLBACK_REFRESH_MS);
      window.addEventListener("online", wake);
      document.addEventListener("visibilitychange", wake);
      return () => {
        clearTimeout(timer);
        clearInterval(poll);
        window.removeEventListener("online", wake);
        document.removeEventListener("visibilitychange", wake);
        stream.subscribers.delete(subscriber);
        if (stream.subscribers.size === 0) teardownStream(stream);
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
