import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminNotifications } from "@/components/admin/AdminNotifications";
import { notificationCopy } from "@/lib/admin-notification-copy";
import { ADMIN_NOTIFICATION_ITEMS_KEY } from "@/lib/admin-notifications";

const mockLang = vi.hoisted(() => ({ current: "en" }));

vi.mock("@/lib/i18n", () => ({
  useI18n: () => ({ lang: mockLang.current, dir: mockLang.current === "ar" ? "rtl" : "ltr" }),
}));
vi.mock("@/lib/api/config", () => ({ independentApiEnabled: () => false }));
// The bell filters stored notifications by dashboard role (#56), so it
// reads the staff role; render it as an admin here.
vi.mock("@/lib/backend/roles", () => ({
  useStaffRole: () => ({
    loading: false,
    roles: ["admin"],
    isAdmin: true,
    isStaff: true,
    isViewer: false,
    isDashboardUser: true,
    canWrite: true,
    userId: "admin-1",
  }),
}));
vi.mock("sonner", () => ({ toast: vi.fn() }));
vi.mock("@/lib/tab-badge", () => ({
  createTabBadge: () => ({ update: vi.fn(), dispose: vi.fn() }),
}));
vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => "/admin",
  Link: ({
    children,
    to,
    ...props
  }: {
    children: React.ReactNode;
    to: string;
    [key: string]: unknown;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

function seedUnread(count: number) {
  localStorage.setItem(
    ADMIN_NOTIFICATION_ITEMS_KEY,
    JSON.stringify([
      {
        id: "instinct-52",
        resource: "reservations",
        action: "created",
        subjectId: null,
        at: new Date().toISOString(),
        category: "bookings",
        read: false,
        count,
      },
    ]),
  );
}

beforeEach(() => {
  localStorage.clear();
  mockLang.current = "en";
});
afterEach(cleanup);

describe("instinct #52 dashboard notifications bell name", () => {
  it("names the bell in Arabic with the unread count, badge and tooltip", () => {
    mockLang.current = "ar";
    seedUnread(13);
    render(<AdminNotifications />);
    const bell = screen.getByRole("button", { name: "الإشعارات: 13 إشعارات غير مقروءة" });
    expect(bell.getAttribute("title")).toBe("الإشعارات: 13 إشعارات غير مقروءة");
    expect(bell.className).toContain("focus-visible:ring-4");
    const badge = bell.querySelector("span[aria-hidden='true']");
    expect(badge?.textContent).toBe("13");
    expect(badge?.className).toContain("from-destructive");
  });

  it("names the bell in English with the unread count", () => {
    seedUnread(13);
    render(<AdminNotifications />);
    const bell = screen.getByRole("button", { name: "Notifications: 13 unread notifications" });
    expect(bell.getAttribute("title")).toBe("Notifications: 13 unread notifications");
    expect(bell.querySelector("span[aria-hidden='true']")?.textContent).toBe("13");
  });

  it("keeps a sensible name and no badge when nothing is unread", () => {
    render(<AdminNotifications />);
    const bell = screen.getByRole("button", { name: "Notifications: 0 unread notifications" });
    expect(bell.getAttribute("title")).toBe("Notifications: 0 unread notifications");
    expect(bell.querySelector("span[aria-hidden='true']")).toBeNull();
  });

  it("falls back to a non-blank English name for extra dashboard locales", () => {
    mockLang.current = "ja";
    seedUnread(2);
    render(<AdminNotifications />);
    expect(
      screen.getByRole("button", { name: "Notifications: 2 unread notifications" }),
    ).toBeTruthy();
  });

  it("has non-blank title and unread copy in every dashboard locale", () => {
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"]) {
      expect(notificationCopy(lang, "title").trim()).not.toBe("");
      expect(notificationCopy(lang, "unread").trim()).not.toBe("");
      expect(notificationCopy(lang, "close").trim()).not.toBe("");
      expect(notificationCopy(lang, "dismiss").trim()).not.toBe("");
    }
  });
});
