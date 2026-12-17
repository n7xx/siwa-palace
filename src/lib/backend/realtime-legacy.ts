import { loadLegacySupabase, type LegacySupabaseClient } from "./supabase-config";
import {
  channelStates,
  recomputeLiveState,
  reconnectDelayMs,
  retryHandlers,
  FALLBACK_REFRESH_MS,
  JOIN_TIMEOUT_MS,
  OFFLINE_AFTER_MS,
  type LiveState,
} from "./realtime-shared";

/**
 * Legacy Supabase realtime subscription. Loaded on demand only in legacy
 * mode, so independent-API visitors never download this code. Row-level
 * security applies: a subscriber only hears about rows it may read. A
 * dropped channel is replaced by a fresh one with backoff, and immediately
 * when the browser comes back online or the tab becomes visible again.
 */
export function subscribeLegacyTableChanges(
  key: string,
  onChange: () => void,
  debounceMs: number,
): () => void {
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
    timer = setTimeout(onChange, debounceMs);
  };
  const setState = (s: LiveState) => {
    channelStates.set(name, s);
    recomputeLiveState();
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
        if (document.visibilityState === "visible") onChange();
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
    recomputeLiveState();
    if (channel && supabase) void supabase.removeChannel(channel);
  };
}
