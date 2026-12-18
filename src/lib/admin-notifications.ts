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
  email_outbox: "/admin/emails",
  room_categories: "/admin/rooms",
  physical_rooms: "/admin/rooms",
  rate_plans: "/admin/rates",
  inventory_blocks: "/admin/inventory",
  gallery_items: "/admin/gallery",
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
  if (resource === "payments" || resource === "tab_receipts") return "money";
  if (resource === "contact_messages" || resource === "email_outbox") return "messages";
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
): AdminNotification | null {
  if (!preferences.enabled || seenIds.has(event.id)) return null;
  const category = notificationCategory(event.resource);
  if (!category || !preferences.categories[category]) return null;
  const at = Date.parse(event.at);
  if (!Number.isFinite(at) || at < now - 5 * 60_000 || at > now + 60_000) return null;
  return { ...event, category, read: false };
}

export function mergeNotifications(
  current: AdminNotification[],
  incoming: AdminNotification[],
  limit = 50,
): AdminNotification[] {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) if (!byId.has(item.id)) byId.set(item.id, item);
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || Number(b.id) - Number(a.id))
    .slice(0, limit);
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
