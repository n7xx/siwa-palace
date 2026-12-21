import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState, type ComponentType, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  CalendarCheck,
  LogIn,
  LogOut,
  BedDouble,
  ArrowUpRight,
  Wallet,
  Images,
  FileText,
  Hotel,
  BellRing,
  Inbox,
  EyeOff,
  CheckCircle2,
  Activity,
  CalendarRange,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useI18n, pickAdminName } from "@/lib/i18n";
import { SubTabs } from "@/components/admin/SubTabs";
import { loadErrorMessage } from "@/lib/load-errors";
import { useStaffRole } from "@/lib/backend/roles";
import { useStore } from "@/lib/store-context";
import { useBooking } from "@/lib/booking/db";
import {
  addCalendarDays,
  bookingVisibilityIssues,
  calendarBookedRooms,
  isPendingReservationStatus,
  isSellableRoom,
  todayISO,
} from "@/lib/booking/engine";
import { financeSummary } from "@/lib/booking/finance";
import { createdPerDay, summarizeDay } from "@/lib/booking/day-analytics";
import { inputCls } from "@/components/admin/AdminUI";
import { bookingCount, useBc } from "@/lib/booking/copy";
import { formatDateTime, formatNumber } from "@/lib/locales";
import { activityLabel, dashboardCount, useDashboardCopy } from "@/lib/dashboard-copy";
import { useOpsCopy } from "@/lib/ops-copy";
import { apiDashboard } from "@/lib/api/contracts";
import { Button } from "@/components/ui/button";
import { CurrencyAccounts } from "@/components/admin/CurrencyAccounts";
import { SiwaPasswordBanner } from "@/components/admin/SiwaPasswordBanner";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { overviewSheets } from "@/lib/admin-export-sheets";
import { useCurrencyCopy } from "@/lib/booking/currency-copy";
import { Badge, statusTone } from "@/components/admin/DashboardUI";
import type { BookingData, Reservation } from "@/lib/booking/types";

export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Overview — Siwa Palace owner workspace" },
      { name: "description", content: "Today's arrivals, occupancy and bookings at Siwa Palace." },
      { property: "og:title", content: "Overview — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Today's arrivals, occupancy and bookings at Siwa Palace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminOverview,
});

const ACTIVE = ["pending", "awaiting_payment", "confirmed"];

/**
 * Flat premium surfaces for the overview: hierarchy comes from spacing,
 * typography and hairline borders only. No shadows, no gradients, so the
 * shared gradient/shadow dashboard primitives are not used on this page.
 */
const labelCls = "text-[11px] font-semibold uppercase text-muted-foreground ltr:tracking-[0.14em]";

function FlatPanel({
  title,
  icon: Icon,
  action,
  children,
  className = "",
  bodyClassName = "px-5 pb-5 pt-4 sm:px-6 sm:pb-6",
  divided = false,
}: {
  title?: ReactNode;
  icon?: ComponentType<{ size?: number; className?: string }>;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  divided?: boolean;
}) {
  return (
    <section className={`min-w-0 max-w-full rounded-2xl border border-border bg-card ${className}`}>
      {(title || action) && (
        <div
          className={`flex min-h-12 items-center justify-between gap-3 px-5 pt-5 sm:px-6 ${
            divided ? "border-b border-border pb-4" : ""
          }`}
        >
          <h2 className="flex min-w-0 items-center gap-2.5 truncate text-[15px] font-semibold tracking-tight">
            {Icon && <Icon size={16} className="shrink-0 text-copper" />}
            {title}
          </h2>
          {action}
        </div>
      )}
      <div className={`min-w-0 max-w-full ${bodyClassName}`}>{children}</div>
    </section>
  );
}

function FlatInitials({ name }: { name: string }) {
  const letters =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "?";
  return (
    <span
      aria-hidden
      className="grid size-10 shrink-0 place-items-center rounded-full border border-border bg-secondary/60 text-[13px] font-semibold text-foreground"
    >
      {letters}
    </span>
  );
}

function FlatEmpty({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon: ComponentType<{ size?: number; className?: string }>;
  title: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="grid place-items-center px-6 py-12 text-center">
      <span className="grid size-11 place-items-center rounded-full border border-border bg-secondary/50 text-muted-foreground">
        <Icon size={19} />
      </span>
      <p className="mt-4 text-sm font-semibold">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{hint}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** Booked vs free sellable rooms for each of the next `days` nights. */
function occupancyForecast(bk: BookingData, start: string, days: number) {
  const sellable = bk.rooms.filter(isSellableRoom).length;
  return Array.from({ length: days }, (_, i) => {
    const date = addCalendarDays(start, i);
    const booked = Math.min(
      sellable,
      bk.categories.reduce((sum, c) => sum + calendarBookedRooms(bk, c.id, date), 0),
    );
    return { date, booked, free: Math.max(0, sellable - booked) };
  });
}

function AdminOverview() {
  const [tab, setTab] = useState<"today" | "occupancy" | "finance" | "activity">("today");
  const { price, currency } = usePriceDisplay();
  const { t, lang } = useI18n();
  const bc = useBc();
  const dc = useDashboardCopy();
  const o = useOpsCopy();
  const { data } = useStore();
  const { data: bk } = useBooking();
  const role = useStaffRole();
  const today = todayISO();
  const finance = financeSummary(bk);
  const cc = useCurrencyCopy();
  const sellable = bk.rooms.filter(isSellableRoom).length;
  const occupied = Math.min(
    sellable,
    bk.categories.reduce((sum, c) => sum + calendarBookedRooms(bk, c.id, today), 0),
  );
  const rate = sellable ? Math.round((occupied / sellable) * 100) : 0;
  const arrivals = bk.reservations.filter((r) => ACTIVE.includes(r.status) && r.checkIn === today);
  const departures = bk.reservations.filter(
    (r) => ACTIVE.includes(r.status) && r.checkOut === today,
  );
  const upcoming = bk.reservations.filter((r) => ACTIVE.includes(r.status) && r.checkIn > today);
  const pending = bk.reservations.filter(
    (r) => !r.archivedAt && isPendingReservationStatus(r.status),
  );
  const hidden = bk.categories.filter(
    (c) => c.active && bookingVisibilityIssues(bk, c.id).length > 0,
  );
  const forecast = useMemo(() => occupancyForecast(bk, today, 14), [bk, today]);
  const newMessagesQuery = useQuery({
    queryKey: ["contact-messages-new-count"],
    queryFn: async () => {
      const dashboard = await apiDashboard();
      return dashboard.counts["new_messages"] ?? 0;
    },
  });
  const newMessages = newMessagesQuery.data ?? 0;
  const recent = bk.reservations
    .filter((r) => !r.archivedAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 6);
  const catName = (id: string) => {
    const c = bk.categories.find((x) => x.id === id);
    return c ? pickAdminName(c.name, lang, dc("roomTypes")) : dc("roomTypes");
  };
  const guestHint = (list: Reservation[]) =>
    list
      .slice(0, 3)
      .map((r) => r.guest.name)
      .join(", ") + (list.length > 3 ? ` +${list.length - 3}` : "");
  const dayLabel = (d: string) =>
    formatDateTime(lang, d + "T12:00:00Z", {
      weekday: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  const attention = [
    pending.length > 0 && {
      icon: BellRing,
      label: dc("pendingRequests"),
      count: pending.length,
      to: "/admin/reservations" as const,
    },
    newMessages > 0 && {
      icon: Inbox,
      label: o("messages"),
      count: newMessages,
      to: "/admin/messages" as const,
    },
    hidden.length > 0 && {
      icon: EyeOff,
      label: dc("hiddenTypes"),
      count: hidden.length,
      to: "/admin/inventory" as const,
    },
  ].filter(Boolean) as {
    icon: typeof BellRing;
    label: string;
    count: number;
    to: "/admin/reservations" | "/admin/messages" | "/admin/inventory";
  }[];

  return (
    <div className="min-w-0 max-w-full space-y-6">
      <SiwaPasswordBanner />
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-border pb-6">
        <div className="min-w-0">
          <p className={labelCls}>
            {dc("today")} ·{" "}
            {formatDateTime(lang, today + "T12:00:00Z", {
              weekday: "long",
              month: "long",
              day: "numeric",
              timeZone: "UTC",
            })}
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">{t("admin.overview")}</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
            {dc("liveHint")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AdminExportButtons
            section="overview"
            title={t("admin.overview")}
            filename="siwa-palace-overview"
            sheets={(range) => overviewSheets(bk, lang, range)}
          />
          <Button asChild className="shadow-none!">
            <Link to="/admin/reservations">
              {bc("adm.res.title")}
              <ArrowUpRight className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
      </header>
      <SubTabs
        tabs={[
          { id: "today", label: lang === "ar" ? "اليوم" : "Today" },
          { id: "occupancy", label: lang === "ar" ? "الإشغال والحجوزات" : "Occupancy" },
          { id: "finance", label: lang === "ar" ? "الحسابات والعملات" : "Finance" },
          { id: "activity", label: lang === "ar" ? "النشاط" : "Activity" },
        ]}
        value={tab}
        onChange={setTab}
      />

      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: bc("adm.dash.arrivals"),
            value: formatNumber(lang, arrivals.length),
            icon: LogIn,
            hint: arrivals[0] ? guestHint(arrivals) : dc("nothingToday"),
          },
          {
            label: bc("adm.dash.departures"),
            value: formatNumber(lang, departures.length),
            icon: LogOut,
            hint: departures[0] ? guestHint(departures) : dc("nothingToday"),
          },
          {
            label: dc("occupancyRate"),
            value: `${formatNumber(lang, rate)}%`,
            icon: BedDouble,
            hint: `${formatNumber(lang, occupied)} / ${dashboardCount(lang, sellable, "units")}`,
            progress: rate,
          },
          {
            label: bc("adm.dash.upcoming"),
            value: formatNumber(lang, upcoming.length),
            icon: CalendarCheck,
            hint: upcoming[0]
              ? `${formatDate([...upcoming].sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0]!.checkIn, lang)} · ${dc("upcoming")}`
              : dc("nothingToday"),
          },
        ].map((kpi) => (
          <div key={kpi.label} className="min-w-0 bg-card px-5 py-5 sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <p className={labelCls}>{kpi.label}</p>
              <kpi.icon size={16} className="shrink-0 text-copper" aria-hidden />
            </div>
            <p className="mt-3 text-[2rem] font-semibold leading-none tracking-tight tabular-nums">
              <bdi>{kpi.value}</bdi>
            </p>
            {"progress" in kpi && kpi.progress !== undefined ? (
              <div className="mt-4 h-1 overflow-hidden rounded-full bg-muted" aria-hidden>
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.max(0, Math.min(100, kpi.progress))}%` }}
                />
              </div>
            ) : null}
            <p className="mt-3 truncate text-xs leading-5 text-muted-foreground">{kpi.hint}</p>
          </div>
        ))}
      </div>

      {tab === "occupancy" && <DayAnalyticsPanel bk={bk} today={today} />}

      {tab === "occupancy" && (
        <div className="grid min-w-0 max-w-full gap-6 xl:grid-cols-3">
          <FlatPanel
            title={dc("forecast")}
            icon={CalendarRange}
            className="min-w-0 max-w-full xl:col-span-2"
            bodyClassName="px-3 pb-5 pt-3 sm:px-5 sm:pb-6"
          >
            {sellable === 0 ? (
              <FlatEmpty
                icon={BedDouble}
                title={dc("noRoomsYet")}
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link to="/admin/inventory">{bc("adm.inv.title")}</Link>
                  </Button>
                }
              />
            ) : (
              <div
                className="h-48 w-full min-w-0 max-w-full overflow-hidden sm:h-64"
                role="img"
                aria-label={dc("forecast")}
              >
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={forecast}
                    margin={{ top: 4, right: 8, left: -18, bottom: 0 }}
                    barCategoryGap="22%"
                  >
                    <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis
                      dataKey="date"
                      tickFormatter={dayLabel}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                      interval={0}
                      angle={-35}
                      textAnchor="end"
                      height={52}
                      tickMargin={8}
                    />
                    <YAxis
                      allowDecimals={false}
                      tickLine={false}
                      axisLine={false}
                      tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                      domain={[0, Math.max(1, sellable)]}
                    />
                    <Tooltip
                      cursor={{ fill: "var(--muted)", opacity: 0.35 }}
                      labelFormatter={(d) => formatDate(String(d), lang)}
                      contentStyle={{
                        background: "var(--popover)",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        boxShadow: "none",
                        color: "var(--foreground)",
                        fontSize: 12,
                      }}
                      formatter={(v, name) => [
                        v as number,
                        name === "booked" ? dc("bookedRooms") : dc("freeRooms"),
                      ]}
                    />
                    <Bar dataKey="booked" stackId="a" fill="var(--primary)" radius={[0, 0, 3, 3]} />
                    <Bar dataKey="free" stackId="a" fill="var(--muted)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
                <table className="sr-only">
                  <caption>{dc("forecast")}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{bc("adm.res.dates")}</th>
                      <th scope="col">{dc("bookedRooms")}</th>
                      <th scope="col">{dc("freeRooms")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forecast.map((d) => (
                      <tr key={d.date}>
                        <th scope="row">{formatDate(d.date, lang)}</th>
                        <td>{d.booked}</td>
                        <td>{d.free}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {sellable > 0 && (
              <div className="mt-3 flex gap-5 border-t border-border px-2 pt-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-2">
                  <span className="size-2.5 rounded-sm bg-primary" />
                  {dc("bookedRooms")}
                </span>
                <span className="flex items-center gap-2">
                  <span className="size-2.5 rounded-sm border border-border bg-muted" />
                  {dc("freeRooms")}
                </span>
              </div>
            )}
          </FlatPanel>

          <FlatPanel title={dc("needsAttention")} icon={BellRing} bodyClassName="px-2 pb-2 pt-2">
            {newMessagesQuery.isError ? (
              <div className="px-3 py-6 text-center">
                <p className="text-sm text-muted-foreground" role="alert">
                  {loadErrorMessage(lang, newMessagesQuery.error)}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3 shadow-none!"
                  onClick={() => void newMessagesQuery.refetch()}
                >
                  {o("retry")}
                </Button>
              </div>
            ) : attention.length === 0 ? (
              <FlatEmpty icon={CheckCircle2} title={dc("allClear")} />
            ) : (
              <ul>
                {attention.map((a) => (
                  <li key={a.to}>
                    <Link
                      to={a.to}
                      className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <a.icon size={17} className="shrink-0 text-copper" aria-hidden />
                      <span className="min-w-0 flex-1 font-medium">{a.label}</span>
                      <span className="text-sm font-semibold tabular-nums">
                        <bdi>{formatNumber(lang, a.count)}</bdi>
                      </span>
                      <ArrowUpRight
                        size={15}
                        className="shrink-0 text-muted-foreground rtl:-scale-x-100"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </FlatPanel>
        </div>
      )}
      {tab === "today" && (
        <div className="grid gap-6 lg:grid-cols-2">
          <DayList
            title={dc("arrivingToday")}
            icon={LogIn}
            list={arrivals}
            catName={catName}
            empty={dc("nothingToday")}
          />
          <DayList
            title={dc("leavingToday")}
            icon={LogOut}
            list={departures}
            catName={catName}
            empty={dc("nothingToday")}
          />
        </div>
      )}
      {tab === "occupancy" && (
        <FlatPanel
          title={dc("recent")}
          icon={Clock}
          bodyClassName="p-0"
          divided
          action={
            <Button asChild variant="ghost" size="sm" className="shadow-none!">
              <Link to="/admin/reservations">
                {dc("all")}
                <ArrowUpRight className="rtl:-scale-x-100" />
              </Link>
            </Button>
          }
        >
          {recent.length === 0 ? (
            <FlatEmpty icon={CalendarCheck} title={bc("adm.res.empty")} hint={dc("emptyHint")} />
          ) : (
            <div className="admin-scroll overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr>
                    <th scope="col">{bc("adm.res.guest")}</th>
                    <th scope="col">{bc("adm.res.dates")}</th>
                    <th scope="col">{bc("adm.res.filterStatus")}</th>
                    <th scope="col" className="text-end">
                      {bc("adm.res.total")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <FlatInitials name={r.guest.name} />
                          <div className="min-w-0">
                            <p className="truncate font-semibold">{r.guest.name}</p>
                            <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                              {r.reference}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td>
                        <p>
                          {formatDate(r.checkIn, lang)} → {formatDate(r.checkOut, lang)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {catName(r.categoryId)} ·{" "}
                          {bookingCount(lang, r.nights, "bk.results.nights")}
                        </p>
                      </td>
                      <td>
                        <Badge tone={statusTone(r.status)} dot>
                          {bc(`bk.status.${r.status}`)}
                        </Badge>
                      </td>
                      <td className="text-end font-semibold tabular-nums">
                        <bdi className="tabular-nums">{price(r.price.totalMinor)}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FlatPanel>
      )}
      {tab === "finance" && (
        <>
          <FlatPanel
            title={dc("finance")}
            icon={Wallet}
            action={
              <Button asChild variant="ghost" size="sm" className="shadow-none!">
                <Link to="/admin/payments">
                  {dc("ledger")}
                  <ArrowUpRight className="rtl:-scale-x-100" />
                </Link>
              </Button>
            }
          >
            <p className="mb-4 text-xs text-muted-foreground">
              {cc("base")} · {currency}
            </p>
            <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border xl:grid-cols-4">
              {[
                { label: bc("adm.dash.bookedValue"), value: finance.booked },
                { label: dc("net"), value: finance.net },
                { label: dc("balance"), value: finance.outstanding },
                { label: dc("refunds"), value: finance.refunded },
              ].map((s, i) => (
                <div key={s.label} className={`px-4 py-4 ${i === 1 ? "bg-primary/5" : "bg-card"}`}>
                  <p className={labelCls}>{s.label}</p>
                  <p className="mt-2.5 text-xl font-semibold tracking-tight tabular-nums">
                    <bdi className="tabular-nums">{price(s.value)}</bdi>
                  </p>
                </div>
              ))}
            </div>
          </FlatPanel>

          {/* Shared converter card carries a gradient + heavy shadow; flatten
          only that surface so the overview stays border-only. */}
          <div className="[&>section]:rounded-2xl! [&>section]:bg-none! [&>section]:shadow-none! [&>section>div:last-child]:rounded-xl! [&>section>div:last-child]:shadow-none!">
            <CurrencyAccounts data={bk} />
          </div>
        </>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        {false && (
          <FlatPanel title={dc("readiness")} icon={FileText} bodyClassName="px-2 pb-2 pt-2">
            {[
              {
                label: t("admin.rooms"),
                value: data.rooms.length,
                to: "/admin/inventory" as const,
                icon: Hotel,
              },
              {
                label: t("admin.gallery"),
                value: data.gallery.filter((g) => g.visible && !g.isPlaceholder).length,
                to: "/admin/gallery" as const,
                icon: Images,
              },
              {
                label: t("common.placeholderPhoto"),
                value: data.gallery.filter((g) => g.visible && g.isPlaceholder).length,
                to: "/admin/gallery" as const,
                icon: Images,
              },
            ].map((s) => {
              const row = (
                <>
                  <s.icon size={17} className="shrink-0 text-copper" aria-hidden />
                  <span className="font-medium">{s.label}</span>
                  <span className="ms-auto font-semibold tabular-nums">
                    <bdi>{formatNumber(lang, s.value)}</bdi>
                  </span>
                  {role.isAdmin && (
                    <ArrowUpRight
                      size={15}
                      className="shrink-0 text-muted-foreground rtl:-scale-x-100"
                      aria-hidden
                    />
                  )}
                </>
              );
              const cls =
                "flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition-colors hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
              // #56: rooms/gallery are admin-only pages; staff/viewer see
              // the counts without a link into the forbidden page.
              return role.isAdmin ? (
                <Link key={`${s.to}-${s.label}`} to={s.to} className={cls}>
                  {row}
                </Link>
              ) : (
                <div key={`${s.to}-${s.label}`} className={cls}>
                  {row}
                </div>
              );
            })}
          </FlatPanel>
        )}
        {tab === "activity" && (
          <FlatPanel title={dc("activity")} icon={Activity} bodyClassName="px-5 pb-3 pt-2 sm:px-6">
            {bk.audit.length === 0 ? (
              <FlatEmpty icon={Activity} title={dc("nothingToday")} />
            ) : (
              <ol className="relative ms-1 border-s border-border">
                {[...bk.audit]
                  .sort((a, b) => b.at.localeCompare(a.at))
                  .slice(0, 6)
                  .map((a) => (
                    <li key={a.id} className="relative flex gap-3 py-3 ps-5 text-sm">
                      <span
                        className="absolute -start-[4.5px] top-[18px] size-2 shrink-0 rounded-full border border-card bg-copper"
                        aria-hidden
                      />
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          {a.action.startsWith("status_")
                            ? bc(`bk.status.${a.action.slice(7)}`)
                            : activityLabel(dc, a.action)}
                          {/^SP-/.test(a.detail) ? ` · ${a.detail}` : ""}
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {formatDateTime(lang, a.at, { timeZone: "Africa/Cairo" })}
                        </p>
                      </div>
                    </li>
                  ))}
              </ol>
            )}
          </FlatPanel>
        )}
      </div>
    </div>
  );
}

/**
 * Bookings by day: pick any date and see how many bookings were created
 * that day (Africa/Cairo), their status mix and value, plus arrivals and
 * departures for the same day. Bars cover the 14 days ending on the pick.
 */
function DayAnalyticsPanel({ bk, today }: { bk: BookingData; today: string }) {
  const { price } = usePriceDisplay();
  const { lang } = useI18n();
  const bc = useBc();
  const dc = useDashboardCopy();
  const [day, setDay] = useState(today);
  const summary = useMemo(() => summarizeDay(bk.reservations, day), [bk.reservations, day]);
  const series = useMemo(() => createdPerDay(bk.reservations, day, 14), [bk.reservations, day]);
  const dayLabel = (d: string) =>
    formatDateTime(lang, d + "T12:00:00Z", { weekday: "short", day: "numeric", timeZone: "UTC" });
  const tiles = [
    { label: dc("bookingsCreated"), value: formatNumber(lang, summary.createdCount), hero: true },
    { label: dc("stillActive"), value: formatNumber(lang, summary.activeCount) },
    { label: dc("roomsSold"), value: formatNumber(lang, summary.roomsSold) },
    { label: bc("adm.dash.bookedValue"), value: price(summary.bookedValueMinor) },
    { label: dc("arrivalsOnDay"), value: formatNumber(lang, summary.arrivals) },
    { label: dc("departuresOnDay"), value: formatNumber(lang, summary.departures) },
  ];
  return (
    <FlatPanel title={dc("dayAnalytics")} icon={CalendarDays} className="min-w-0 max-w-full">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-md text-sm text-muted-foreground">{dc("dayAnalyticsHint")}</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="sr-only">{dc("pickDay")}</span>
            <input
              type="date"
              lang="ar-EG"
              value={day}
              aria-label={dc("pickDay")}
              onChange={(e) => e.target.value && setDay(e.target.value)}
              dir="ltr"
              className={inputCls + " rounded-xl text-left tabular-nums shadow-none!"}
            />
          </label>
          <Button
            variant="outline"
            size="icon"
            className="shadow-none!"
            aria-label={dc("previousDay")}
            title={dc("previousDay")}
            onClick={() => setDay(addCalendarDays(day, -1))}
          >
            <ChevronLeft aria-hidden className="rtl:-scale-x-100" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            className="shadow-none!"
            aria-label={dc("nextDay")}
            title={dc("nextDay")}
            onClick={() => setDay(addCalendarDays(day, 1))}
          >
            <ChevronRight aria-hidden className="rtl:-scale-x-100" />
          </Button>
          <Button
            variant="outline"
            className="shadow-none!"
            onClick={() => setDay(today)}
            disabled={day === today}
          >
            {dc("goToday")}
          </Button>
        </div>
      </div>

      <p className="mt-5 text-sm font-semibold">
        {formatDateTime(lang, day + "T12:00:00Z", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        })}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((tile) => (
          <div key={tile.label} className={`px-4 py-4 ${tile.hero ? "bg-primary/5" : "bg-card"}`}>
            <p className={labelCls}>{tile.label}</p>
            <p
              className={`mt-2.5 font-semibold tracking-tight tabular-nums ${
                tile.hero ? "text-3xl" : "text-xl"
              }`}
            >
              {tile.value}
            </p>
          </div>
        ))}
      </div>

      {Object.keys(summary.byStatus).length > 0 && (
        <ul className="mt-4 flex flex-wrap gap-2" aria-label={bc("adm.res.filterStatus")}>
          {Object.entries(summary.byStatus).map(([status, count]) => (
            <li key={status}>
              <Badge tone={statusTone(status as Reservation["status"])} dot>
                {bc(`bk.status.${status}`)} · {formatNumber(lang, count ?? 0)}
              </Badge>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-6 grid min-w-0 max-w-full gap-6 xl:grid-cols-2">
        <div className="min-w-0 max-w-full">
          <h3 className="text-sm font-semibold">{dc("createdPerDay")}</h3>
          <div
            className="mt-2 h-36 w-full min-w-0 max-w-full overflow-hidden sm:h-44"
            role="img"
            aria-label={dc("createdPerDay")}
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart data={series} margin={{ top: 4, right: 8, left: -22, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="date"
                  tickFormatter={dayLabel}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 10 }}
                  interval={0}
                  angle={-35}
                  textAnchor="end"
                  height={48}
                  tickMargin={8}
                />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--muted-foreground)", fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.35 }}
                  labelFormatter={(d) => formatDate(String(d), lang)}
                  contentStyle={{
                    background: "var(--popover)",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    boxShadow: "none",
                    color: "var(--foreground)",
                    fontSize: 12,
                  }}
                  formatter={(v) => [v as number, dc("bookingsCreated")]}
                />
                <Bar
                  dataKey="count"
                  radius={[3, 3, 0, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const date = (entry as { date?: string })?.date;
                    if (date) setDay(date);
                  }}
                >
                  {series.map((d) => (
                    <Cell
                      key={d.date}
                      fill={d.date === day ? "var(--primary)" : "var(--muted-foreground)"}
                      fillOpacity={d.date === day ? 1 : 0.35}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="min-w-0 max-w-full">
          <h3 className="text-sm font-semibold">
            {dc("bookingsCreated")} · {formatDate(day, lang)}
          </h3>
          {summary.created.length === 0 ? (
            <p className="mt-2 rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              {dc("noBookingsThatDay")}
            </p>
          ) : (
            <ul className="mt-1 divide-y divide-border">
              {summary.created.slice(0, 6).map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-3">
                  <FlatInitials name={r.guest.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{r.guest.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      <span className="font-mono">{r.reference}</span> ·{" "}
                      {formatDate(r.checkIn, lang)} → {formatDate(r.checkOut, lang)}
                    </p>
                  </div>
                  <Badge tone={statusTone(r.status)} dot>
                    {bc(`bk.status.${r.status}`)}
                  </Badge>
                  <span className="text-sm font-semibold tabular-nums">
                    <bdi className="tabular-nums">{price(r.price.totalMinor)}</bdi>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </FlatPanel>
  );
}

function DayList({
  title,
  icon,
  list,
  catName,
  empty,
}: {
  title: string;
  icon: typeof LogIn;
  list: Reservation[];
  catName: (id: string) => string;
  empty: string;
}) {
  const bc = useBc();
  const { lang } = useI18n();
  return (
    <FlatPanel
      title={title}
      icon={icon}
      bodyClassName="px-2 pb-2 pt-2"
      action={
        <span className="text-sm font-semibold tabular-nums text-muted-foreground">
          <bdi>{formatNumber(lang, list.length)}</bdi>
        </span>
      }
    >
      {list.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul>
          {list.map((r) => (
            <li key={r.id} className="flex items-center gap-3 rounded-xl px-3 py-3">
              <FlatInitials name={r.guest.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{r.guest.name}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {catName(r.categoryId)} × {formatNumber(lang, r.rooms)} ·{" "}
                  {bookingCount(lang, r.adults + r.children, "bk.search.guests")}
                  {r.guest.arrivalTime ? ` · ${r.guest.arrivalTime}` : ""}
                </p>
              </div>
              <Badge tone={statusTone(r.status)} dot>
                {bc(`bk.status.${r.status}`)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
    </FlatPanel>
  );
}
