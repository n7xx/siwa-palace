import { adminPageAccess } from "@/lib/admin-access";
import type { ApiRole } from "@/lib/api/contracts-core";

export type NotificationCategory = "bookings" | "money" | "messages" | "website";

export interface AdminNotificationEvent {
  id: string;
  resource: string;
  action: string;
  subjectId: string | null;
  at: string;
}

export interface AdminNotification extends AdminNotificationEvent {
  category: NotificationCategory;
  read: boolean;
  /** Near-identical burst events collapsed into this entry. */
  count?: number;
}

export interface AdminNotificationGroup {
  key: string;
  latest: AdminNotification;
  items: AdminNotification[];
  count: number;
  unreadCount: number;
}

export interface NotificationPreferences {
  enabled: boolean;
  sound: boolean;
  browser: boolean;
  categories: Record<NotificationCategory, boolean>;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  enabled: true,
  sound: true,
  browser: false,
  categories: { bookings: true, money: true, messages: true, website: true },
};

const ROUTES: Record<string, string> = {
  reservations: "/admin/reservations",
  payments: "/admin/payments",
  tab_receipts: "/admin/payments",
  contact_messages: "/admin/messages",
  support_inbox: "/admin/support",
  email_outbox: "/admin/emails",
  tab_payment_link_delivery: "/admin/reservations",
  room_categories: "/admin/inventory",
  physical_rooms: "/admin/inventory",
  rate_plans: "/admin/rates",
  inventory_blocks: "/admin/closures",
  gallery_items: "/admin/gallery",
  gallery_categories: "/admin/gallery",
  site_content: "/admin/settings",
  faqs: "/admin/settings",
  site_settings: "/admin/settings",
  booking_settings: "/admin/settings",
  notification_settings: "/admin/settings",
  user_roles: "/admin/users",
  invitations: "/admin/users",
  storage_objects: "/admin/gallery",
  audit_events: "/admin",
};

export function notificationCategory(resource: string): NotificationCategory | null {
  if (resource === "reservations" || resource === "inventory_holds") return "bookings";
  if (
    resource === "payments" ||
    resource === "tab_receipts" ||
    resource === "tab_payment_link_delivery"
  )
    return "money";
  if (
    resource === "contact_messages" ||
    resource === "email_outbox" ||
    resource === "support_inbox"
  )
    return "messages";
  // Occupancy and audit rows are derived duplicates of an underlying change;
  // every other current or future dashboard resource must surface, so a new
  // table cannot silently bypass staff/admin notifications and the tab badge.
  if (resource === "occupancy" || resource === "audit_events") return null;
  return "website";
}

export function notificationRoute(resource: string): string {
  return ROUTES[resource] ?? "/admin";
}

export const ADMIN_NOTIFICATION_ITEMS_KEY = "siwa-admin-notifications";
export const ADMIN_NOTIFICATION_COUNTS_EVENT = "siwa-admin-notification-counts";

/** Stored notifications the current role may still open (#56). */
export function visibleNotifications(
  items: readonly AdminNotification[],
  roles: readonly ApiRole[],
): AdminNotification[] {
  return items.filter(
    (item) => adminPageAccess(notificationRoute(item.resource), roles) === "allowed",
  );
}

/** Unread counts keyed by the dashboard sidebar route each event came from. */
export function unreadNotificationCountsByRoute(
  items: readonly AdminNotification[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    if (item.read) continue;
    const route = notificationRoute(item.resource);
    counts[route] = (counts[route] ?? 0) + 1;
  }
  return counts;
}

/** Visiting a sidebar tab clears only that tab's unread notifications. */
export function markNotificationsReadForRoute(
  items: AdminNotification[],
  route: string,
): AdminNotification[] {
  if (!items.some((item) => !item.read && notificationRoute(item.resource) === route)) return items;
  return items.map((item) =>
    !item.read && notificationRoute(item.resource) === route ? { ...item, read: true } : item,
  );
}

export function shouldNotify(
  event: AdminNotificationEvent,
  preferences: NotificationPreferences,
  seenIds: ReadonlySet<string>,
  now = Date.now(),
  roles?: readonly ApiRole[],
): AdminNotification | null {
  if (!preferences.enabled || seenIds.has(event.id)) return null;
  // #56: never notify staff/viewer about a page they cannot open; the
  // click would land on the forbidden page. Data invalidation is separate.
  if (roles && adminPageAccess(notificationRoute(event.resource), roles) !== "allowed") return null;
  if (event.resource === "support_inbox" && event.action !== "created") return null;
  const category = notificationCategory(event.resource);
  if (!category || !preferences.categories[category]) return null;
  const at = Date.parse(event.at);
  if (!Number.isFinite(at) || at < now - 5 * 60_000 || at > now + 60_000) return null;
  return { ...event, category, read: false };
}

export function notificationCount(item: AdminNotification): number {
  return Math.max(1, Math.floor(item.count ?? 1));
}

export function unreadNotificationCount(items: AdminNotification[]): number {
  return items.reduce((total, item) => total + (item.read ? 0 : notificationCount(item)), 0);
}

function notificationGroupKey(item: Pick<AdminNotification, "resource" | "action" | "subjectId">) {
  return `${item.resource}|${item.action}|${item.subjectId ?? ""}`;
}

/** True when this is another copy of a burst already shown to staff. */
export function isDuplicateNotification(
  current: AdminNotification[],
  incoming: AdminNotification,
  windowMs = 2 * 60_000,
): boolean {
  const key = notificationGroupKey(incoming);
  const at = Date.parse(incoming.at);
  return current.some(
    (item) =>
      item.id !== incoming.id &&
      notificationGroupKey(item) === key &&
      Math.abs(Date.parse(item.at) - at) <= windowMs,
  );
}

/**
 * Synchronous toast gate: exactly one toast per user action.
 *
 * One dashboard action writes several tables (reservation + payment +
 * email outbox + audit ...), and every table trigger appends its own
 * domain event, so a single action arrives as a burst of SSE frames with
 * different resources/subjects. Checking duplicates against React state
 * cannot collapse that burst: the whole chunk is processed before any
 * re-render, so every frame still sees the pre-burst items. This gate
 * records synchronously instead:
 * - frames landing within `burstMs` of the last shown toast are the same
 *   action fanning out, whatever their resource;
 * - the same subject re-notified within `subjectMs` (e.g. a payment row
 *   and its reservation row arriving seconds apart) stays one toast;
 * - the same resource/action/subject within `duplicateMs` is a repeat.
 * Suppressed events are still stored in the bell list by the caller;
 * only the toast (and its sound/browser popup) is collapsed to one.
 */
export interface NotificationToastGate {
  /** True exactly once per action burst; records the toast when true. */
  tryAcquire(notification: AdminNotification, now?: number): boolean;
}

export function createNotificationToastGate(
  options: { burstMs?: number; subjectMs?: number; duplicateMs?: number } = {},
): NotificationToastGate {
  const burstMs = options.burstMs ?? 1_500;
  const subjectMs = options.subjectMs ?? 10_000;
  const duplicateMs = options.duplicateMs ?? 2 * 60_000;
  let lastToastAt = Number.NEGATIVE_INFINITY;
  const subjectToastAt = new Map<string, number>();
  const keyToastAt = new Map<string, number>();
  return {
    tryAcquire(notification, now = Date.now()) {
      if (now - lastToastAt < burstMs) return false;
      const key = notificationGroupKey(notification);
      const keyAt = keyToastAt.get(key);
      if (keyAt !== undefined && now - keyAt < duplicateMs) return false;
      if (notification.subjectId) {
        const subjectAt = subjectToastAt.get(notification.subjectId);
        if (subjectAt !== undefined && now - subjectAt < subjectMs) return false;
      }
      lastToastAt = now;
      keyToastAt.set(key, now);
      if (notification.subjectId) subjectToastAt.set(notification.subjectId, now);
      // Bound the maps: entries older than the longest window are dead.
      for (const [entry, at] of keyToastAt) if (now - at >= duplicateMs) keyToastAt.delete(entry);
      for (const [entry, at] of subjectToastAt)
        if (now - at >= subjectMs) subjectToastAt.delete(entry);
      return true;
    },
  };
}

/**
 * True while the action's own feedback toast is on screen (Sonner toast
 * or the dashboard's premium admin toast). The SSE toast waits a beat
 * and stands down when this is true, so the user sees exactly one
 * notification per action instead of the local toast plus the SSE one.
 */
export function hasVisibleActionToast(root: Pick<Document, "querySelector"> = document): boolean {
  return root.querySelector("[data-sonner-toast], .premium-admin-toast") !== null;
}

/** Stable Sonner id so any residual repeat replaces instead of stacking. */
export function notificationToastId(
  notification: Pick<AdminNotification, "resource" | "action" | "subjectId">,
): string {
  return `siwa-notification-${notification.subjectId ?? notificationGroupKey(notification)}`;
}

export function mergeNotifications(
  current: AdminNotification[],
  incoming: AdminNotification[],
  limit = 50,
): AdminNotification[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) if (!byId.has(item.id)) byId.set(item.id, item);
  const sorted = [...byId.values()].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at) || Number(b.id) - Number(a.id),
  );
  const collapsed: AdminNotification[] = [];
  for (const item of sorted) {
    const match = collapsed.find(
      (candidate) =>
        notificationGroupKey(candidate) === notificationGroupKey(item) &&
        Math.abs(Date.parse(candidate.at) - Date.parse(item.at)) <= 2 * 60_000,
    );
    if (!match) {
      collapsed.push({ ...item, count: notificationCount(item) });
      continue;
    }
    match.count = notificationCount(match) + notificationCount(item);
    match.read = match.read && item.read;
  }
  return collapsed.slice(0, limit);
}

/**
 * Collapse the stored history for display. Older duplicates already in
 * localStorage become one clear row with a count instead of a wall of
 * identical generic entries.
 */
export function groupNotifications(items: AdminNotification[]): AdminNotificationGroup[] {
  const groups = new Map<string, AdminNotificationGroup>();
  const sorted = [...items].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at) || Number(b.id) - Number(a.id),
  );
  for (const item of sorted) {
    const key = notificationGroupKey(item);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, {
        key,
        latest: item,
        items: [item],
        count: notificationCount(item),
        unreadCount: item.read ? 0 : notificationCount(item),
      });
      continue;
    }
    group.items.push(item);
    group.count += notificationCount(item);
    if (!item.read) group.unreadCount += notificationCount(item);
  }
  return [...groups.values()];
}

export function notificationTone(category: NotificationCategory): number[] {
  if (category === "bookings") return [880, 1174.66];
  if (category === "money") return [987.77, 1318.51, 1567.98];
  if (category === "messages") return [739.99, 987.77];
  return [659.25];
}

export function parseNotificationPreferences(value: unknown): NotificationPreferences {
  if (!value || typeof value !== "object") return DEFAULT_NOTIFICATION_PREFERENCES;
  const row = value as Partial<NotificationPreferences>;
  return {
    enabled: row.enabled !== false,
    sound: row.sound !== false,
    browser: row.browser === true,
    categories: {
      bookings: row.categories?.bookings !== false,
      money: row.categories?.money !== false,
      messages: row.categories?.messages !== false,
      website: row.categories?.website !== false,
    },
  };
}
