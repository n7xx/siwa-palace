import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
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
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { overviewSheets } from "@/lib/admin-export-sheets";
import { useCurrencyCopy } from "@/lib/booking/currency-copy";
import {
  Badge,
  EmptyState,
  Initials,
  PageHeader,
  Panel,
  StatCard,
  statusTone,
} from "@/components/admin/DashboardUI";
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
      <PageHeader
        eyebrow={`${dc("today")} · ${formatDateTime(lang, today + "T12:00:00Z", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" })}`}
        title={t("admin.overview")}
        description={dc("liveHint")}
        actions={
          <div className="flex flex-wrap gap-2">
            <AdminExportButtons
              section="overview"
              title={t("admin.overview")}
              filename="siwa-palace-overview"
              sheets={(range) => overviewSheets(bk, lang, range)}
            />
            <Button asChild>
              <Link to="/admin/reservations">
                {bc("adm.res.title")}
                <ArrowUpRight />
              </Link>
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={bc("adm.dash.arrivals")}
          value={arrivals.length}
          icon={LogIn}
          hint={arrivals[0] ? guestHint(arrivals) : dc("nothingToday")}
        />
        <StatCard
          label={bc("adm.dash.departures")}
          value={departures.length}
          icon={LogOut}
          tone="copper"
          hint={departures[0] ? guestHint(departures) : dc("nothingToday")}
        />
        <StatCard
          label={dc("occupancyRate")}
          value={`${rate}%`}
          icon={BedDouble}
          progress={rate}
          hint={`${formatNumber(lang, occupied)} / ${dashboardCount(lang, sellable, "units")}`}
        />
        <StatCard
          label={bc("adm.dash.upcoming")}
          value={upcoming.length}
          icon={CalendarCheck}
          tone="neutral"
          hint={
            upcoming[0]
              ? `${formatDate([...upcoming].sort((a, b) => a.checkIn.localeCompare(b.checkIn))[0]!.checkIn, lang)} · ${dc("upcoming")}`
              : dc("nothingToday")
          }
        />
      </div>

      <DayAnalyticsPanel bk={bk} today={today} />

      <div className="grid min-w-0 max-w-full gap-6 xl:grid-cols-3">
        <Panel
          title={dc("forecast")}
          icon={CalendarRange}
          className="min-w-0 max-w-full xl:col-span-2"
          bodyClassName="p-3 pt-5 sm:p-5"
        >
          {sellable === 0 ? (
            <EmptyState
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
              className="h-48 w-full min-w-0 max-w-full overflow-hidden rounded-[1.25rem] border border-border/70 bg-gradient-to-b from-secondary/45 to-card px-2 pt-3 sm:h-64"
              role="img"
              aria-label={dc("forecast")}
            >
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={forecast}
                  margin={{ top: 4, right: 8, left: -18, bottom: 0 }}
                  barCategoryGap="22%"
                >
                  <defs>
                    <linearGradient id="forecastBooked" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--primary)" />
                      <stop offset="100%" stopColor="var(--copper)" />
                    </linearGradient>
                    <linearGradient id="forecastFree" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.95} />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity={0.45} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={dayLabel}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}
                    interval={0}
                    angle={-28}
                    textAnchor="end"
                    height={52}
                    tickMargin={8}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}
                    domain={[0, Math.max(1, sellable)]}
                  />
                  <Tooltip
                    cursor={{ fill: "var(--muted)", opacity: 0.5 }}
                    labelFormatter={(d) => formatDate(String(d), lang)}
                    contentStyle={{
                      background: "var(--popover)",
                      border: "1px solid var(--border)",
                      borderRadius: 16,
                      color: "var(--foreground)",
                      fontSize: 12,
                      padding: "10px 12px",
                    }}
                    formatter={(v, name) => [
                      v as number,
                      name === "booked" ? dc("bookedRooms") : dc("freeRooms"),
                    ]}
                  />
                  <Bar
                    dataKey="booked"
                    stackId="a"
                    fill="url(#forecastBooked)"
                    radius={[0, 0, 6, 6]}
                    maxBarSize={34}
                  />
                  <Bar
                    dataKey="free"
                    stackId="a"
                    fill="url(#forecastFree)"
                    radius={[6, 6, 0, 0]}
                    maxBarSize={34}
                  />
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
            <div className="mt-3 flex flex-wrap gap-2 px-1 text-xs font-bold text-foreground">
              <span className="flex items-center gap-2 rounded-full border border-border/70 bg-secondary/50 px-3 py-1.5">
                <span className="size-2.5 rounded-sm bg-primary" />
                {dc("bookedRooms")}
              </span>
              <span className="flex items-center gap-2 rounded-full border border-border/70 bg-secondary/50 px-3 py-1.5">
                <span className="size-2.5 rounded-sm bg-accent" />
                {dc("freeRooms")}
              </span>
            </div>
          )}
        </Panel>

        <Panel title={dc("needsAttention")} icon={BellRing} bodyClassName="p-2">
          {newMessagesQuery.isError ? (
            <div className="px-3 py-6 text-center">
              <p className="text-sm text-muted-foreground" role="alert">
                {loadErrorMessage(lang, newMessagesQuery.error)}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => void newMessagesQuery.refetch()}
              >
                {o("retry")}
              </Button>
            </div>
          ) : attention.length === 0 ? (
            <EmptyState icon={CheckCircle2} title={dc("allClear")} />
          ) : (
            <ul>
              {attention.map((a) => (
                <li key={a.to}>
                  <Link
                    to={a.to}
                    className="group flex min-h-14 items-center gap-3 rounded-2xl border border-transparent px-3 py-3 text-sm font-semibold transition hover:border-copper/30 hover:bg-gradient-to-br hover:from-copper/10 hover:to-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper"
                  >
                    <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground">
                      <a.icon size={17} />
                    </span>
                    <span className="min-w-0 flex-1">{a.label}</span>
                    <Badge tone="copper">{a.count}</Badge>
                    <ArrowUpRight size={15} className="text-muted-foreground" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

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

      <Panel
        title={dc("recent")}
        icon={Clock}
        bodyClassName="p-0"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/reservations">
              {dc("all")}
              <ArrowUpRight />
            </Link>
          </Button>
        }
      >
        {recent.length === 0 ? (
          <EmptyState icon={CalendarCheck} title={bc("adm.res.empty")} hint={dc("emptyHint")} />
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
                        <Initials name={r.guest.name} />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{r.guest.name}</p>
                          <p className="font-mono text-xs text-muted-foreground">{r.reference}</p>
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
                    <td className="text-end font-medium tabular-nums">
                      <bdi className="tabular-nums">{price(r.price.totalMinor)}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title={dc("finance")}
        icon={Wallet}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link to="/admin/payments">
              {dc("ledger")}
              <ArrowUpRight />
            </Link>
          </Button>
        }
      >
        <p className="-mt-1 mb-4 text-xs text-muted-foreground">
          {cc("base")} · {currency}
        </p>
        <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
          {[
            { label: bc("adm.dash.bookedValue"), value: finance.booked },
            { label: dc("net"), value: finance.net },
            { label: dc("balance"), value: finance.outstanding },
            { label: dc("refunds"), value: finance.refunded },
          ].map((s, i) => (
            <div
              key={s.label}
              className={`relative overflow-hidden rounded-[1.25rem] border p-4 transition ${i === 1 ? "border-primary/30 bg-gradient-to-br from-primary/15 to-copper/10" : "border-border/70 bg-gradient-to-br from-card to-secondary/60"}`}
            >
              <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                {s.label}
              </p>
              <p className="mt-2 text-2xl font-extrabold tabular-nums">
                <bdi className="tabular-nums">{price(s.value)}</bdi>
              </p>
            </div>
          ))}
        </div>
      </Panel>

      <CurrencyAccounts data={bk} />

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title={dc("readiness")} icon={FileText} bodyClassName="p-2">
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
                <span className="grid size-11 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground">
                  <s.icon size={17} />
                </span>
                <span>{s.label}</span>
                <span className="ms-auto rounded-full border border-border/70 bg-card px-3 py-1 font-extrabold tabular-nums">
                  {s.value}
                </span>
                {role.isAdmin && <ArrowUpRight size={15} className="text-muted-foreground" />}
              </>
            );
            const cls =
              "flex min-h-14 items-center gap-3 rounded-2xl border border-transparent px-3 py-3 text-sm font-semibold transition hover:border-copper/30 hover:bg-gradient-to-br hover:from-copper/10 hover:to-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper";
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
        </Panel>
        <Panel title={dc("activity")} icon={Activity} bodyClassName="px-5 py-2">
          {bk.audit.length === 0 ? (
            <EmptyState icon={Activity} title={dc("nothingToday")} />
          ) : (
            <ol className="relative">
              {[...bk.audit]
                .sort((a, b) => b.at.localeCompare(a.at))
                .slice(0, 6)
                .map((a) => (
                  <li
                    key={a.id}
                    className="flex gap-3 border-b border-border/70 py-3.5 text-sm font-medium last:border-0"
                  >
                    <span
                      className="mt-1.5 size-2.5 shrink-0 rounded-full bg-gradient-to-br from-primary to-copper ring-4 ring-copper/15"
                      aria-hidden
                    />
                    <div className="min-w-0">
                      <p className="truncate">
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
        </Panel>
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
    <Panel title={dc("dayAnalytics")} icon={CalendarDays} className="min-w-0 max-w-full">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <p className="max-w-md text-sm text-muted-foreground">{dc("dayAnalyticsHint")}</p>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm">
            <span className="sr-only">{dc("pickDay")}</span>
            <input
              type="date"
              value={day}
              aria-label={dc("pickDay")}
              onChange={(e) => e.target.value && setDay(e.target.value)}
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
            />
          </label>
          <Button
            variant="outline"
            size="icon"
            aria-label={dc("previousDay")}
            title={dc("previousDay")}
            onClick={() => setDay(addCalendarDays(day, -1))}
          >
            <ChevronLeft aria-hidden className="rtl:-scale-x-100" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={dc("nextDay")}
            title={dc("nextDay")}
            onClick={() => setDay(addCalendarDays(day, 1))}
          >
            <ChevronRight aria-hidden className="rtl:-scale-x-100" />
          </Button>
          <Button variant="outline" onClick={() => setDay(today)} disabled={day === today}>
            {dc("goToday")}
          </Button>
        </div>
      </div>

      <p className="mt-5 inline-flex rounded-full border border-copper/30 bg-copper/10 px-4 py-2 text-sm font-extrabold">
        {formatDateTime(lang, day + "T12:00:00Z", {
          weekday: "long",
          month: "long",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        })}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {tiles.map((tile) => (
          <div
            key={tile.label}
            className={`relative overflow-hidden rounded-[1.25rem] border p-4 transition ${tile.hero ? "border-primary/30 bg-gradient-to-br from-primary/15 to-copper/10" : "border-border/70 bg-gradient-to-br from-card to-secondary/60"}`}
          >
            <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              {tile.label}
            </p>
            <p
              className={`mt-2 font-extrabold tabular-nums ${tile.hero ? "text-3xl" : "text-2xl"}`}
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
          <h3 className="text-sm font-extrabold tracking-tight">{dc("createdPerDay")}</h3>
          <div
            className="mt-2 h-36 w-full min-w-0 max-w-full overflow-hidden rounded-[1.25rem] border border-border/70 bg-gradient-to-b from-secondary/45 to-card px-2 pt-3 sm:h-44"
            role="img"
            aria-label={dc("createdPerDay")}
          >
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={series}
                margin={{ top: 4, right: 8, left: -22, bottom: 0 }}
                barCategoryGap="24%"
              >
                <defs>
                  <linearGradient id="createdBookings" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" />
                    <stop offset="100%" stopColor="var(--copper)" />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 3" />
                <XAxis
                  dataKey="date"
                  tickFormatter={dayLabel}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}
                  interval={0}
                  angle={-28}
                  textAnchor="end"
                  height={48}
                  tickMargin={8}
                />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fill: "var(--foreground)", fontSize: 11, fontWeight: 600 }}
                />
                <Tooltip
                  cursor={{ fill: "var(--muted)", opacity: 0.5 }}
                  labelFormatter={(d) => formatDate(String(d), lang)}
                  contentStyle={{
                    background: "var(--popover)",
                    border: "1px solid var(--border)",
                    borderRadius: 16,
                    color: "var(--foreground)",
                    fontSize: 12,
                    padding: "10px 12px",
                  }}
                  formatter={(v) => [v as number, dc("bookingsCreated")]}
                />
                <Bar
                  dataKey="count"
                  radius={[7, 7, 0, 0]}
                  maxBarSize={30}
                  cursor="pointer"
                  onClick={(entry) => {
                    const date = (entry as { date?: string })?.date;
                    if (date) setDay(date);
                  }}
                >
                  {series.map((d) => (
                    <Cell
                      key={d.date}
                      fill={d.date === day ? "url(#createdBookings)" : "var(--accent)"}
                      fillOpacity={d.date === day ? 1 : 0.55}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="min-w-0 max-w-full">
          <h3 className="text-sm font-medium">
            {dc("bookingsCreated")} · {formatDate(day, lang)}
          </h3>
          {summary.created.length === 0 ? (
            <p className="mt-2 rounded-[1.25rem] border border-dashed border-border bg-gradient-to-br from-card to-secondary/50 px-4 py-8 text-center text-sm font-semibold text-muted-foreground">
              {dc("noBookingsThatDay")}
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {summary.created.slice(0, 6).map((r) => (
                <li
                  key={r.id}
                  className="flex min-h-14 items-center gap-3 rounded-2xl px-2 py-2.5 transition hover:bg-secondary/60"
                >
                  <Initials name={r.guest.name} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{r.guest.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      <span className="font-mono">{r.reference}</span> ·{" "}
                      {formatDate(r.checkIn, lang)} → {formatDate(r.checkOut, lang)}
                    </p>
                  </div>
                  <Badge tone={statusTone(r.status)} dot>
                    {bc(`bk.status.${r.status}`)}
                  </Badge>
                  <span className="text-sm font-medium tabular-nums">
                    <bdi className="tabular-nums">{price(r.price.totalMinor)}</bdi>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Panel>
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
    <Panel title={title} icon={icon} bodyClassName="p-2" action={<Badge>{list.length}</Badge>}>
      {list.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul>
          {list.map((r) => (
            <li
              key={r.id}
              className="flex min-h-14 items-center gap-3 rounded-2xl border border-transparent px-3 py-2.5 transition hover:border-copper/25 hover:bg-gradient-to-br hover:from-copper/10 hover:to-secondary/50"
            >
              <Initials name={r.guest.name} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{r.guest.name}</p>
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
    </Panel>
  );
}
