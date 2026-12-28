import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  CalendarCheck,
  BedDouble,
  Banknote,
  CreditCard,
  Images,
  Settings,
  Plug,
  PanelLeftClose,
  PanelLeftOpen,
  ExternalLink,
  Moon,
  Sun,
  Users,
  LogOut,
  ShieldAlert,
  Inbox,
  Mail,
  ScrollText,
  PiggyBank,
  Landmark,
  MessageCircle,
  CalendarOff,
  Eye,
  Search,
} from "lucide-react";
import { useOpsCopy } from "@/lib/ops-copy";
import { useStaffRole } from "@/lib/backend/roles";
import { adminPageAccess, canSeeAdminNavItem } from "@/lib/admin-access";
import { loadErrorMessage } from "@/lib/load-errors";
import type { ApiRole } from "@/lib/api/contracts-core";
import { useGuestAuth } from "@/lib/auth-context";
import { useBooking } from "@/lib/booking/db";
import { useStore } from "@/lib/store-context";
import { AdminDataGate, btnOutline } from "@/components/admin/AdminUI";
import { useI18n } from "@/lib/i18n";
import { bookingCopy } from "@/lib/booking/copy";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useTheme } from "@/lib/theme";
import { LanguageSwitcher } from "@/components/SiteChrome";
import { skipToMainLabel } from "@/lib/skip-label";
import { Button } from "@/components/ui/button";
import { SignOutConfirmDialog } from "@/components/SignOutConfirmDialog";
import { useCopy } from "@/lib/site-copy";
import { Initials, LiveIndicator } from "@/components/admin/DashboardUI";
import { useTableChanges } from "@/lib/backend/realtime";
import { AdminNotifications } from "@/components/admin/AdminNotifications";
import {
  ADMIN_NOTIFICATION_COUNTS_EVENT,
  ADMIN_NOTIFICATION_ITEMS_KEY,
  unreadNotificationCountsByRoute,
  type AdminNotification,
} from "@/lib/admin-notifications";
import { notificationCopy } from "@/lib/admin-notification-copy";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiStaffSupportUnreadCount } from "@/lib/api/support-chat";
import { supportChatCopy } from "@/lib/support-chat-copy";
import brandLogo from "@/assets/siwa-logo-128.webp";
import adminCss from "@/admin.css?url";

export const Route = createFileRoute("/_authenticated/admin")({
  // Dashboard utilities and owner-workspace rules live in their own
  // sheet so public pages never download them.
  head: () => ({ links: [{ rel: "stylesheet", href: adminCss }] }),
  component: AdminLayout,
});
const NAV = [
  { to: "/admin", key: "admin.overview", icon: LayoutDashboard, group: "operations", staff: true },
  {
    to: "/admin/reservations",
    key: "adm.res.title",
    icon: CalendarCheck,
    group: "operations",
    staff: true,
  },
  {
    to: "/admin/deposits",
    key: "adm.dep.title",
    icon: PiggyBank,
    group: "operations",
    staff: true,
  },
  {
    to: "/admin/inventory",
    key: "adm.inv.title",
    icon: BedDouble,
    group: "operations",
    staff: true,
  },
  {
    to: "/admin/closures",
    key: "dash.roomClosures",
    icon: CalendarOff,
    group: "operations",
    staff: true,
  },
  {
    to: "/admin/accounts",
    key: "adm.accounts.title",
    icon: Landmark,
    group: "operations",
    staff: true,
  },
  { to: "/admin/rates", key: "adm.rates.title", icon: Banknote, group: "operations" },
  {
    to: "/admin/payments",
    key: "adm.pay.title",
    icon: CreditCard,
    group: "operations",
    staff: true,
  },
  { to: "/admin/messages", key: "ops.messages", icon: Inbox, group: "operations", staff: true },
  {
    to: "/admin/support",
    key: "support.inbox",
    icon: MessageCircle,
    group: "operations",
    staff: true,
  },
  { to: "/admin/gallery", key: "admin.gallery", icon: Images, group: "website" },
  { to: "/admin/settings", key: "admin.settings", icon: Settings, group: "tools" },
  { to: "/admin/users", key: "dash.users", icon: Users, group: "tools" },
  { to: "/admin/emails", key: "ops.emails", icon: Mail, group: "tools" },
  { to: "/admin/integrations", key: "admin.integrations", icon: Plug, group: "tools" },
  { to: "/admin/audit", key: "dash.auditLogs", icon: ScrollText, group: "tools" },
] as const;
/**
 * Staff and viewer only see operations pages in nav. Admin-only pages
 * (Users included) are hidden there and answered with a specific
 * forbidden page on a direct link. See src/lib/admin-access.ts.
 */
function useSidebarNotificationCounts(): Record<string, number> {
  const [counts, setCounts] = useState<Record<string, number>>(() => {
    try {
      if (typeof window === "undefined") return {};
      const value = JSON.parse(
        localStorage.getItem(ADMIN_NOTIFICATION_ITEMS_KEY) ?? "[]",
      ) as unknown;
      return Array.isArray(value)
        ? unreadNotificationCountsByRoute(value as AdminNotification[])
        : {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    const onCounts = (event: Event) => {
      const detail = (event as CustomEvent<Record<string, number>>).detail;
      if (detail && typeof detail === "object") setCounts(detail);
    };
    window.addEventListener(ADMIN_NOTIFICATION_COUNTS_EVENT, onCounts);
    return () => window.removeEventListener(ADMIN_NOTIFICATION_COUNTS_EVENT, onCounts);
  }, []);
  return counts;
}

function NavBadge({ count, collapsed = false }: { count: number; collapsed?: boolean }) {
  if (!count) return null;
  return (
    <span
      aria-hidden
      className={`admin-nav-badge grid min-h-[1.375rem] min-w-[1.375rem] shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-extrabold leading-none ${
        collapsed ? "absolute -end-1.5 -top-1.5 z-10" : "ms-auto"
      }`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

function AdminLayout() {
  const role = useStaffRole();
  const dc = useDashboardCopy();
  const c = useCopy();
  const { signOut, user } = useGuestAuth();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const doSignOut = async () => {
    setSigningOut(true);
    setSignOutError("");
    try {
      await signOut();
    } catch {
      setSignOutError(c("auth.signOutError"));
      setSigningOut(false);
    }
  };
  if (user?.mustChangePassword)
    return (
      <div className="grid min-h-screen place-items-center bg-background px-5">
        <div className="max-w-md text-center">
          <ShieldAlert className="mx-auto text-copper" size={32} aria-hidden />
          <h1 className="mt-4 font-display text-3xl">{dc("mustChangePasswordPending")}</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {dc("mustChangePasswordExplain")}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button asChild>
              <Link to="/auth" search={{ next: "/admin" }}>
                {dc("mustChangePasswordAction")}
              </Link>
            </Button>
            <Button variant="ghost" onClick={() => setConfirmSignOut(true)}>
              <LogOut />
              {dc("signOut")}
            </Button>
          </div>
        </div>
        <SignOutConfirmDialog
          open={confirmSignOut}
          busy={signingOut}
          error={signOutError}
          onCancel={() => setConfirmSignOut(false)}
          onConfirm={() => void doSignOut()}
        />
      </div>
    );
  if (role.loading)
    return (
      <div
        className="grid min-h-screen place-items-center bg-background text-sm text-muted-foreground"
        role="status"
      >
        …
      </div>
    );
  if (!role.isDashboardUser)
    return (
      <div className="grid min-h-screen place-items-center bg-background px-5">
        <div className="max-w-md text-center">
          <ShieldAlert className="mx-auto text-copper" size={32} aria-hidden />
          <h1 className="mt-4 font-display text-3xl">{dc("accessDenied")}</h1>
          <p className="mt-3 text-sm text-muted-foreground">{dc("accessHint")}</p>
          <div className="mt-6 flex justify-center gap-3">
            <Button asChild variant="outline">
              <Link to="/">{dc("workspace")}</Link>
            </Button>
            <Button variant="ghost" onClick={() => setConfirmSignOut(true)}>
              <LogOut />
              {dc("signOut")}
            </Button>
          </div>
        </div>
        <SignOutConfirmDialog
          open={confirmSignOut}
          busy={signingOut}
          error={signOutError}
          onCancel={() => setConfirmSignOut(false)}
          onConfirm={() => void doSignOut()}
        />
      </div>
    );
  return <AdminShell isAdmin={role.isAdmin} isViewer={role.isViewer} roles={role.roles} />;
}
function AdminShell({
  isAdmin,
  isViewer,
  roles,
}: {
  isAdmin: boolean;
  isViewer: boolean;
  roles: ApiRole[];
}) {
  const { signOut, user } = useGuestAuth();
  useDashboardLive();
  const booking = useBooking();
  const store = useStore();
  const [retrying, setRetrying] = useState(false);
  const ui = useInterfaceCopy();
  const { t, lang } = useI18n();
  const dc = useDashboardCopy();
  const o = useOpsCopy();
  const { dark, toggle } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [navSearch, setNavSearch] = useState("");
  const c = useCopy();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const doSignOut = async () => {
    setSigningOut(true);
    setSignOutError("");
    try {
      await signOut();
    } catch {
      setSignOutError(c("auth.signOutError"));
      setSigningOut(false);
    }
  };
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const rawNotificationCounts = useSidebarNotificationCounts();
  // Support-chat unread is server state per staff member, not just bell
  // events: seed the sidebar badge from the API so it is right on load.
  const supportUnreadQuery = useQuery({
    queryKey: ["support-chat", "admin", "unread"],
    queryFn: apiStaffSupportUnreadCount,
    refetchInterval: 60_000,
  });
  // The tab being viewed is already clear, even before the bell state syncs.
  const notificationCounts = {
    ...rawNotificationCounts,
    "/admin/support": Math.max(
      rawNotificationCounts["/admin/support"] ?? 0,
      supportUnreadQuery.data ?? 0,
    ),
    [pathname]: 0,
  };
  const label = (key: string) =>
    key === "support.inbox"
      ? supportChatCopy(lang, "inbox")
      : key.startsWith("ops.")
        ? o(key.slice(4) as "messages")
        : key.startsWith("adm.")
          ? bookingCopy(lang, key)
          : key.startsWith("dash.")
            ? dc(key.slice(5) as "users")
            : t(key);
  // #58 split: non-admins get team profiles, not user administration.
  const navLabel = (n: (typeof NAV)[number]) =>
    n.to === "/admin/users" && !isAdmin ? dc("teamProfiles") : label(n.key);
  const nav = NAV.filter((n) => canSeeAdminNavItem(n.to, roles));
  const visibleNav = nav.filter((n) =>
    navLabel(n).toLocaleLowerCase(lang).includes(navSearch.trim().toLocaleLowerCase(lang)),
  );
  const active = NAV.find((n) => n.to === pathname || n.to + "/" === pathname);
  // Sections backed by the booking/site stores must not paint zeroed
  // stats or empty lists before their first read lands, nor a silently
  // empty page when it fails. Query-backed sections (messages, users,
  // emails, integrations) carry their own loading/error states.
  const needsBooking = ![
    "/admin/messages",
    "/admin/support",
    "/admin/users",
    "/admin/emails",
    "/admin/integrations",
    "/admin/audit",
  ].includes(pathname);
  const needsStore = ["/admin", "/admin/gallery", "/admin/settings"].includes(pathname);
  const gateLoading = (needsBooking && !booking.ready) || (needsStore && !store.ready);
  const gateError = Boolean(
    (needsBooking && booking.error && !booking.loaded) ||
    (needsStore && store.error && !store.loaded),
  );
  const staleError = Boolean(
    (needsBooking && booking.error && booking.loaded) ||
    (needsStore && store.error && store.loaded),
  );
  // The exact failure behind the gate/banner, so its message names the
  // cause (permission, conflict, connection) instead of one generic line.
  const loadFailure = (needsBooking && booking.error) || (needsStore && store.error) || null;
  const retryLoad = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await Promise.all([booking.refresh(), store.refresh()]);
    } finally {
      setRetrying(false);
    }
  };
  const email = user?.email || user?.username || "";
  return (
    <div className="admin-shell flex min-h-screen bg-background">
      <a href="#admin-main-content" className="skip-link">
        {skipToMainLabel(lang)}
      </a>
      <aside
        className={`admin-sidebar sticky top-0 hidden h-dvh max-h-dvh min-h-0 shrink-0 flex-col overflow-hidden md:flex ${collapsed ? "w-[5.5rem]" : "w-72"}`}
      >
        <Link
          to="/admin"
          className={`admin-sidebar-brand group m-3 mb-1 flex shrink-0 min-h-[5.25rem] items-center gap-3 rounded-[1.5rem] px-3.5 py-3 ${collapsed ? "justify-center px-1" : ""}`}
        >
          <img
            src={brandLogo}
            alt={ui("Siwa Palace")}
            className={`admin-sidebar-logo shrink-0 rounded-[1.1rem] object-contain p-1 ${collapsed ? "h-11 w-11" : "h-14 w-14"}`}
          />
          {!collapsed && (
            <span className="min-w-0">
              <span className="block truncate text-base font-extrabold tracking-tight text-foreground">
                {ui("Siwa Palace")}
              </span>
              <span className="admin-sidebar-workspace mt-1 inline-flex max-w-full items-center gap-1.5 truncate rounded-full px-2 py-0.5 text-[11px] font-bold">
                <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                <span className="truncate">{dc("workspace")}</span>
              </span>
            </span>
          )}
        </Link>
        {!collapsed && (
          <label className="mx-3 mt-3 flex min-h-12 items-center gap-2 rounded-2xl border border-border bg-card/80 px-3 shadow-inner focus-within:border-copper/70 focus-within:ring-4 focus-within:ring-copper/15">
            <Search size={17} className="shrink-0 text-copper" aria-hidden />
            <span className="sr-only">{dc("navSearch")}</span>
            <input
              type="search"
              value={navSearch}
              onChange={(event) => setNavSearch(event.target.value)}
              placeholder={dc("navSearchPlaceholder")}
              aria-label={dc("navSearch")}
              className="min-w-0 flex-1 bg-transparent text-sm font-bold outline-none placeholder:text-muted-foreground"
            />
          </label>
        )}
        <nav
          className="admin-sidebar-nav admin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3"
          aria-label={dc("workspace")}
        >
          {(["operations", "website", "tools"] as const)
            .filter((g) => visibleNav.some((n) => n.group === g))
            .map((group) => (
              <div key={group} className="mb-6 last:mb-2">
                {!collapsed ? (
                  <p className="admin-sidebar-group-label mb-2.5 flex items-center gap-2 px-2 text-[11px] font-extrabold uppercase tracking-[0.14em]">
                    <span className="shrink-0">{dc(group)}</span>
                    <span className="h-px flex-1" aria-hidden />
                  </p>
                ) : (
                  <div className="admin-sidebar-group-divider mx-3 mb-3" aria-hidden />
                )}
                {visibleNav
                  .filter((n) => n.group === group)
                  .map((n) => (
                    <Link
                      key={n.to}
                      to={n.to}
                      activeOptions={{ exact: true, includeHash: true }}
                      title={navLabel(n)}
                      aria-label={
                        notificationCounts[n.to]
                          ? `${navLabel(n)}: ${notificationCounts[n.to]} ${notificationCopy(lang, "unread")}`
                          : navLabel(n)
                      }
                      className={`admin-nav-link group relative mb-1.5 flex min-h-12 items-center gap-3 rounded-2xl px-2.5 py-1.5 text-sm ${collapsed ? "justify-center px-1.5" : ""}`}
                    >
                      <span
                        className="admin-nav-icon grid size-9 shrink-0 place-items-center rounded-xl"
                        aria-hidden
                      >
                        <n.icon size={18} strokeWidth={2.2} />
                      </span>
                      {!collapsed && (
                        <span className="min-w-0 flex-1 truncate font-bold">{navLabel(n)}</span>
                      )}
                      <NavBadge count={notificationCounts[n.to] ?? 0} collapsed={collapsed} />
                    </Link>
                  ))}
              </div>
            ))}
          {!collapsed && visibleNav.length === 0 && (
            <p className="rounded-2xl border border-dashed border-border p-4 text-center text-sm font-bold text-muted-foreground">
              {dc("navSearchNoResults")}
            </p>
          )}
        </nav>
        <div className="admin-sidebar-footer relative z-10 m-3 mt-1 shrink-0 rounded-[1.5rem] p-2.5">
          {email && (
            <div
              className={`admin-sidebar-user mb-2 flex items-center gap-3 rounded-2xl px-3 py-3 ${collapsed ? "justify-center px-0" : ""}`}
              title={collapsed ? email : undefined}
            >
              <span className="admin-sidebar-avatar grid shrink-0 place-items-center rounded-2xl">
                <Initials name={email} />
              </span>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-extrabold text-foreground">{email}</p>
                  <p className="admin-sidebar-role mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-extrabold">
                    {dc(isAdmin ? "admin" : isViewer ? "viewer" : "staff")}
                  </p>
                </div>
              )}
            </div>
          )}
          <Link
            to="/"
            title={t("admin.backToSite")}
            aria-label={t("admin.backToSite")}
            className={`admin-sidebar-action group mb-1.5 flex min-h-11 w-full items-center gap-3 rounded-2xl px-2.5 py-1.5 text-sm font-bold ${collapsed ? "justify-center px-1.5" : ""}`}
          >
            <span
              className="admin-sidebar-action-icon grid size-8 shrink-0 place-items-center rounded-xl"
              aria-hidden
            >
              <ExternalLink size={16} strokeWidth={2.2} />
            </span>
            {!collapsed && <span className="truncate">{t("admin.backToSite")}</span>}
          </Link>
          <button
            type="button"
            title={dc("signOut")}
            aria-label={dc("signOut")}
            className={`admin-sidebar-action admin-sidebar-signout group flex min-h-11 w-full items-center gap-3 rounded-2xl px-2.5 py-1.5 text-sm font-bold ${collapsed ? "justify-center px-1.5" : ""}`}
            onClick={() => setConfirmSignOut(true)}
          >
            <span
              className="admin-sidebar-action-icon grid size-8 shrink-0 place-items-center rounded-xl"
              aria-hidden
            >
              <LogOut size={16} strokeWidth={2.2} />
            </span>
            {!collapsed && <span className="truncate">{dc("signOut")}</span>}
          </button>
          <SignOutConfirmDialog
            open={confirmSignOut}
            busy={signingOut}
            error={signOutError}
            onCancel={() => setConfirmSignOut(false)}
            onConfirm={() => void doSignOut()}
          />
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="admin-topbar sticky top-0 z-30 grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border bg-card/90 px-3 py-2.5 sm:gap-3 sm:px-4 backdrop-blur lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <Button
              variant="ghost"
              size="icon"
              title={dc(collapsed ? "expand" : "collapse")}
              aria-label={dc(collapsed ? "expand" : "collapse")}
              onClick={() => setCollapsed(!collapsed)}
              className="admin-sidebar-collapse hidden shrink-0 md:inline-flex"
            >
              {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            </Button>
            <div className="min-w-0">
              <p className="hidden truncate text-xs text-muted-foreground sm:block">
                {ui("Siwa Palace")} / {dc("workspace")}
              </p>
              <p className="truncate text-[15px] font-bold sm:text-sm">
                {active ? navLabel(active) : t("admin.title")}
              </p>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <span className="hidden sm:inline-flex">
              <LiveIndicator />
            </span>
            <Button
              variant="ghost"
              size="icon"
              onClick={toggle}
              title={dc("theme")}
              aria-label={dc("theme")}
            >
              {dark ? <Sun /> : <Moon />}
            </Button>
            <AdminNotifications />
            <Button
              asChild
              variant="outline"
              size="sm"
              className="min-h-11 shrink-0 px-2.5 md:hidden"
            >
              <Link to="/" title={t("admin.backToSite")} aria-label={t("admin.backToSite")}>
                <ExternalLink aria-hidden />
                <span className="hidden min-[640px]:inline">{t("admin.backToSite")}</span>
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              title={dc("signOut")}
              aria-label={dc("signOut")}
              onClick={() => setConfirmSignOut(true)}
              className="min-h-11 shrink-0 px-2.5 text-muted-foreground md:hidden"
            >
              <LogOut aria-hidden />
              <span className="hidden min-[640px]:inline">{dc("signOut")}</span>
            </Button>
            <span className="shrink-0">
              <LanguageSwitcher />
            </span>
          </div>
        </header>
        <nav
          className="admin-mobile-nav admin-scroll flex gap-2 overflow-x-auto p-2.5 md:hidden"
          aria-label={dc("workspace")}
        >
          {nav.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              activeOptions={{ exact: true, includeHash: true }}
              aria-label={
                notificationCounts[n.to]
                  ? `${navLabel(n)}: ${notificationCounts[n.to]} ${notificationCopy(lang, "unread")}`
                  : navLabel(n)
              }
              className="admin-mobile-nav-link relative flex min-h-11 shrink-0 items-center gap-2 rounded-2xl py-1.5 pe-3 ps-1.5 text-sm font-bold"
            >
              <span
                className="admin-nav-icon grid size-8 shrink-0 place-items-center rounded-xl"
                aria-hidden
              >
                <n.icon size={16} strokeWidth={2.2} />
              </span>
              <span className="whitespace-nowrap">{navLabel(n)}</span>
              <NavBadge count={notificationCounts[n.to] ?? 0} />
            </Link>
          ))}
        </nav>
        {staleError && !gateError && (
          <p
            role="alert"
            className="flex flex-wrap items-center gap-3 border-b border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive lg:px-8"
          >
            {loadErrorMessage(lang, loadFailure)}
            <Button
              variant="ghost"
              size="sm"
              className={btnOutline}
              disabled={retrying}
              onClick={() => void retryLoad()}
            >
              {o("retry")}
            </Button>
          </p>
        )}
        <main
          id="admin-main-content"
          tabIndex={-1}
          className="admin-content admin-rise mx-auto max-w-[1440px] p-4 outline-none lg:p-8"
        >
          {isViewer && adminPageAccess(pathname, roles) === "allowed" && (
            <p
              role="status"
              className="mb-4 flex items-start gap-2 rounded-lg border border-border bg-secondary/60 px-4 py-3 text-sm text-muted-foreground"
            >
              <Eye size={16} className="mt-0.5 shrink-0" aria-hidden />
              {dc("readOnlyBanner")}
            </p>
          )}
          {adminPageAccess(pathname, roles) === "forbidden" ? (
            <div className="grid min-h-[50vh] place-items-center px-5 text-center">
              <div className="max-w-md">
                <ShieldAlert className="mx-auto text-copper" size={36} aria-hidden />
                <h1 className="mt-4 font-display text-3xl">{dc("forbiddenTitle")}</h1>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                  {dc("forbiddenHint")
                    .replace("{page}", active ? navLabel(active) : dc("workspace"))
                    .replace("{role}", dc(isAdmin ? "admin" : isViewer ? "viewer" : "staff"))}
                </p>
                <div className="mt-6 flex justify-center gap-3">
                  <Button asChild>
                    <Link to="/admin">{dc("backToOverview")}</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link to="/">{t("admin.backToSite")}</Link>
                  </Button>
                </div>
              </div>
            </div>
          ) : gateLoading ? (
            <AdminDataGate state="loading" />
          ) : gateError ? (
            <AdminDataGate state="error" onRetry={retryLoad} error={loadFailure} />
          ) : (
            <Outlet />
          )}
        </main>
      </div>
    </div>
  );
}

/** Keeps inbox and email log screens current without a refresh. */
function useDashboardLive() {
  const qc = useQueryClient();
  useTableChanges(["contact_messages"], () => {
    void qc.invalidateQueries({ queryKey: ["contact-messages"] });
    void qc.invalidateQueries({ queryKey: ["contact-messages-new-count"] });
  });
  useTableChanges(["support_inbox"], () => {
    void qc.invalidateQueries({ queryKey: ["support-chat", "admin"] });
  });
  useTableChanges(["email_outbox"], () => {
    void qc.invalidateQueries({ queryKey: ["email-outbox"] });
  });
  useTableChanges(["user_roles", "invitations"], () => {
    void qc.invalidateQueries({ queryKey: ["admin-users"] });
    void qc.invalidateQueries({ queryKey: ["team"] });
  });
  useTableChanges(["notification_settings"], () => {
    void qc.invalidateQueries({ queryKey: ["notification-settings"] });
  });
  useTableChanges(["tab_receipts"], () => {
    void qc.invalidateQueries({ queryKey: ["tab-receipts"] });
  });
  useTableChanges(["storage_objects"], () => {
    void qc.invalidateQueries({ queryKey: ["admin-storage-sign"] });
  });
}
