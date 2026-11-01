/**
 * After a new version is published (or the preview restarts), an open tab can ask for a page
 * file that no longer exists and the screen goes blank. Reload once to pick up the new version;
 * the guard stops a reload loop if the file is genuinely missing.
 */
const KEY = 'siwapalace.chunk-reload-at';
const WINDOW_MS = 30_000;

export function shouldReloadForStaleChunk(lastReloadAt: number | null, now: number): boolean {
  return lastReloadAt === null || now - lastReloadAt > WINDOW_MS;
}

export function isStaleChunkError(message: string): boolean {
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(message);
}

export function installStaleChunkReload(): () => void {
  const reload = (event?: Event) => {
    let last: number | null = null;
    try { const raw = sessionStorage.getItem(KEY); last = raw ? Number(raw) : null; } catch { /* storage blocked */ }
    if (!shouldReloadForStaleChunk(last, Date.now())) return;
    event?.preventDefault();
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked */ }
    window.location.reload();
  };
  const onPreload = (event: Event) => reload(event);
  const onRejection = (event: PromiseRejectionEvent) => {
    const message = event.reason instanceof Error ? event.reason.message : String(event.reason ?? '');
    if (isStaleChunkError(message)) reload();
  };
  window.addEventListener('vite:preloadError', onPreload);
  window.addEventListener('unhandledrejection', onRejection);
  return () => { window.removeEventListener('vite:preloadError', onPreload); window.removeEventListener('unhandledrejection', onRejection); };
}
