import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useRouterState } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Banknote,
  Bell,
  BellRing,
  CalendarCheck2,
  CheckCheck,
  Globe2,
  Mail,
  Settings2,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { formatDateTime, formatNumber } from "@/lib/locales";
import { independentApiEnabled } from "@/lib/api/config";
import {
  ADMIN_NOTIFICATION_COUNTS_EVENT,
  ADMIN_NOTIFICATION_ITEMS_KEY,
  DEFAULT_NOTIFICATION_PREFERENCES,
  createNotificationToastGate,
  groupNotifications,
  hasVisibleActionToast,
  markNotificationsReadForRoute,
  mergeNotifications,
  notificationRoute,
  notificationToastId,
  notificationTone,
  parseNotificationPreferences,
  shouldNotify,
  unreadNotificationCount,
  unreadNotificationCountsByRoute,
  visibleNotifications,
  type AdminNotification,
  type NotificationCategory,
  type NotificationPreferences,
} from "@/lib/admin-notifications";
import { notificationCopy, type NotificationCopyKey } from "@/lib/admin-notification-copy";
import {
  notificationPanelPosition,
  type NotificationPanelPosition,
} from "@/lib/admin-notification-panel";
import { createTabBadge, type TabBadgeController } from "@/lib/tab-badge";
import { useStaffRole } from "@/lib/backend/roles";

const PREF_KEY = "siwa-admin-notification-preferences";
const ITEMS_KEY = ADMIN_NOTIFICATION_ITEMS_KEY;
const CATEGORIES: NotificationCategory[] = ["bookings", "money", "messages", "website"];
const CATEGORY_ICONS = {
  bookings: CalendarCheck2,
  money: Banknote,
  messages: Mail,
  website: Globe2,
} satisfies Record<NotificationCategory, typeof Bell>;
const CATEGORY_STYLES: Record<NotificationCategory, string> = {
  bookings: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  money: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  messages: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  website: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};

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
  const { lang, dir } = useI18n();
  const role = useStaffRole();
  const rolesRef = useRef(role.roles);
  rolesRef.current = role.roles;
  const copy = useCallback((key: NotificationCopyKey) => notificationCopy(lang, key), [lang]);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AdminNotification[]>(loadItems);
  const [preferences, setPreferences] = useState<NotificationPreferences>(loadPreferences);
  const [soundReady, setSoundReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const preferencesRef = useRef(preferences);
  preferencesRef.current = preferences;
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const audioRef = useRef<AudioContext | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [panelPosition, setPanelPosition] = useState<NotificationPanelPosition | null>(null);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const lastSoundAt = useRef(0);
  // One toast per action: the gate records synchronously, unlike items
  // state, so an SSE burst from one multi-table write collapses to one.
  const toastGateRef = useRef(createNotificationToastGate());
  const toastTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  useEffect(() => {
    const timers = toastTimersRef.current;
    return () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);
  const unread = unreadNotificationCount(items);

  useEffect(() => {
    localStorage.setItem(PREF_KEY, JSON.stringify(preferences));
  }, [preferences]);
  // A previous admin session on this browser must not leak its stored
  // notifications (or their forbidden links) to staff/viewer (#56).
  useEffect(() => {
    if (role.loading) return;
    setItems((rows) => {
      const visible = visibleNotifications(rows, role.roles);
      return visible.length === rows.length ? rows : visible;
    });
  }, [role.loading, role.roles]);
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
  useLayoutEffect(() => {
    if (!open) {
      setPanelPosition(null);
      return;
    }
    const updatePosition = () => {
      const anchor = rootRef.current?.getBoundingClientRect();
      if (!anchor) return;
      setPanelPosition(
        notificationPanelPosition(anchor, window.innerWidth, window.innerHeight, dir),
      );
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [dir, open]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !panelRef.current?.contains(target)) {
        setOpen(false);
      }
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
      if (item.resource === "tab_payment_link_delivery") {
        if (item.action === "delivered") return copy("tabLinkEmailDelivered");
        if (item.action === "seen") return copy("tabLinkAccountSeen");
        if (item.action === "failed") return copy("tabLinkEmailFailed");
      }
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
                  Date.now(),
                  rolesRef.current,
                );
                seen.add(id);
                if (!notification) continue;
                setItems((current) => mergeNotifications(current, [notification]));
                const isTabDelivery = notification.resource === "tab_payment_link_delivery";
                if (!toastGateRef.current.tryAcquire(notification)) continue;
                const title = titleFor(notification);
                // Wait a beat: if the action's own feedback toast is
                // already on screen, that is the one notification for
                // this action and the SSE toast stands down.
                const timer = setTimeout(() => {
                  toastTimersRef.current.delete(timer);
                  if (hasVisibleActionToast()) return;
                  if (isTabDelivery && notification.action === "failed") {
                    toast.error(title, {
                      id: notificationToastId(notification),
                      description: copy("tabPaymentLink"),
                      duration: 10_000,
                      closeButton: true,
                    });
                  } else if (isTabDelivery) {
                    toast.success(title, {
                      id: notificationToastId(notification),
                      description: copy("tabPaymentLink"),
                      duration: 10_000,
                      closeButton: true,
                    });
                  } else {
                    toast(title, {
                      id: notificationToastId(notification),
                      description: copy(notification.category),
                    });
                  }
                  void playSound(notification.category);
                  if (
                    preferencesRef.current.browser &&
                    document.visibilityState === "hidden" &&
                    "Notification" in window &&
                    Notification.permission === "granted"
                  ) {
                    new Notification(title, { body: "Siwa Palace", tag: `siwa-${id}` });
                  }
                }, 700);
                toastTimersRef.current.add(timer);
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

  const groups = groupNotifications(items);
  const resourceLabel = (resource: string) => {
    switch (resource) {
      case "reservations":
        return copy("reservations");
      case "payments":
        return copy("payments");
      case "tab_receipts":
        return copy("tabReceipts");
      case "contact_messages":
        return copy("contactMessages");
      case "support_inbox":
        return copy("supportChat");
      case "email_outbox":
        return copy("emailOutbox");
      case "tab_payment_link_delivery":
        return copy("tabPaymentLink");
      case "room_categories":
      case "physical_rooms":
        return copy("rooms");
      case "rate_plans":
        return copy("rates");
      case "inventory_blocks":
        return copy("inventory");
      case "gallery_items":
        return copy("gallery");
      case "site_content":
      case "faqs":
        return copy("content");
      case "user_roles":
      case "invitations":
        return copy("users");
      case "storage_objects":
        return copy("storage");
      case "inventory_holds":
        return copy("holds");
      case "site_settings":
      case "booking_settings":
      case "notification_settings":
        return copy("settings");
      default:
        return copy("system");
    }
  };
  const cairoDay = (value: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(value);
  const notificationTime = (value: string) => {
    const date = new Date(value);
    const time = formatDateTime(lang, date, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Africa/Cairo",
    });
    if (cairoDay(date) === cairoDay(new Date())) return `${copy("today")} · ${time}`;
    if (cairoDay(date) === cairoDay(new Date(Date.now() - 86_400_000)))
      return `${copy("yesterday")} · ${time}`;
    const sameYear = cairoDay(date).slice(0, 4) === cairoDay(new Date()).slice(0, 4);
    const day = formatDateTime(lang, date, {
      day: "numeric",
      month: "short",
      ...(sameYear ? {} : { year: "numeric" }),
      timeZone: "Africa/Cairo",
    });
    return `${day} · ${time}`;
  };

  const panel = (
    <div
      ref={panelRef}
      role="dialog"
      aria-label={copy("title")}
      style={
        panelPosition
          ? {
              left: panelPosition.left,
              top: panelPosition.top,
              width: panelPosition.width,
              maxHeight: panelPosition.maxHeight,
            }
          : { visibility: "hidden" }
      }
      className="premium-notifications-panel fixed z-[70] flex flex-col overflow-hidden rounded-[1.75rem] border border-copper/35 bg-gradient-to-br from-card via-background to-secondary/60 text-card-foreground shadow-[0_34px_90px_-34px_rgba(0,0,0,0.95)] ring-1 ring-foreground/10 backdrop-blur-xl"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-1 bg-gradient-to-r from-copper via-amber-400 to-primary"
      />
      <div className="relative shrink-0 overflow-hidden border-b border-copper/25 bg-gradient-to-br from-copper/20 via-card to-secondary/70 p-4 pb-4">
        <div className="flex min-w-0 items-start gap-3">
          <span
            aria-hidden
            className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-[0_16px_34px_-18px_rgba(0,0,0,0.85)]"
          >
            <BellRing className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold leading-tight">{copy("title")}</h2>
              {unread > 0 && (
                <span className="rounded-full bg-gradient-to-br from-destructive to-amber-500 px-2.5 py-0.5 text-xs font-extrabold text-white shadow-md">
                  {unread > 99 ? "99+" : unread}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatNumber(lang, unread)} {copy("unread")}
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="size-11 shrink-0 rounded-full border border-copper/30 bg-card/80 shadow-sm transition hover:-translate-y-0.5 hover:border-copper/70 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/25"
            title={copy("close")}
            aria-label={copy("close")}
            onClick={() => setOpen(false)}
          >
            <X />
          </Button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-auto min-h-11 whitespace-normal rounded-full border-copper/30 bg-card/80 px-3 py-2 text-center font-extrabold leading-tight shadow-sm transition hover:-translate-y-0.5 hover:border-copper/70 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/25 disabled:translate-y-0"
            disabled={unread === 0}
            onClick={() => setItems((rows) => rows.map((row) => ({ ...row, read: true })))}
          >
            <CheckCheck className="shrink-0" /> {copy("markAllRead")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="h-auto min-h-11 whitespace-normal rounded-full border-copper/30 bg-card/80 px-3 py-2 text-center font-extrabold leading-tight shadow-sm transition hover:-translate-y-0.5 hover:border-copper/70 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/25 disabled:translate-y-0"
            disabled={items.length === 0}
            onClick={() => setItems([])}
          >
            <Trash2 className="shrink-0" /> {copy("clear")}
          </Button>
        </div>
      </div>

      <div className="admin-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain bg-gradient-to-b from-background/35 to-secondary/25 p-3">
        {groups.length ? (
          groups.map((group) => {
            const item = group.latest;
            const Icon = CATEGORY_ICONS[item.category];
            const groupIds = new Set(group.items.map((row) => row.id));
            return (
              <div
                key={group.key}
                className={`group/notification flex min-w-0 items-stretch gap-1 rounded-[1.25rem] border p-2 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-copper/60 hover:shadow-[0_18px_42px_-28px_rgba(0,0,0,0.85)] ${
                  group.unreadCount
                    ? "border-copper/45 bg-gradient-to-br from-copper/15 via-card to-secondary/60 ring-1 ring-copper/15"
                    : "border-border/80 bg-card/75"
                }`}
              >
                <Link
                  to={notificationRoute(item.resource)}
                  onClick={() => {
                    setItems((rows) =>
                      rows.map((row) => (groupIds.has(row.id) ? { ...row, read: true } : row)),
                    );
                    setOpen(false);
                  }}
                  className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-1.5 text-sm outline-none focus-visible:ring-4 focus-visible:ring-copper/25"
                >
                  <span
                    className={`grid size-11 shrink-0 place-items-center rounded-2xl border border-current/15 shadow-sm ${CATEGORY_STYLES[item.category]}`}
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="min-w-0 break-words font-extrabold leading-snug">
                        {titleFor(item)}
                      </span>
                      {group.count > 1 && (
                        <span
                          className="shrink-0 rounded-full border border-copper/25 bg-secondary px-2 py-0.5 text-[11px] font-extrabold text-secondary-foreground"
                          aria-label={`${group.count} ${copy("updates")}`}
                        >
                          ×{group.count}
                        </span>
                      )}
                      {group.unreadCount > 0 && (
                        <span className="size-2.5 shrink-0 rounded-full bg-gradient-to-br from-destructive to-amber-400 shadow-[0_0_0_4px_rgba(245,158,11,0.16)]" />
                      )}
                    </span>
                    <span className="mt-1 block break-words text-xs leading-relaxed text-muted-foreground">
                      {copy(item.category)} · {resourceLabel(item.resource)}
                    </span>
                    <time
                      dateTime={item.at}
                      title={formatDateTime(lang, item.at, {
                        dateStyle: "full",
                        timeStyle: "short",
                        timeZone: "Africa/Cairo",
                      })}
                      className="mt-0.5 block break-words text-xs font-medium text-foreground/75"
                    >
                      {notificationTime(item.at)}
                    </time>
                  </span>
                  <span
                    aria-hidden
                    className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border border-border bg-background/70 text-muted-foreground transition group-hover/notification:border-copper/60 group-hover/notification:text-copper"
                  >
                    <ArrowUpRight className="size-4 rtl:-scale-x-100" />
                  </span>
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-10 shrink-0 self-start rounded-full text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive focus-visible:ring-4 focus-visible:ring-destructive/20"
                  title={`${copy("dismiss")}: ${titleFor(item)}`}
                  aria-label={`${copy("dismiss")}: ${titleFor(item)}`}
                  onClick={() => setItems((rows) => rows.filter((row) => !groupIds.has(row.id)))}
                >
                  <X />
                </Button>
              </div>
            );
          })
        ) : (
          <div className="grid place-items-center rounded-[1.25rem] border border-dashed border-copper/35 bg-gradient-to-br from-copper/10 via-card to-secondary/50 px-4 py-10 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg">
              <Bell className="size-7" />
            </span>
            <p className="mt-3 text-sm font-bold text-muted-foreground">{copy("empty")}</p>
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-copper/25 bg-gradient-to-br from-card to-secondary/60 p-3">
        <Button
          variant="ghost"
          size="sm"
          className="h-auto min-h-11 w-full whitespace-normal rounded-full border border-copper/25 bg-card/75 px-3 py-2 font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:border-copper/60 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/25"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((value) => !value)}
        >
          <Settings2 className="shrink-0" /> {copy("settings")}
        </Button>
        {settingsOpen && (
          <fieldset className="admin-scroll mt-2 max-h-[42dvh] overflow-y-auto overscroll-contain rounded-[1.25rem] border border-border/80 bg-card/80 p-3 shadow-inner">
            <legend className="sr-only">{copy("settings")}</legend>
            <div className="grid grid-cols-1 gap-2 text-sm min-[420px]:grid-cols-2">
              {CATEGORIES.map((category) => (
                <label key={category} className="flex min-w-0 items-start gap-2 leading-snug">
                  <input
                    className="mt-0.5 shrink-0"
                    type="checkbox"
                    checked={preferences.categories[category]}
                    onChange={(event) =>
                      setPreferences((current) => ({
                        ...current,
                        categories: { ...current.categories, [category]: event.target.checked },
                      }))
                    }
                  />
                  <span className="min-w-0 break-words">{copy(category)}</span>
                </label>
              ))}
              <label className="flex min-w-0 items-start gap-2 leading-snug">
                <input
                  className="mt-0.5 shrink-0"
                  type="checkbox"
                  checked={preferences.sound}
                  onChange={(event) =>
                    setPreferences((current) => ({ ...current, sound: event.target.checked }))
                  }
                />
                <span className="min-w-0 break-words">
                  {preferences.sound ? copy("soundOn") : copy("soundOff")}
                </span>
              </label>
              <label className="flex min-w-0 items-start gap-2 leading-snug">
                <input
                  className="mt-0.5 shrink-0"
                  type="checkbox"
                  checked={preferences.browser}
                  onChange={(event) => void toggleBrowser(event.target.checked)}
                />
                <span className="min-w-0 break-words">{copy("browser")}</span>
              </label>
            </div>
            <Button
              className="mt-3 h-auto min-h-10 w-full whitespace-normal px-3 py-2 text-center leading-tight"
              variant="outline"
              onClick={async () => {
                setPreferences((current) => ({ ...current, enabled: true, sound: true }));
                await playSound("money", true);
              }}
            >
              {soundReady ? <Volume2 className="shrink-0" /> : <VolumeX className="shrink-0" />}
              {soundReady ? copy("testSound") : copy("enableSound")}
            </Button>
          </fieldset>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative" ref={rootRef}>
      <span className="sr-only" role="status" aria-live="polite">
        {`${copy("title")}: ${formatNumber(lang, unread)} ${copy("unread")}`}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="relative size-11 rounded-full border border-copper/30 bg-gradient-to-br from-card to-secondary shadow-[0_14px_32px_-20px_rgba(0,0,0,0.85)] transition hover:-translate-y-0.5 hover:border-copper/70 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/25"
        title={`${copy("title")}: ${formatNumber(lang, unread)} ${copy("unread")}`}
        aria-label={`${copy("title")}: ${formatNumber(lang, unread)} ${copy("unread")}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          setOpen((value) => !value);
          void unlockSound();
        }}
      >
        {unread ? <BellRing aria-hidden="true" /> : <Bell aria-hidden="true" />}
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -end-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full border-2 border-background bg-gradient-to-br from-destructive to-amber-500 px-1 text-[10px] font-extrabold text-white shadow-md"
          >
            {unread > 99 ? "99+" : formatNumber(lang, unread)}
          </span>
        )}
      </Button>
      {open && createPortal(panel, document.body)}
    </div>
  );
}
