import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Bell, BellRing, CheckCheck, Trash2, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { formatDateTime } from "@/lib/locales";
import { independentApiEnabled } from "@/lib/api/config";
import {
  ADMIN_NOTIFICATION_COUNTS_EVENT,
  ADMIN_NOTIFICATION_ITEMS_KEY,
  DEFAULT_NOTIFICATION_PREFERENCES,
  markNotificationsReadForRoute,
  mergeNotifications,
  notificationRoute,
  notificationTone,
  parseNotificationPreferences,
  shouldNotify,
  unreadNotificationCountsByRoute,
  type AdminNotification,
  type NotificationCategory,
  type NotificationPreferences,
} from "@/lib/admin-notifications";
import { notificationCopy, type NotificationCopyKey } from "@/lib/admin-notification-copy";
import { createTabBadge, type TabBadgeController } from "@/lib/tab-badge";

const PREF_KEY = "siwa-admin-notification-preferences";
const ITEMS_KEY = ADMIN_NOTIFICATION_ITEMS_KEY;
const CATEGORIES: NotificationCategory[] = ["bookings", "money", "messages", "website"];

function loadPreferences(): NotificationPreferences {
  try {
    return parseNotificationPreferences(JSON.parse(localStorage.getItem(PREF_KEY) ?? "null"));
  } catch {
    return DEFAULT_NOTIFICATION_PREFERENCES;
  }
}
function loadItems(): AdminNotification[] {
  try {
    const value = JSON.parse(localStorage.getItem(ITEMS_KEY) ?? "[]") as unknown;
    return Array.isArray(value) ? (value as AdminNotification[]).slice(0, 50) : [];
  } catch {
    return [];
  }
}

export function AdminNotifications() {
  const { lang } = useI18n();
  const copy = useCallback((key: NotificationCopyKey) => notificationCopy(lang, key), [lang]);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AdminNotification[]>(loadItems);
  const [preferences, setPreferences] = useState<NotificationPreferences>(loadPreferences);
  const [soundReady, setSoundReady] = useState(false);
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const audioRef = useRef<AudioContext | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const lastSoundAt = useRef(0);
  const unread = items.filter((item) => !item.read).length;

  useEffect(() => {
    localStorage.setItem(PREF_KEY, JSON.stringify(preferences));
  }, [preferences]);
  useEffect(() => {
    setOpen(false);
    // Opening a dashboard tab clears its sidebar badge (and only its own).
    setItems((rows) => markNotificationsReadForRoute(rows, pathname));
  }, [pathname]);
  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent(ADMIN_NOTIFICATION_COUNTS_EVENT, {
        detail: unreadNotificationCountsByRoute(items),
      }),
    );
  }, [items]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);
  useEffect(() => {
    localStorage.setItem(ITEMS_KEY, JSON.stringify(items.slice(0, 50)));
  }, [items]);

  const unlockSound = useCallback(async () => {
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return false;
    audioRef.current ??= new AudioCtor();
    if (audioRef.current.state === "suspended") await audioRef.current.resume();
    setSoundReady(audioRef.current.state === "running");
    return audioRef.current.state === "running";
  }, []);

  const playSound = useCallback(
    async (category: NotificationCategory, force = false) => {
      if (!force && (!preferencesRef.current.sound || Date.now() - lastSoundAt.current < 1200))
        return;
      if (!(await unlockSound()) || !audioRef.current) return;
      lastSoundAt.current = Date.now();
      const context = audioRef.current;
      notificationTone(category).forEach((frequency, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const start = context.currentTime + index * 0.14;
        oscillator.type = "sine";
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.16, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.24);
      });
    },
    [unlockSound],
  );

  const titleFor = useCallback(
    (item: AdminNotification) => {
      if (item.category === "bookings")
        return copy(item.action === "created" ? "newBooking" : "bookingUpdated");
      if (item.category === "money")
        return copy(item.action === "created" ? "newMoney" : "moneyUpdated");
      if (item.category === "messages")
        return copy(item.action === "created" ? "newMessage" : "messageUpdated");
      return copy("websiteUpdated");
    },
    [copy],
  );

  const tabBadgeRef = useRef<TabBadgeController | null>(null);
  useEffect(() => {
    tabBadgeRef.current = createTabBadge();
    return () => {
      tabBadgeRef.current?.dispose();
      tabBadgeRef.current = null;
    };
  }, []);
  const latestUnread = items.find((item) => !item.read);
  const latestUnreadTitle = latestUnread ? titleFor(latestUnread) : "";
  useEffect(() => {
    tabBadgeRef.current?.update(unread, latestUnreadTitle);
  }, [latestUnreadTitle, unread]);

  useEffect(() => {
    if (!independentApiEnabled()) return;
    let disposed = false;
    let controller = new AbortController();
    let lastEventId = localStorage.getItem("siwa-admin-notification-last-id") ?? "";
    let attempt = 0;
    const seen = new Set(itemsRef.current.map((item) => item.id));
    void (async () => {
      while (!disposed) {
        try {
          controller = new AbortController();
          const response = await fetch("/api/admin/events", {
            credentials: "same-origin",
            headers: {
              accept: "text/event-stream",
              ...(lastEventId ? { "last-event-id": lastEventId } : {}),
            },
            signal: controller.signal,
          });
          if (!response.ok || !response.body) throw new Error("notification_stream_unavailable");
          attempt = 0;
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
              let id = "";
              let data = "";
              for (const line of frame.split("\n")) {
                if (line.startsWith("id:")) id = line.slice(3).trim();
                if (line.startsWith("data:")) data += line.slice(5).trim();
              }
              if (!id || !data) continue;
              lastEventId = id;
              localStorage.setItem("siwa-admin-notification-last-id", id);
              try {
                const parsed = JSON.parse(data) as {
                  resource?: unknown;
                  action?: unknown;
                  subjectId?: unknown;
                  at?: unknown;
                };
                if (typeof parsed.resource !== "string" || typeof parsed.action !== "string")
                  continue;
                const notification = shouldNotify(
                  {
                    id,
                    resource: parsed.resource,
                    action: parsed.action,
                    subjectId: typeof parsed.subjectId === "string" ? parsed.subjectId : null,
                    at: typeof parsed.at === "string" ? parsed.at : new Date().toISOString(),
                  },
                  preferencesRef.current,
                  seen,
                );
                seen.add(id);
                if (!notification) continue;
                setItems((current) => mergeNotifications(current, [notification]));
                const title = titleFor(notification);
                toast(title, { description: copy(notification.category) });
                void playSound(notification.category);
                if (
                  preferencesRef.current.browser &&
                  document.visibilityState === "hidden" &&
                  "Notification" in window &&
                  Notification.permission === "granted"
                ) {
                  new Notification(title, { body: "Siwa Palace", tag: `siwa-${id}` });
                }
              } catch {
                // Ignore malformed frames; data refetch streams remain authoritative.
              }
            }
          }
          throw new Error("notification_stream_ended");
        } catch {
          if (disposed) return;
          attempt += 1;
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(30_000, 1000 * 2 ** attempt)),
          );
        }
      }
    })();
    return () => {
      disposed = true;
      controller.abort();
    };
  }, [copy, playSound, titleFor]);

  const toggleBrowser = async (checked: boolean) => {
    if (checked && "Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
    setPreferences((current) => ({
      ...current,
      browser: checked && "Notification" in window && Notification.permission === "granted",
    }));
  };

  const panel = useMemo(
    () => (
      <div className="absolute end-0 top-12 z-50 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-4 shadow-xl">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold">{copy("title")}</h2>
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setItems((rows) => rows.map((row) => ({ ...row, read: true })))}
            >
              <CheckCheck /> {copy("markAllRead")}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={copy("clear")}
              onClick={() => setItems([])}
            >
              <Trash2 />
            </Button>
          </div>
        </div>
        <div className="mt-3 max-h-72 space-y-2 overflow-y-auto pe-1">
          {items.length ? (
            items.map((item) => (
              <Link
                key={item.id}
                to={notificationRoute(item.resource)}
                onClick={() => {
                  setItems((rows) =>
                    rows.map((row) => (row.id === item.id ? { ...row, read: true } : row)),
                  );
                  setOpen(false);
                }}
                className={`block rounded-lg border p-3 text-sm ${item.read ? "border-border" : "border-primary/40 bg-primary/5"}`}
              >
                <span className="font-medium">{titleFor(item)}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {copy(item.category)} ·{" "}
                  {formatDateTime(lang, item.at, { dateStyle: "medium", timeStyle: "short" })}
                </span>
              </Link>
            ))
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">{copy("empty")}</p>
          )}
        </div>
        <fieldset className="mt-4 border-t border-border pt-3">
          <legend className="text-sm font-medium">{copy("settings")}</legend>
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
            {CATEGORIES.map((category) => (
              <label key={category} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={preferences.categories[category]}
                  onChange={(event) =>
                    setPreferences((current) => ({
                      ...current,
                      categories: { ...current.categories, [category]: event.target.checked },
                    }))
                  }
                />
                {copy(category)}
              </label>
            ))}
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={preferences.sound}
                onChange={(event) =>
                  setPreferences((current) => ({ ...current, sound: event.target.checked }))
                }
              />
              {preferences.sound ? copy("soundOn") : copy("soundOff")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={preferences.browser}
                onChange={(event) => void toggleBrowser(event.target.checked)}
              />
              {copy("browser")}
            </label>
          </div>
          <Button
            className="mt-3 w-full"
            variant="outline"
            onClick={async () => {
              setPreferences((current) => ({ ...current, enabled: true, sound: true }));
              await playSound("money", true);
            }}
          >
            {soundReady ? <Volume2 /> : <VolumeX />}
            {soundReady ? copy("testSound") : copy("enableSound")}
          </Button>
        </fieldset>
      </div>
    ),
    [copy, items, lang, playSound, preferences, soundReady, titleFor],
  );

  return (
    <div className="relative" ref={rootRef}>
      <Button
        variant="ghost"
        size="icon"
        aria-label={`${copy("title")}: ${unread} ${copy("unread")}`}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          setOpen((value) => !value);
          void unlockSound();
        }}
      >
        {unread ? <BellRing /> : <Bell />}
        {unread > 0 && (
          <span className="absolute -end-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Button>
      {open && panel}
    </div>
  );
}
