/** Live connection state shared by every subscription, shown in the dashboard header. */
export type LiveState = "connecting" | "live" | "offline";
let state: LiveState = "connecting";
const listeners = new Set<() => void>();
export const channelStates = new Map<string, LiveState>();
export function recomputeLiveState() {
  const values = [...channelStates.values()];
  // One live channel proves realtime works; slower sibling channels
  // (deferred public streams, reconnecting tabs) must not pin the
  // badge to Connecting for 15s+ after the admin stream is up.
  const next: LiveState =
    values.length === 0
      ? "connecting"
      : values.includes("live")
        ? "live"
        : values.every((v) => v === "offline")
          ? "offline"
          : "connecting";
  if (next !== state) {
    state = next;
    listeners.forEach((l) => l());
  }
}
export function subscribeLiveState(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function getLiveState(): LiveState {
  return state;
}

/**
 * Wait before re-opening a dropped live channel: 2s, 4s, 8s … capped at
 * 30s, with full jitter so many tabs/clients dropped together (deploy,
 * network blip) do not reconnect in lockstep and thundering-herd the API.
 */
export function reconnectDelayMs(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(30_000, 2_000 * 2 ** Math.max(0, attempt));
  return Math.floor(ceiling / 2 + random() * (ceiling / 2));
}

/** A short drop (sleeping laptop, background tab, Wi-Fi blip) shows "connecting"; only a lasting one shows offline. */
export const OFFLINE_AFTER_MS = 15_000;

/** A join that gets no answer within this time counts as failed and is retried. */
export const JOIN_TIMEOUT_MS = 12_000;

/** While the live link is down (some networks block it), data is re-read this often instead. */
export const FALLBACK_REFRESH_MS = 30_000;

/** Asks every live channel to reconnect now (the dashboard badge is clickable). */
export const retryHandlers = new Set<() => void>();
export function retryLiveNow() {
  retryHandlers.forEach((h) => h());
}
