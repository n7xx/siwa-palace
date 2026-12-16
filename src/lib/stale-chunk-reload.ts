/**
 * After a new version is published (or the preview restarts), an open tab can ask for a page
 * file that no longer exists and the screen goes blank. Reload once to pick up the new version;
 * the time guard stops a reload loop if the file is genuinely missing.
 */
const KEY = "siwapalace.chunk-reload-at";
const WINDOW_MS = 30_000;

export function shouldReloadForStaleChunk(lastReloadAt: number | null, now: number): boolean {
  return lastReloadAt === null || !Number.isFinite(lastReloadAt) || now - lastReloadAt > WINDOW_MS;
}

export function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(
    message,
  );
}

/** Reloads the page once per 30 seconds; returns whether a reload was started. */
export function reloadForStaleChunk(): boolean {
  let last: number | null = null;
  try {
    const raw = sessionStorage.getItem(KEY);
    last = raw ? Number(raw) : null;
  } catch {
    /* storage blocked */
  }
  if (!shouldReloadForStaleChunk(last, Date.now())) return false;
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* storage blocked */
  }
  window.location.reload();
  return true;
}

export function installStaleChunkReload(): () => void {
  const onPreload = (event: Event) => {
    if (reloadForStaleChunk()) event.preventDefault();
  };
  window.addEventListener("vite:preloadError", onPreload);
  return () => window.removeEventListener("vite:preloadError", onPreload);
}
