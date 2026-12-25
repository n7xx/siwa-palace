import { brandImageMetadata } from "@/lib/social-metadata";
import { DepositsPage } from "./admin.deposits";
import { formatDate } from "@/lib/currency";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { usePriceDisplay } from "@/lib/use-price-display";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { useSyncedForm } from "@/lib/admin-form-sync";
import { useQuery } from "@tanstack/react-query";
import { useStaffRole } from "@/lib/backend/roles";
import { paymentStatusKey } from "@/lib/booking/payment-labels";
import { useI18n, pick, pickAdminName } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import {
  canArchiveReservation,
  canTransition,
  isDepositAwaitingReservation,
  isDepositBalanceReservation,
  isDepositReservation,
  isPendingReservationStatus,
  todayISO,
  TRANSITIONS,
} from "@/lib/booking/engine";
import { bookingCount, formatMinor, useBc } from "@/lib/booking/copy";
import { toCsv } from "@/lib/csv";
import { formatDateTime, formatNumber } from "@/lib/locales";
import {
  PAYMENT_METHODS,
  type PaymentMethod,
  type PaymentRecord,
  type Reservation,
  type ReservationStatus,
} from "@/lib/booking/types";
import { reservationFinance } from "@/lib/booking/finance";
import {
  canConfirmWithBalance,
  confirmBlockedByBalance,
  confirmationDueMinor,
  isOfflinePendingHold,
} from "@/lib/booking/payment-state";
import {
  tabCurrentStep,
  tabVerifyBlockers,
  type TabVerifyBlocker,
} from "@/lib/booking/tab-semi-auto-ux";
import { createRefundRecords } from "@/lib/booking/payment-currency";
import { useCurrencyCopy } from "@/lib/booking/currency-copy";
import { activityLabel, useDashboardCopy } from "@/lib/dashboard-copy";
import {
  ConfirmDialog,
  FieldError,
  Modal,
  inputCls,
  btnPrimary,
  btnOutline,
  useToast,
  Toast,
} from "@/components/admin/AdminUI";
import { useOpsCopy } from "@/lib/ops-copy";
import { useReservationCopy } from "@/lib/booking/reservation-copy";
import { ManualBookingModal } from "@/components/admin/ManualBookingModal";
import { BookingMessagePanel } from "@/components/admin/BookingMessagePanel";
import {
  ReservationCalendarGrid,
  type CalendarBookingPick,
} from "@/components/admin/ReservationCalendarGrid";
import { Badge, Segmented, statusTone } from "@/components/admin/DashboardUI";
import {
  BedDouble,
  BellRing,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleX,
  Clock3,
  Copy,
  Download,
  ListChecks,
  Moon,
  Plus,
  Search,
  Link2,
  TriangleAlert,
  Users,
  Wallet,
  X,
} from "lucide-react";
import {
  apiArchiveAdminReservation,
  apiRestoreAdminReservation,
  apiListUsers,
  apiRescheduleAdminReservation,
  apiSendTabPaymentLink,
  apiVerifyTabPayment,
} from "@/lib/api/contracts";
import { clientSaveError, localizedSaveError, showSaveErrorToast } from "@/lib/save-errors";
import { toast } from "sonner";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { reservationSheet } from "@/lib/admin-export-sheets";

export const Route = createFileRoute("/_authenticated/admin/reservations")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Reservations — Siwa Palace owner workspace" },
      { name: "description", content: "Review, confirm and manage Siwa Palace reservations." },
      { property: "og:title", content: "Reservations — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Review, confirm and manage Siwa Palace reservations.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),

  component: ReservationsPage,
});

const STATUSES: ReservationStatus[] = [
  "pending",
  "awaiting_payment",
  "confirmed",
  "cancelled",
  "expired",
  "payment_failed",
  "refund_pending",
  "refunded",
];

/**
 * Flat premium surfaces: hierarchy from spacing, typography and hairline
 * borders only. No shadows, no gradients on this page; shared shadowed
 * button/input styles are flattened through the tokens below.
 */
const labelCls = "text-[11px] font-semibold uppercase text-muted-foreground ltr:tracking-[0.14em]";
const flatInputCls = inputCls + " rounded-xl shadow-none!";
const flatBtnPrimary = btnPrimary + " shadow-none! hover:translate-y-0!";
const flatBtnOutline = btnOutline + " shadow-none! hover:translate-y-0!";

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
      className="grid size-11 shrink-0 place-items-center rounded-full border border-border bg-secondary/60 text-sm font-semibold text-foreground"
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
    <div className="grid place-items-center px-6 py-14 text-center">
      <span className="grid size-11 place-items-center rounded-full border border-border bg-secondary/50 text-muted-foreground">
        <Icon size={19} />
      </span>
      <p className="mt-4 text-sm font-semibold">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{hint}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const bookingMetaChipCls =
  "mt-2 inline-flex min-h-7 items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium leading-none text-muted-foreground";
const bookingMetaIconCls = "size-3.5 shrink-0 text-copper";

function bookingStatusChip(status: ReservationStatus): {
  Icon: typeof CheckCircle2;
  cls: string;
  style?: CSSProperties;
} {
  if (status === "confirmed")
    return {
      Icon: CheckCircle2,
      cls: "border-emerald-600/35 bg-emerald-500/15 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-400/15 dark:text-emerald-200",
      // Explicit inline green: admin utilities are split into admin.css, so
      // the confirmed meaning must never depend on generated emerald classes.
      style: {
        backgroundColor: "#dcfce7",
        borderColor: "#16a34a",
        color: "#14532d",
      },
    };
  if (status === "pending" || status === "awaiting_payment" || status === "refund_pending")
    return {
      Icon: Clock3,
      cls: "border-amber-600/40 bg-amber-500/15 text-amber-900 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-200",
    };
  if (status === "cancelled" || status === "payment_failed")
    return {
      Icon: CircleX,
      cls: "border-rose-600/35 bg-rose-500/12 text-rose-800 dark:border-rose-400/35 dark:bg-rose-400/15 dark:text-rose-200",
    };
  return {
    Icon: Clock3,
    cls: "border-border bg-secondary text-secondary-foreground",
  };
}

function ReservationsPage() {
  const { canWrite } = useStaffRole();
  const ui = useInterfaceCopy();
  const { price } = usePriceDisplay();
  const bc = useBc();
  const { lang } = useI18n();
  const { data, update } = useBooking();
  const [q, setQ] = useState("");
  const dc = useDashboardCopy();
  const [status, setStatus] = useState("");
  const [detail, setDetail] = useState<string | null>(null);
  const [paymentChoice, setPaymentChoice] = useState<string | null>(null);
  const [detailPaymentMode, setDetailPaymentMode] = useState<"full" | "tab" | "manual">("full");
  const [creating, setCreating] = useState(false);
  const [calendarPick, setCalendarPick] = useState<CalendarBookingPick | null>(null);
  const [pageTab, setPageTab] = useState<"calendar" | "details" | "deposits">("calendar");
  const [statusBusyId, setStatusBusyId] = useState<string | null>(null);
  const statusBusyRef = useRef(false);
  const [pendingListStatus, setPendingListStatus] = useState<{
    reservation: Reservation;
    to: ReservationStatus;
  } | null>(null);
  const o = useOpsCopy();
  const { msg, show } = useToast();

  const visibleReservations = useMemo(
    () => data.reservations.filter((r) => !r.archivedAt),
    [data.reservations],
  );
  const archivedReservations = useMemo(
    () => data.reservations.filter((r) => r.archivedAt),
    [data.reservations],
  );
  const depositPaidReservations = useMemo(
    () =>
      visibleReservations.filter((r) =>
        isDepositBalanceReservation(r, reservationFinance(data, r).settledNet),
      ),
    [data, visibleReservations],
  );
  const depositPaidIds = useMemo(
    () => new Set(depositPaidReservations.map((r) => r.id)),
    [depositPaidReservations],
  );
  const depositAwaitingReservations = useMemo(
    () =>
      visibleReservations.filter((r) =>
        isDepositAwaitingReservation(r, reservationFinance(data, r).settledNet),
      ),
    [data, visibleReservations],
  );
  const depositAwaitingIds = useMemo(
    () => new Set(depositAwaitingReservations.map((r) => r.id)),
    [depositAwaitingReservations],
  );
  const confirmedBalanceReservations = useMemo(
    () =>
      visibleReservations.filter(
        (r) => r.status === "confirmed" && reservationFinance(data, r).balanceMinor > 0,
      ),
    [data, visibleReservations],
  );
  const confirmedBalanceIds = useMemo(
    () => new Set(confirmedBalanceReservations.map((r) => r.id)),
    [confirmedBalanceReservations],
  );
  const list = useMemo(
    () =>
      (status === "archived" ? archivedReservations : visibleReservations)
        .filter((r) =>
          status === "deposits"
            ? depositPaidIds.has(r.id)
            : status === "awaiting-deposit"
              ? depositAwaitingIds.has(r.id)
              : status === "confirmed-balance"
                ? confirmedBalanceIds.has(r.id)
                : status === "archived"
                  ? true
                  : status === "pending"
                    ? isPendingReservationStatus(r.status)
                    : !status || r.status === status,
        )
        .filter((r) => {
          const needle = q.trim().toLowerCase();
          return (
            !needle ||
            r.reference.toLowerCase().includes(needle) ||
            r.guest.name.toLowerCase().includes(needle) ||
            r.guest.email.includes(needle) ||
            r.guest.phone.toLowerCase().includes(needle) ||
            (r.externalReference ?? "").toLowerCase().includes(needle) ||
            (r.sourceChannel ?? "").includes(needle)
          );
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [
      visibleReservations,
      archivedReservations,
      depositPaidIds,
      depositAwaitingIds,
      confirmedBalanceIds,
      q,
      status,
    ],
  );

  const exportCsv = () => {
    const rows = [
      [
        "reference",
        "status",
        "guest",
        "email",
        "phone",
        "source_channel",
        "external_reference",
        "commission_usd_minor",
        "check_in",
        "check_out",
        "nights",
        "rooms",
        "total_usd_minor",
        "created_at",
      ],
      ...list.map((r) => [
        r.reference,
        r.status,
        r.guest.name,
        r.guest.email,
        r.guest.phone,
        r.sourceChannel ?? (r.source === "staff" ? "other" : "website"),
        r.externalReference ?? "",
        String(r.commissionMinor ?? 0),
        r.checkIn,
        r.checkOut,
        String(r.nights),
        String(r.rooms),
        String(r.price.totalMinor),
        r.createdAt,
      ]),
    ];
    const csv = toCsv(rows);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "siwa-palace-reservations.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const sel = detail ? data.reservations.find((r) => r.id === detail) : null;
  const paymentChoiceReservation = paymentChoice
    ? data.reservations.find((r) => r.id === paymentChoice)
    : null;
  const openReservation = (reservation: Reservation) => {
    const isManual = reservation.source === "staff" || reservation.sourceChannel !== "website";
    const balanceMinor = reservationFinance(data, reservation).balanceMinor;
    const needsPaymentChoice =
      canWrite &&
      isManual &&
      balanceMinor > 0 &&
      ["pending", "awaiting_payment", "payment_failed", "confirmed"].includes(reservation.status);
    if (needsPaymentChoice) {
      setPaymentChoice(reservation.id);
      return;
    }
    setDetailPaymentMode("full");
    setDetail(reservation.id);
  };

  const counts = useMemo(
    () =>
      Object.fromEntries(
        STATUSES.map((st) => [st, visibleReservations.filter((r) => r.status === st).length]),
      ),
    [visibleReservations],
  );
  const pendingCount = visibleReservations.filter((r) =>
    isPendingReservationStatus(r.status),
  ).length;
  const today = todayISO();
  const confirmedUpcoming = visibleReservations.filter(
    (r) => r.status === "confirmed" && r.checkOut >= today,
  ).length;
  const bookedValue = visibleReservations
    .filter((r) => ["pending", "awaiting_payment", "confirmed"].includes(r.status))
    .reduce((sum, r) => sum + r.price.totalMinor, 0);
  const depositCount = depositPaidReservations.length;
  const depositPaidTotal = depositPaidReservations.reduce(
    (sum, r) => sum + reservationFinance(data, r).settledNet,
    0,
  );
  const depositBalanceTotal = depositPaidReservations.reduce(
    (sum, r) => sum + Math.max(0, r.price.totalMinor - reservationFinance(data, r).settledNet),
    0,
  );
  const awaitingDepositCount = depositAwaitingReservations.length;
  const awaitingDepositStillDue = depositAwaitingReservations.reduce(
    (sum, r) => sum + Math.max(0, r.price.depositMinor - reservationFinance(data, r).settledNet),
    0,
  );
  const awaitingDepositBalanceTotal = depositAwaitingReservations.reduce(
    (sum, r) => sum + Math.max(0, r.price.totalMinor - reservationFinance(data, r).settledNet),
    0,
  );
  const confirmedBalanceCount = confirmedBalanceReservations.length;
  const confirmedBalanceTotal = confirmedBalanceReservations.reduce(
    (sum, r) => sum + reservationFinance(data, r).balanceMinor,
    0,
  );
  const tabs = [
    { value: "", label: bc("adm.res.all"), count: visibleReservations.length },
    {
      value: "awaiting-deposit",
      label: bc("adm.res.awaitingDeposit"),
      count: awaitingDepositCount,
      tone: "attention" as const,
    },
    ...(confirmedBalanceCount
      ? [
          {
            value: "confirmed-balance",
            label: o("confirmedBalanceReview"),
            count: confirmedBalanceCount,
            tone: "attention" as const,
          },
        ]
      : []),
    {
      value: "deposits",
      label: bc("adm.res.deposits"),
      count: depositCount,
      tone: "success" as const,
    },
    { value: "pending", label: bc("bk.status.pending"), count: pendingCount },
    ...STATUSES.filter(
      (st) =>
        st !== "pending" &&
        st !== "awaiting_payment" &&
        st !== "payment_failed" &&
        (st === "confirmed" || counts[st]),
    ).map((st) => ({
      value: st,
      label: bc(`bk.status.${st}`),
      count: counts[st] ?? 0,
    })),
    ...(archivedReservations.length
      ? [
          {
            value: "archived",
            label: o("archivedReservations"),
            count: archivedReservations.length,
          },
        ]
      : []),
  ];
  const catName = (id: string) => {
    const c = data.categories.find((x) => x.id === id);
    return c ? pickAdminName(c.name, lang, dc("roomTypes")) : dc("roomTypes");
  };
  const saveListStatus = async (reservation: Reservation, to: ReservationStatus) => {
    if (statusBusyRef.current) return;
    if (
      to === "confirmed" &&
      confirmBlockedByBalance({
        source: reservation.source,
        payment: reservation.ratePlanSnapshot.payment,
        balanceMinor: reservationFinance(data, reservation).balanceMinor,
        totalMinor: reservation.price.totalMinor,
        depositMinor: reservation.price.depositMinor,
        paidMinor: reservationFinance(data, reservation).settledNet,
      })
    )
      return;
    statusBusyRef.current = true;
    setStatusBusyId(reservation.id);
    const result = await update((d) => ({
      ...d,
      reservations: d.reservations.map((r) => (r.id === reservation.id ? { ...r, status: to } : r)),
    }));
    statusBusyRef.current = false;
    setStatusBusyId(null);
    if (result.ok) show(bc(`bk.status.${to}`));
    else showSaveErrorToast(result.error, lang, { context: "reservation" });
  };
  const changeListStatus = (reservation: Reservation, to: ReservationStatus) => {
    if (!canTransition(reservation.status, to) || statusBusyRef.current) return;
    if (
      to === "confirmed" &&
      confirmBlockedByBalance({
        source: reservation.source,
        payment: reservation.ratePlanSnapshot.payment,
        balanceMinor: reservationFinance(data, reservation).balanceMinor,
        totalMinor: reservation.price.totalMinor,
        depositMinor: reservation.price.depositMinor,
        paidMinor: reservationFinance(data, reservation).settledNet,
      })
    )
      return;
    const dangerous: ReservationStatus[] = [
      "cancelled",
      "expired",
      "payment_failed",
      "refund_pending",
      "refunded",
    ];
    if (dangerous.includes(to)) setPendingListStatus({ reservation, to });
    else void saveListStatus(reservation, to);
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 sm:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-border pb-6">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight">{bc("adm.res.title")}</h1>
          <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
            {dc("emptyHint")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canWrite && (
            <Button onClick={() => setCreating(true)} className="shadow-none!">
              <Plus />
              {o("newBooking")}
            </Button>
          )}
          <AdminExportButtons
            section="reservations"
            title={bc("adm.res.title")}
            filename="siwa-palace-reservations"
            sheets={(range) => [reservationSheet(data, list, lang, range, bc("adm.res.title"))]}
          />
          <Button
            variant="outline"
            onClick={exportCsv}
            disabled={list.length === 0}
            className="shadow-none!"
          >
            <Download />
            CSV
          </Button>
        </div>
      </header>

      <div
        className="grid grid-cols-3 gap-1 rounded-full border border-copper/35 bg-card p-1"
        role="tablist"
      >
        {(
          [
            ["calendar", lang === "ar" ? "التقويم والبحث" : "Calendar & search"],
            ["details", lang === "ar" ? "تفاصيل الحجوزات" : "Booking details"],
            ["deposits", lang === "ar" ? "العربون والمتبقي" : "Deposits & balance"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={pageTab === value}
            onClick={() => setPageTab(value)}
            className={
              "min-h-12 rounded-full px-4 font-extrabold transition " +
              (pageTab === value
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground")
            }
          >
            {label}
          </button>
        ))}
      </div>

      {pageTab === "calendar" && (
        <ReservationCalendarGrid
          data={data}
          lang={lang}
          canWrite={canWrite}
          onBook={(pick) => {
            setCalendarPick(pick);
            setCreating(true);
          }}
          onOpenReservation={(id) => {
            setDetailPaymentMode("full");
            setDetail(id);
          }}
          onPickChange={setCalendarPick}
        />
      )}
      {pageTab === "deposits" && <DepositsPage embedded />}
      {pageTab === "details" && (
        <>
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-2 xl:grid-cols-4">
            {[
              {
                label: dc("allBookings"),
                value: formatNumber(lang, visibleReservations.length),
                icon: CalendarDays,
                accent: false,
              },
              {
                label: dc("pendingRequests"),
                value: formatNumber(lang, pendingCount),
                icon: BellRing,
                accent: pendingCount > 0,
              },
              {
                label: dc("confirmedUpcoming"),
                value: formatNumber(lang, confirmedUpcoming),
                icon: CheckCircle2,
                accent: false,
              },
              {
                label: bc("adm.dash.bookedValue"),
                value: price(bookedValue),
                icon: Wallet,
                accent: false,
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className={`min-w-0 px-5 py-5 sm:px-6 ${kpi.accent ? "bg-copper/5" : "bg-card"}`}
              >
                <div className="flex items-center justify-between gap-3">
                  <p className={labelCls}>{kpi.label}</p>
                  <kpi.icon size={16} className="shrink-0 text-copper" aria-hidden />
                </div>
                <p
                  className={`mt-3 truncate text-[1.75rem] font-semibold leading-none tracking-tight tabular-nums ${
                    kpi.accent ? "text-copper" : ""
                  }`}
                >
                  <bdi>{kpi.value}</bdi>
                </p>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="flex flex-col gap-4 border-b border-border px-5 py-5 sm:px-6 xl:flex-row xl:items-center xl:justify-between">
              <label className="relative block w-full max-w-md shrink-0">
                <span className="sr-only">{bc("adm.res.search")}</span>
                <Search
                  aria-hidden
                  size={16}
                  className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  autoComplete="off"
                  enterKeyHint="search"
                  placeholder={bc("adm.res.search")}
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  className={flatInputCls + " h-11 ps-10 text-start"}
                />
              </label>
              <div className="flex min-w-0">
                <Segmented
                  label={bc("adm.res.filterStatus")}
                  value={status}
                  onChange={setStatus}
                  options={tabs}
                />
              </div>
            </div>
            {status === "awaiting-deposit" && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-amber-500/30 bg-amber-500/10 px-5 py-3 text-sm sm:px-6">
                <span className="font-semibold text-amber-700 dark:text-amber-300">
                  {bc("adm.res.awaitingDeposit")}:{" "}
                  <bdi className="tabular-nums">{formatNumber(lang, awaitingDepositCount)}</bdi>
                </span>
                <span>
                  {bc("adm.res.depositStillDue")}:{" "}
                  <bdi className="font-semibold tabular-nums">{price(awaitingDepositStillDue)}</bdi>
                </span>
                <span>
                  {bc("bk.review.balance")}:{" "}
                  <bdi className="font-semibold tabular-nums">
                    {price(awaitingDepositBalanceTotal)}
                  </bdi>
                </span>
              </div>
            )}
            {status === "deposits" && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-secondary/40 px-5 py-3 text-sm sm:px-6">
                <span className="font-semibold">
                  {bc("adm.res.deposits")}:{" "}
                  <bdi className="tabular-nums">{formatNumber(lang, depositCount)}</bdi>
                </span>
                <span>
                  {bc("adm.res.paid")}:{" "}
                  <bdi className="font-semibold tabular-nums">{price(depositPaidTotal)}</bdi>
                </span>
                <span>
                  {bc("bk.review.balance")}:{" "}
                  <bdi className="font-semibold tabular-nums">{price(depositBalanceTotal)}</bdi>
                </span>
              </div>
            )}
            {confirmedBalanceCount > 0 && (
              <div
                role="alert"
                className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-amber-500/30 bg-amber-500/10 px-5 py-3 text-sm sm:px-6"
              >
                <span className="inline-flex items-center gap-2 font-semibold text-amber-800 dark:text-amber-200">
                  <TriangleAlert aria-hidden size={16} />
                  {o("confirmedBalanceReview")}:{" "}
                  <bdi className="tabular-nums">{formatNumber(lang, confirmedBalanceCount)}</bdi>
                </span>
                <span>
                  {bc("bk.review.balance")}:{" "}
                  <bdi className="font-semibold tabular-nums">{price(confirmedBalanceTotal)}</bdi>
                </span>
                {status !== "confirmed-balance" && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-9 px-3 py-1 text-xs shadow-none!"
                    onClick={() => setStatus("confirmed-balance")}
                  >
                    {o("confirmedBalanceReview")}
                  </Button>
                )}
              </div>
            )}
            {list.length === 0 ? (
              visibleReservations.length === 0 && status !== "archived" ? (
                <FlatEmpty
                  icon={CalendarDays}
                  title={bc("adm.res.empty")}
                  hint={dc("emptyHint")}
                  action={
                    canWrite ? (
                      <Button onClick={() => setCreating(true)} className="shadow-none!">
                        <Plus />
                        {o("newBooking")}
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <FlatEmpty
                  icon={Search}
                  title={
                    !q.trim() && status === "deposits"
                      ? bc("adm.res.noDepositPaid")
                      : !q.trim() && status === "awaiting-deposit"
                        ? bc("adm.res.noAwaitingDeposit")
                        : dc("noMatch")
                  }
                />
              )
            ) : (
              <div className="divide-y divide-border" role="list" aria-label={bc("adm.res.title")}>
                {list.map((r) => {
                  const finance = reservationFinance(data, r);
                  const balanceMinor = finance.balanceMinor;
                  const transitions = TRANSITIONS[r.status];
                  const confirmBlocked =
                    transitions.includes("confirmed") &&
                    confirmBlockedByBalance({
                      source: r.source,
                      payment: r.ratePlanSnapshot.payment,
                      balanceMinor,
                      totalMinor: r.price.totalMinor,
                      depositMinor: r.price.depositMinor,
                      paidMinor: finance.settledNet,
                    });
                  const confirmBlockedMessage = o("confirmBlockedBalance").replace(
                    "{amount}",
                    price(
                      confirmationDueMinor({
                        source: r.source,
                        payment: r.ratePlanSnapshot.payment,
                        totalMinor: r.price.totalMinor,
                        depositMinor: r.price.depositMinor,
                        paidMinor: finance.settledNet,
                      }),
                    ),
                  );
                  const existingConfirmedBalance =
                    r.status === "confirmed" &&
                    balanceMinor > 0 &&
                    !canConfirmWithBalance(
                      r.source,
                      r.ratePlanSnapshot.payment,
                      finance.settledNet,
                      r.price.depositMinor,
                    );
                  const offlineHold = isOfflinePendingHold(r);
                  const offlineHoldEnded =
                    offlineHold && new Date(r.paymentDueAt as string).getTime() <= Date.now();
                  const offlineHoldMessage = offlineHold
                    ? o(offlineHoldEnded ? "offlineHoldEnded" : "offlineHoldUntil").replace(
                        "{time}",
                        formatDateTime(lang, r.paymentDueAt as string),
                      )
                    : "";
                  const existingConfirmedMessage = o("confirmedBalanceWarning").replace(
                    "{amount}",
                    price(balanceMinor),
                  );
                  const statusReasonId = `reservation-status-reason-${r.id}`;
                  const compactUsd = (minor: number) =>
                    `USD ${new Intl.NumberFormat("en-US", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }).format(minor / 100)}`;
                  const roomLabels =
                    r.roomLabels?.join(", ") ||
                    (r.roomId ? (data.rooms.find((x) => x.id === r.roomId)?.label ?? "") : "");
                  const statusChip = bookingStatusChip(r.status);
                  const StatusIcon = statusChip.Icon;
                  return (
                    <article
                      key={r.id}
                      role="listitem"
                      className={`reservation-row group cursor-pointer px-5 py-5 text-foreground transition-colors hover:bg-secondary/30 sm:px-6 ${r.status === "cancelled" ? "opacity-75" : ""}`}
                      onClick={() => openReservation(r)}
                    >
                      <div className="grid min-w-0 gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-[minmax(210px,1.2fr)_minmax(190px,1fr)_minmax(150px,0.8fr)_minmax(180px,0.9fr)_minmax(220px,1fr)] xl:items-center">
                        <section
                          aria-label={bc("adm.res.guest")}
                          className="min-w-0 sm:col-span-2 xl:col-span-1"
                        >
                          <button
                            type="button"
                            className="flex w-full min-w-0 items-center gap-3.5 rounded-xl text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={(e) => {
                              e.stopPropagation();
                              openReservation(r);
                            }}
                          >
                            <FlatInitials name={r.guest.name} />
                            <span className="min-w-0">
                              <bdi className="block truncate text-[15px] font-semibold leading-6">
                                {r.guest.name}
                              </bdi>
                              <bdi
                                dir="ltr"
                                className="mt-0.5 block font-mono text-xs text-muted-foreground"
                              >
                                {r.reference}
                              </bdi>
                            </span>
                          </button>
                        </section>

                        <section aria-label={bc("adm.res.dates")} className="min-w-0">
                          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-semibold leading-6 text-foreground">
                            <bdi className="whitespace-nowrap tabular-nums">
                              {formatDate(r.checkIn, lang)}
                            </bdi>
                            <span aria-hidden className="inline-block rtl:rotate-180">
                              →
                            </span>
                            <bdi className="whitespace-nowrap tabular-nums">
                              {formatDate(r.checkOut, lang)}
                            </bdi>
                          </p>
                          <p>
                            <span data-booking-chip="nights" className={bookingMetaChipCls}>
                              <Moon aria-hidden="true" className={bookingMetaIconCls} />
                              {bookingCount(lang, r.nights, "bk.results.nights")}
                            </span>
                          </p>
                        </section>

                        <section aria-label={bc("bk.review.room")} className="min-w-0">
                          <p className="flex min-w-0 items-center gap-1.5 truncate text-sm font-semibold leading-6 text-foreground">
                            <BedDouble aria-hidden="true" className={bookingMetaIconCls} />
                            <bdi className="truncate">{catName(r.categoryId)}</bdi>
                            <span aria-hidden>×</span>
                            <bdi className="tabular-nums">{formatNumber(lang, r.rooms)}</bdi>
                          </p>
                          <p>
                            <span data-booking-chip="guests" className={bookingMetaChipCls}>
                              <Users aria-hidden="true" className={bookingMetaIconCls} />
                              {bookingCount(lang, r.adults + r.children, "bk.search.guests")}
                            </span>
                          </p>
                        </section>

                        <section aria-label={bc("adm.res.filterStatus")} className="min-w-0">
                          <span
                            data-booking-chip="status"
                            data-status={r.status}
                            className={`inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1 text-[13px] font-semibold leading-none ${statusChip.cls}`}
                            style={statusChip.style}
                          >
                            <StatusIcon aria-hidden="true" className="size-4 shrink-0" />
                            {bc(`bk.status.${r.status}`)}
                          </span>
                          <label className="mt-2.5 block" onClick={(e) => e.stopPropagation()}>
                            <span className="sr-only">{bc("adm.res.transition")}</span>
                            <select
                              aria-label={`${bc("adm.res.transition")} ${r.reference}`}
                              aria-describedby={
                                confirmBlocked || existingConfirmedBalance
                                  ? statusReasonId
                                  : undefined
                              }
                              value=""
                              disabled={
                                !canWrite || statusBusyId === r.id || transitions.length === 0
                              }
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                e.stopPropagation();
                                const to = e.target.value as ReservationStatus;
                                if (to) changeListStatus(r, to);
                              }}
                              className={
                                flatInputCls +
                                " min-h-10 w-full bg-card px-3 py-2 text-sm font-medium text-foreground"
                              }
                            >
                              <option value="">
                                {transitions.length
                                  ? bc("adm.res.transition")
                                  : o("noStatusChange")}
                              </option>
                              {transitions.map((to) => {
                                const blocked = to === "confirmed" && confirmBlocked;
                                return (
                                  <option key={to} value={to} disabled={blocked}>
                                    {bc(`bk.status.${to}`)}
                                    {blocked ? ` · ${compactUsd(balanceMinor)}` : ""}
                                  </option>
                                );
                              })}
                            </select>
                          </label>
                        </section>

                        <section
                          aria-label={bc("adm.res.total")}
                          className="min-w-0 sm:col-span-2 xl:col-span-1"
                        >
                          <dl className="grid min-w-0 grid-cols-2 gap-4 border-s border-border ps-4">
                            <div className="min-w-0">
                              <dt className={labelCls}>{bc("adm.res.total")}</dt>
                              <dd className="mt-1.5 truncate text-base font-semibold tracking-tight tabular-nums">
                                <bdi dir="ltr">{compactUsd(r.price.totalMinor)}</bdi>
                              </dd>
                            </div>
                            <div
                              className={`min-w-0 ${r.status === "cancelled" ? "text-foreground/70" : balanceMinor > 0 ? "text-amber-800 dark:text-amber-200" : "text-emerald-800 dark:text-emerald-200"}`}
                            >
                              <dt className="text-[11px] font-semibold uppercase opacity-80 ltr:tracking-[0.14em]">
                                {bc("bk.review.balance")}
                              </dt>
                              <dd className="mt-1.5 truncate text-base font-semibold tracking-tight tabular-nums">
                                <bdi dir="ltr">
                                  {r.status === "cancelled" ? "—" : compactUsd(balanceMinor)}
                                </bdi>
                              </dd>
                            </div>
                          </dl>
                        </section>
                      </div>

                      <details className="group mt-4" onClick={(e) => e.stopPropagation()}>
                        <summary
                          data-booking-chip="details"
                          className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg px-1 py-1.5 text-sm font-medium leading-none text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden"
                        >
                          <ListChecks aria-hidden="true" className="size-4 shrink-0 text-copper" />
                          {bc("adm.res.detail")}
                          <ChevronDown
                            aria-hidden="true"
                            className="size-4 shrink-0 text-foreground/70 transition-transform group-open:rotate-180"
                          />
                          {(confirmBlocked || existingConfirmedBalance || offlineHold) && (
                            <span
                              aria-hidden
                              className="ms-0.5 size-1.5 rounded-full bg-amber-500"
                            />
                          )}
                        </summary>
                        <div className="mt-3 grid gap-x-6 gap-y-3 rounded-xl bg-secondary/40 px-4 py-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
                          {(r.guest.email || r.guest.phone) && (
                            <p className="min-w-0 break-words font-medium">
                              <bdi dir="ltr">{r.guest.email || r.guest.phone}</bdi>
                            </p>
                          )}
                          <p className="min-w-0 font-medium">
                            {o(
                              `src_${r.sourceChannel ?? (r.source === "staff" ? "other" : "website")}`,
                            )}
                            {r.externalReference && (
                              <>
                                {" · "}
                                <bdi dir="ltr" className="font-mono tabular-nums">
                                  {r.externalReference}
                                </bdi>
                              </>
                            )}
                          </p>
                          <p className="font-medium">
                            {bc("adm.res.paid")}:{" "}
                            <bdi dir="ltr" className="font-bold tabular-nums">
                              {compactUsd(finance.settledNet)}
                            </bdi>
                          </p>
                          {isDepositReservation(r) && (
                            <p className="font-medium">
                              {bc("bk.review.deposit")}
                              {r.ratePlanSnapshot.depositPercent
                                ? ` ${formatNumber(lang, r.ratePlanSnapshot.depositPercent)}%`
                                : ""}
                              {": "}
                              <bdi dir="ltr" className="font-bold tabular-nums">
                                {compactUsd(r.price.depositMinor)}
                              </bdi>
                              <span className="mt-0.5 block text-xs font-medium text-muted-foreground">
                                {bc(
                                  r.status === "cancelled"
                                    ? finance.settledNet >= r.price.depositMinor
                                      ? "adm.res.depositPaid"
                                      : "bk.status.cancelled"
                                    : finance.settledNet >= r.price.depositMinor
                                      ? "adm.res.depositPaid"
                                      : "adm.res.depositPending",
                                )}
                              </span>
                            </p>
                          )}
                          {roomLabels && (
                            <p className="min-w-0 break-words font-medium">{roomLabels}</p>
                          )}
                          {(confirmBlocked || existingConfirmedBalance) && (
                            <p
                              id={statusReasonId}
                              role={existingConfirmedBalance ? "alert" : "note"}
                              className="rounded-xl border border-amber-600/40 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold leading-5 text-amber-900 dark:text-amber-100 sm:col-span-2"
                            >
                              {existingConfirmedBalance
                                ? existingConfirmedMessage
                                : confirmBlockedMessage}
                            </p>
                          )}
                          {offlineHold && (
                            <p
                              role={offlineHoldEnded ? "alert" : "note"}
                              className="rounded-xl border border-amber-600/40 bg-amber-500/10 px-3 py-2.5 text-xs font-semibold leading-5 text-amber-900 dark:text-amber-100 sm:col-span-2"
                            >
                              {offlineHoldMessage}
                            </p>
                          )}
                        </div>
                      </details>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {pendingListStatus && (
            <ConfirmDialog
              message={`${bc(`bk.status.${pendingListStatus.to}`)} — ${pendingListStatus.reservation.reference}`}
              busy={statusBusyId === pendingListStatus.reservation.id}
              onCancel={() => setPendingListStatus(null)}
              onConfirm={() => {
                const pending = pendingListStatus;
                setPendingListStatus(null);
                void saveListStatus(pending.reservation, pending.to);
              }}
            />
          )}
        </>
      )}
      {paymentChoiceReservation && (
        <Modal
          title={`${o("paymentChoiceTitle")} — ${paymentChoiceReservation.reference}`}
          onClose={() => setPaymentChoice(null)}
        >
          <p className="text-sm leading-6 text-muted-foreground">{o("paymentChoiceHint")}</p>
          <div className="mt-4 rounded-xl bg-secondary/40 px-4 py-3.5 text-sm">
            <p className="font-semibold">
              <bdi>{paymentChoiceReservation.guest.name}</bdi>
            </p>
            <p className="mt-1 text-muted-foreground">
              {bc("bk.review.balance")}:{" "}
              <bdi className="font-bold tabular-nums text-foreground">
                {price(reservationFinance(data, paymentChoiceReservation).balanceMinor)}
              </bdi>
            </p>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              className="rounded-2xl border border-border bg-card p-5 text-start transition-colors hover:border-primary/60 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                setDetailPaymentMode("tab");
                setDetail(paymentChoiceReservation.id);
                setPaymentChoice(null);
              }}
            >
              <Link2 aria-hidden className="text-primary" />
              <span className="mt-3 block font-bold">{o("paymentChoiceTab")}</span>
              <span className="mt-1 block text-sm leading-6 text-muted-foreground">
                {o("paymentChoiceTabHint")}
              </span>
            </button>
            <button
              type="button"
              className="rounded-2xl border border-border bg-card p-5 text-start transition-colors hover:border-copper/60 hover:bg-copper/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => {
                setDetailPaymentMode("manual");
                setDetail(paymentChoiceReservation.id);
                setPaymentChoice(null);
              }}
            >
              <Wallet aria-hidden className="text-copper" />
              <span className="mt-3 block font-bold">{o("paymentChoiceManual")}</span>
              <span className="mt-1 block text-sm leading-6 text-muted-foreground">
                {o("paymentChoiceManualHint")}
              </span>
            </button>
          </div>
          <Button
            type="button"
            variant="ghost"
            className={flatBtnOutline + " mt-4 w-full"}
            onClick={() => {
              setDetailPaymentMode("full");
              setDetail(paymentChoiceReservation.id);
              setPaymentChoice(null);
            }}
          >
            {o("paymentChoiceDetails")}
          </Button>
        </Modal>
      )}
      {sel && (
        <ReservationDetail
          res={sel}
          paymentMode={detailPaymentMode}
          onClose={() => setDetail(null)}
          show={show}
        />
      )}
      {creating && (
        <ManualBookingModal
          initial={calendarPick ?? undefined}
          onClose={() => {
            setCreating(false);
            setCalendarPick(null);
          }}
          onCreated={(id) => {
            setCreating(false);
            setCalendarPick(null);
            setDetailPaymentMode("full");
            setDetail(id);
            show(o("created"));
          }}
        />
      )}
      <Toast message={msg} />
    </div>
  );
}

function ReservationDetail({
  res,
  paymentMode = "full",
  onClose,
  show,
}: {
  res: Reservation;
  paymentMode?: "full" | "tab" | "manual";
  onClose: () => void;
  show: (m: string) => void;
}) {
  const { price } = usePriceDisplay();
  const bc = useBc();
  const { lang } = useI18n();
  const { data, update } = useBooking();
  const cc = useCurrencyCopy();
  const role = useStaffRole();
  const dc = useDashboardCopy();
  const team = useTeam();
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  // Dirty-aware: a realtime refetch must not erase notes being typed.
  const [notes, setNotes, , markNotesClean] = useSyncedForm(res.notes, res.id);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [pendingStatus, setPendingStatus] = useState<ReservationStatus | null>(null);
  const [pendingArchive, setPendingArchive] = useState(false);
  const [pendingRefund, setPendingRefund] = useState(false);
  const o = useOpsCopy();
  const rc = useReservationCopy();
  const { refresh } = useBooking();
  const [newIn, setNewIn] = useState(res.checkIn);
  const [newOut, setNewOut] = useState(res.checkOut);
  const [preview, setPreview] = useState<{ old: number; next: number } | null>(null);
  const [rsError, setRsError] = useState("");
  const [tabPaymentLink, setTabPaymentLink] = useState(res.tabPaymentLinkUrl ?? "");
  const [tabLinkFeedback, setTabLinkFeedback] = useState<{
    id: number;
    kind: "success" | "error";
    message: string;
  } | null>(null);
  // Build-time gate: production builds must not render or ship this note.
  const showStagingTabLinkNote =
    import.meta.env.VITE_APP_ENV === "staging" ||
    import.meta.env.VITE_SITE_URL === "https://staging.siwapalace.com";
  const [tabReference, setTabReference] = useState("");
  const [tabAmount, setTabAmount] = useState("");
  const [tabChecks, setTabChecks] = useState([false, false, false, false]);
  const [tabError, setTabError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    setNewIn(res.checkIn);
    setNewOut(res.checkOut);
    setPreview(null);
    setRsError("");
    setTabLinkFeedback(null);
  }, [res.id, res.checkIn, res.checkOut]);
  useEffect(() => {
    if (!tabLinkFeedback) return;
    const timer = window.setTimeout(() => setTabLinkFeedback(null), 10_000);
    return () => window.clearTimeout(timer);
  }, [tabLinkFeedback]);
  useEffect(() => {
    if (paymentMode !== "tab") return;
    const timer = window.setTimeout(() => {
      document
        .getElementById("reservation-tab-payment")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [paymentMode, res.id]);
  const canReschedule = ["pending", "awaiting_payment", "confirmed"].includes(res.status);
  // Reschedule failures render below the controls, away from the
  // button that failed, so focus moves to the alert itself.
  const failReschedule = (text: string) => {
    setRsError(text);
    requestAnimationFrame(() => document.getElementById("reschedule-error")?.focus());
  };
  const runReschedule = async (confirm: boolean) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setRsError("");
    try {
      const r = await apiRescheduleAdminReservation(res.id, {
        checkIn: newIn,
        checkOut: newOut,
        confirm,
      });
      const total = (price: unknown) =>
        typeof price === "object" && price !== null && "totalMinor" in price
          ? Number((price as { totalMinor: unknown }).totalMinor) || 0
          : 0;
      if (!confirm) {
        if (!r.available) {
          setPreview(null);
          failReschedule(rc("sold_out"));
        } else setPreview({ old: total(r.oldPrice), next: total(r.newPrice) });
      } else {
        setPreview(null);
        await refresh();
        show(o("rescheduled"));
      }
    } catch (error) {
      failReschedule(
        localizedSaveError(error, lang, { context: "reschedule", fieldPath: "checkOut" }),
      );
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const cat = data.categories.find((c) => c.id === res.categoryId);
  const room = data.rooms.find((r) => r.id === res.roomId);
  const payments = data.payments.filter((p) => p.reservationId === res.id);
  const history = data.audit.filter((a) => a.reservationId === res.id);
  const financial = reservationFinance(data, res);
  const sourceChannel = res.sourceChannel ?? (res.source === "staff" ? "other" : "website");
  const confirmBlocked = confirmBlockedByBalance({
    source: res.source,
    payment: res.ratePlanSnapshot.payment,
    balanceMinor: financial.balanceMinor,
    totalMinor: res.price.totalMinor,
    depositMinor: res.price.depositMinor,
    paidMinor: financial.settledNet,
  });
  const confirmPayAtProperty =
    financial.balanceMinor > 0 &&
    canConfirmWithBalance(
      res.source,
      res.ratePlanSnapshot.payment,
      financial.settledNet,
      res.price.depositMinor,
    );
  const offlineHold = isOfflinePendingHold(res);
  const offlineHoldEnded =
    offlineHold && new Date(res.paymentDueAt as string).getTime() <= Date.now();
  const confirmBlockedMessage = o("confirmBlockedBalance").replace(
    "{amount}",
    price(
      confirmationDueMinor({
        source: res.source,
        payment: res.ratePlanSnapshot.payment,
        totalMinor: res.price.totalMinor,
        depositMinor: res.price.depositMinor,
        paidMinor: financial.settledNet,
      }),
    ),
  );
  const existingConfirmedBalance =
    res.status === "confirmed" &&
    financial.balanceMinor > 0 &&
    !canConfirmWithBalance(
      res.source,
      res.ratePlanSnapshot.payment,
      financial.settledNet,
      res.price.depositMinor,
    );
  const existingConfirmedMessage = o("confirmedBalanceWarning").replace(
    "{amount}",
    price(financial.balanceMinor),
  );
  const tabDueMinor = res.price.depositMinor > 0 ? res.price.depositMinor : res.price.totalMinor;
  const tabRemainingMinor = Math.max(0, tabDueMinor - financial.settledNet);
  const tabDescription =
    `Siwa Palace ${res.reference} ${cat ? pick(cat.name, "en") || cat.id : ""} ${res.checkIn} to ${res.checkOut}`.trim();
  const tabFields: Array<{ label: string; value: string; display: string }> = [
    { label: o("tabCustomerName"), value: res.guest.name, display: res.guest.name },
    { label: o("tabCustomerEmail"), value: res.guest.email, display: res.guest.email },
    {
      label: o("tabArrivalDate"),
      value: res.checkIn,
      display: formatDate(res.checkIn, lang),
    },
    { label: o("tabEndDate"), value: res.checkOut, display: formatDate(res.checkOut, lang) },
    { label: o("tabDescription"), value: tabDescription, display: tabDescription },
    {
      label: o("tabAmountDue"),
      value: (tabRemainingMinor / 100).toFixed(2),
      display: price(tabRemainingMinor),
    },
    { label: o("tabSiwaReference"), value: res.reference, display: res.reference },
    {
      label: o("tabPaymentDeadline"),
      value: res.paymentDueAt ? res.paymentDueAt.slice(0, 10) : o("tabDeadlineUnset"),
      display: res.paymentDueAt ? formatDateTime(lang, res.paymentDueAt) : o("tabDeadlineUnset"),
    },
  ];
  const tabBlockers = tabVerifyBlockers({
    status: res.status,
    paymentDueAt: res.paymentDueAt ?? null,
    reference: tabReference,
    amount: tabAmount,
    checks: tabChecks,
    busy,
  });
  const tabBlockerCopy: Record<TabVerifyBlocker, string> = {
    deadline: o("tabNeedDeadline"),
    reference: o("tabNeedReference"),
    amount: o("tabNeedAmount"),
    checks: o("tabNeedChecks"),
    busy: o("tabNeedBusy"),
  };
  const currentTabStep = tabCurrentStep({
    status: res.status,
    checks: tabChecks,
    verificationStarted: tabChecks.some(Boolean) || Boolean(tabReference.trim() || tabAmount),
  });
  const tabStepTitles = [
    o("tabStep1Title"),
    o("tabStep2Title"),
    o("tabStep3Title"),
    o("tabStep4Title"),
  ];
  const copyTabField = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      show(`${label} ${o("tabCopied")}`);
    } catch {
      const area = document.createElement("textarea");
      area.value = value;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
      show(`${label} ${o("tabCopied")}`);
    }
  };
  const copyAllTabFields = async () => {
    await copyTabField(
      o("tabTitle"),
      tabFields.map((field) => `${field.label}: ${field.value}`).join("\n"),
    );
  };
  const sendTabPaymentLink = async (resend = false) => {
    if (!tabPaymentLink.trim() || busyRef.current) {
      if (!tabPaymentLink.trim()) {
        setTabError(o("tabLinkError"));
        setTabLinkFeedback({ id: Date.now(), kind: "error", message: o("tabLinkError") });
      }
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setTabError("");
    setTabLinkFeedback(null);
    try {
      await apiSendTabPaymentLink(res.id, tabPaymentLink.trim(), resend);
      await refresh();
      setTabLinkFeedback({ id: Date.now(), kind: "success", message: o("tabLinkSent") });
    } catch {
      setTabError(o("tabLinkError"));
      setTabLinkFeedback({ id: Date.now(), kind: "error", message: o("tabLinkError") });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const verifyTabPayment = async (e: FormEvent) => {
    e.preventDefault();
    const amountMinor = Math.round(Number(tabAmount) * 100);
    const baseAmountMinor = amountMinor;
    const tabLocal: Record<string, string> = {};
    const tabField = (path: string) =>
      clientSaveError(lang, "invalid_tab_payment", path, "tab-payment").fieldErrors[path]!;
    if (!tabReference.trim()) tabLocal["tabReference"] = tabField("tabReference");
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      tabLocal["amountMinor"] = tabField("amountMinor");
    }
    if (!Number.isSafeInteger(baseAmountMinor) || baseAmountMinor <= 0) {
      tabLocal["baseAmountMinor"] = tabField("baseAmountMinor");
    }
    if (!tabChecks.every(Boolean)) {
      tabLocal["tabChecks"] = clientSaveError(
        lang,
        "invalid_tab_payment",
        "tabReference",
      ).fieldErrors["tabReference"]!;
    }
    if (tabBlockers.some((blocker) => blocker !== "busy")) {
      // The blockers box and the field errors already list each reason
      // once; a summary alert repeating them is duplicate noise.
      setFieldErrors((prev) => ({ ...prev, ...tabLocal }));
      setTabError("");
      return;
    }
    if (Object.keys(tabLocal).length) {
      setFieldErrors((prev) => ({ ...prev, ...tabLocal }));
      setTabError(Object.values(tabLocal)[0]!);
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setTabError("");
    try {
      await apiVerifyTabPayment(res.id, {
        tabReference: tabReference.trim(),
        amountMinor,
        currency: "USD",
        baseAmountMinor,
        exchangeRate: 1,
        note: `Tab Advance Booking verified for ${res.reference}`,
      });
      await refresh();
      show(o("tabVerified"));
    } catch (error) {
      const info = showSaveErrorToast(error, lang, { context: "tab-payment" });
      setFieldErrors((prev) => ({ ...prev, ...info.fieldErrors }));
      setTabError(info.message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const save = async (fn: (r: Reservation) => Reservation, message: string) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    const result = await update((d) => ({
      ...d,
      reservations: d.reservations.map((r) => (r.id === res.id ? fn(r) : r)),
    }));
    busyRef.current = false;
    setBusy(false);
    if (result.ok) show(message);
    else showSaveErrorToast(result.error, lang, { context: "reservation" });
    return result.ok;
  };
  const DANGEROUS: ReservationStatus[] = [
    "cancelled",
    "expired",
    "payment_failed",
    "refund_pending",
    "refunded",
  ];
  const setStatus = (to: ReservationStatus) => {
    if (!canTransition(res.status, to) || busyRef.current) return;
    if (to === "confirmed" && confirmBlocked) return;
    if (DANGEROUS.includes(to)) setPendingStatus(to);
    else void save((r) => ({ ...r, status: to }), bc(`bk.status.${to}`));
  };

  const payable = ["pending", "awaiting_payment", "payment_failed", "confirmed"].includes(
    res.status,
  );
  const recordPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!payable) {
      showSaveErrorToast(new Error("reservation_not_payable"), lang, {
        context: "payment",
        fieldPath: "status",
      });
      return;
    }
    const amountMinor = Math.round(Number(amount) * 100);
    const paymentLocal: Record<string, string> = {};
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      paymentLocal["amountMinor"] = clientSaveError(
        lang,
        "invalid_body",
        "amountMinor",
      ).fieldErrors["amountMinor"]!;
    }
    if (Object.keys(paymentLocal).length) {
      setFieldErrors((prev) => ({ ...prev, ...paymentLocal }));
      return;
    }
    const record: PaymentRecord = {
      id: crypto.randomUUID(),
      reservationId: res.id,
      kind: "payment",
      amountMinor,
      currency: "USD",
      baseAmountMinor: amountMinor,
      exchangeRate: 1,
      status: "succeeded",
      method,
      note: note.trim(),
      createdAt: new Date().toISOString(),
    };
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const result = await update((d) => ({ ...d, payments: [...d.payments, record] }));
    busyRef.current = false;
    setBusy(false);
    if (result.ok) {
      setAmount("");
      setNote("");
      setFieldErrors((prev) => ({ ...prev, amountMinor: "" }));
      show(dc("saved"));
    } else if (Object.keys(result.error.fieldErrors).length) {
      setFieldErrors((prev) => ({ ...prev, ...result.error.fieldErrors }));
    } else {
      showSaveErrorToast(result.error, lang, { context: "payment" });
    }
  };
  const recordRefund = async () => {
    const records = createRefundRecords(data, res.id);
    if (!records.length || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const result = await update((d) => ({
      ...d,
      payments: [...d.payments, ...records.map((r) => ({ ...r, id: crypto.randomUUID() }))],
    }));
    busyRef.current = false;
    setBusy(false);
    if (result.ok) show(dc("refund_completed"));
    else showSaveErrorToast(result.error, lang, { context: "refund" });
  };
  const archiveAllowed = role.isAdmin && canArchiveReservation(res, payments.length);
  const archiveBlockedByPayments =
    role.isAdmin &&
    !res.archivedAt &&
    payments.length > 0 &&
    ["cancelled", "expired", "payment_failed"].includes(res.status);
  const archiveReservation = async () => {
    if (busyRef.current || !archiveAllowed) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await apiArchiveAdminReservation(res.id);
      await refresh();
      show(o("reservationArchived"));
      onClose();
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "reservation" });
    } finally {
      busyRef.current = false;
      setBusy(false);
      setPendingArchive(false);
    }
  };
  const restoreReservation = async () => {
    if (busyRef.current || !role.isAdmin || !res.archivedAt) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await apiRestoreAdminReservation(res.id);
      await refresh();
      show(o("reservationRestored"));
      onClose();
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "reservation" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const staffName = (id: string | null | undefined) =>
    team.find((t) => t.id === id)?.label ?? (id ? id.slice(0, 8) : dc("unassigned"));

  if (paymentMode === "manual") {
    return (
      <Modal title={`${o("manualPaymentTitle")} — ${res.reference}`} onClose={onClose}>
        <p className="text-sm leading-6 text-muted-foreground">{o("manualPaymentHint")}</p>
        <dl className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border text-sm [&>div]:bg-card [&>div]:px-4 [&>div]:py-3.5">
          <div>
            <dt className={labelCls}>{bc("adm.res.guest")}</dt>
            <dd className="mt-1 font-semibold">
              <bdi>{res.guest.name}</bdi>
            </dd>
          </div>
          <div>
            <dt className={labelCls}>{bc("bk.review.balance")}</dt>
            <dd className="mt-1 font-bold tabular-nums">
              <bdi>{price(financial.balanceMinor)}</bdi>
            </dd>
          </div>
          <div>
            <dt className={labelCls}>{bc("adm.res.dates")}</dt>
            <dd className="mt-1 font-medium">
              <bdi>{formatDate(res.checkIn, lang)}</bdi> →{" "}
              <bdi>{formatDate(res.checkOut, lang)}</bdi>
            </dd>
          </div>
          <div>
            <dt className={labelCls}>{bc("adm.res.paid")}</dt>
            <dd className="mt-1 font-semibold tabular-nums">
              <bdi>{price(financial.settledNet)}</bdi>
            </dd>
          </div>
        </dl>
        {role.isAdmin ? (
          <form
            noValidate
            onSubmit={(e) => void recordPayment(e)}
            className="mt-4 grid gap-4 rounded-2xl border border-border bg-secondary/30 p-5 sm:grid-cols-3 sm:items-end"
          >
            <label className="text-sm font-medium">
              {dc("amount")} (USD)
              <input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                required
                disabled={!payable}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={(financial.balanceMinor / 100).toFixed(2)}
                className={flatInputCls + " mt-1"}
                aria-invalid={fieldErrors["amountMinor"] ? true : undefined}
                aria-describedby={
                  fieldErrors["amountMinor"] ? "manual-payment-amount-error" : undefined
                }
              />
              <FieldError id="manual-payment-amount-error" message={fieldErrors["amountMinor"]} />
            </label>
            <label className="text-sm font-medium">
              {o("paymentMethod")}
              <select
                value={method}
                disabled={!payable}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className={flatInputCls + " mt-1"}
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {dc(m)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              {dc("note")}
              <input
                value={note}
                disabled={!payable}
                maxLength={500}
                onChange={(e) => setNote(e.target.value)}
                className={flatInputCls + " mt-1"}
              />
            </label>
            {!payable && (
              <p role="alert" className="text-sm font-medium sm:col-span-3">
                {dc("paymentNotPayable")}
              </p>
            )}
            <Button
              type="submit"
              variant="ghost"
              disabled={busy || !payable}
              className={flatBtnPrimary + " min-h-11 sm:col-span-3"}
            >
              {dc("recordPayment")}
            </Button>
          </form>
        ) : (
          <p className="mt-4 rounded-xl bg-secondary/40 px-4 py-3.5 text-sm text-muted-foreground">
            {dc("adminOnly")}
          </p>
        )}
      </Modal>
    );
  }

  return (
    <Modal title={`${bc("adm.res.detail")} — ${res.reference}`} onClose={onClose}>
      <button
        type="button"
        onClick={() => window.print()}
        className="mb-4 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-bold print:hidden"
      >
        {lang === "ar" ? "طباعة" : "Print"}
      </button>
      <section
        aria-label={bc("adm.res.detail")}
        className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border text-sm [&>div]:bg-card [&>div]:px-4 [&>div]:py-3.5 lg:grid-cols-4"
      >
        <div>
          <p className={labelCls}>{bc("adm.res.filterStatus")}</p>
          <p className="mt-2">
            <Badge tone={statusTone(res.status)} dot>
              {bc(`bk.status.${res.status}`)}
            </Badge>
          </p>
        </div>
        <div>
          <p className={labelCls}>{o("source")}</p>
          <p className="mt-2 font-medium">
            {o(`src_${sourceChannel}`)}
            {res.externalReference ? (
              <bdi dir="ltr" className="ms-1.5 font-mono text-xs tabular-nums">
                {res.externalReference}
              </bdi>
            ) : null}
          </p>
        </div>
        <div>
          <p className={labelCls}>{bc("adm.res.paid")}</p>
          <p className="mt-2 font-semibold tabular-nums">
            <bdi className="tabular-nums">{price(financial.settledNet)}</bdi>
          </p>
        </div>
        <div>
          <p className={labelCls}>{dc("balance")}</p>
          <p
            className={`mt-2 font-semibold tabular-nums ${financial.balanceMinor > 0 ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300"}`}
          >
            {res.status === "cancelled" ? "—" : price(financial.balanceMinor)}
          </p>
        </div>
      </section>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 [&>div]:rounded-xl [&>div]:border [&>div]:border-border [&>div]:bg-card [&>div]:px-4 [&>div]:py-3.5 [&_dd]:mt-1.5 [&_dd]:font-medium">
        <div>
          <dt className={labelCls}>{bc("adm.res.guest")}</dt>
          <dd className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-5">
            <bdi>{res.guest.name}</bdi>
            <span aria-hidden>·</span>
            <bdi dir="ltr" className="break-all">
              {res.guest.email}
            </bdi>
            <span aria-hidden>·</span>
            <bdi dir="ltr" className="tabular-nums">
              {res.guest.phone}
            </bdi>
            <Button
              type="button"
              variant="ghost"
              className={flatBtnOutline + " min-h-8 px-2 py-1 text-xs"}
              onClick={() =>
                void copyTabField(
                  o("tabCustomerEmail"),
                  `${res.guest.name}\n${res.guest.email}\n${res.guest.phone}`,
                )
              }
            >
              <Copy size={13} /> {o("tabCopy")}
            </Button>
          </dd>
        </div>
        <div>
          <dt className={labelCls}>{bc("adm.res.dates")}</dt>
          <dd className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-5">
            <bdi className="whitespace-nowrap tabular-nums">{formatDate(res.checkIn, lang)}</bdi>
            <span aria-hidden className="inline-block rtl:rotate-180">
              →
            </span>
            <bdi className="whitespace-nowrap tabular-nums">{formatDate(res.checkOut, lang)}</bdi>
            <span>({bookingCount(lang, res.nights, "bk.results.nights")})</span>
          </dd>
        </div>
        <div>
          <dt className={labelCls}>{bc("bk.review.room")}</dt>
          <dd>
            {cat ? pickAdminName(cat.name, lang, dc("roomTypes")) : "—"} ×{" "}
            {formatNumber(lang, res.rooms)} ·{" "}
            {bookingCount(lang, res.adults + res.children, "bk.search.guests")}
          </dd>
        </div>
        <div>
          <dt className={labelCls}>{bc("bk.exactRoom.label")}</dt>
          <dd>
            {res.roomLabels?.length ? res.roomLabels.join(", ") : room ? room.label : "—"}{" "}
            <span className="text-xs text-muted-foreground">({bc("bk.exactRoom.note")})</span>
          </dd>
        </div>
        {(res.commissionMinor ?? 0) > 0 && (
          <div>
            <dt className={labelCls}>{o("commission")}</dt>
            <dd>
              <bdi className="tabular-nums">{price(res.commissionMinor ?? 0)}</bdi>
              {" · "}
              <bdi className="tabular-nums">
                {price(Math.max(0, res.price.totalMinor - (res.commissionMinor ?? 0)))}
              </bdi>
            </dd>
          </div>
        )}
        <div>
          <dt className={labelCls}>{bc("adm.res.total")}</dt>
          <dd>
            <bdi className="tabular-nums">{price(res.price.totalMinor)}</bdi>
          </dd>
        </div>
        <div>
          <dt className={labelCls}>{dc("refunds")}</dt>
          <dd>
            <bdi className="tabular-nums">{price(financial.refunded)}</bdi>
          </dd>
        </div>
        {res.guest.requests && (
          <div className="sm:col-span-2">
            <dt className={labelCls}>{bc("bk.details.requests")}</dt>
            <dd className="flex flex-wrap items-start gap-2">
              <span className="min-w-0 flex-1 whitespace-pre-wrap">{res.guest.requests}</span>
              <Button
                type="button"
                variant="ghost"
                className={flatBtnOutline + " min-h-8 px-2 py-1 text-xs"}
                onClick={() => void copyTabField(bc("bk.details.requests"), res.guest.requests)}
              >
                <Copy size={13} /> {o("tabCopy")}
              </Button>
            </dd>
          </div>
        )}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{cc("base")}</p>
      <BookingMessagePanel
        reservationId={res.id}
        guestName={res.guest.name}
        lang={lang}
        canWrite={role.canWrite}
      />
      <p className="mt-3 rounded-xl bg-secondary/40 px-4 py-3.5 text-sm leading-6 text-muted-foreground">
        {role.isAdmin ? o("customerDataAdminException") : o("customerDataReadOnly")}
      </p>
      {res.archivedAt ? (
        <div
          role="status"
          className="mt-3 rounded-xl bg-secondary/40 px-4 py-3.5 text-sm leading-6"
        >
          <p>
            {o("archivedReservations")} ·{" "}
            <bdi className="tabular-nums">{formatDateTime(lang, res.archivedAt)}</bdi>
          </p>
          {role.isAdmin && (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => void restoreReservation()}
              className={flatBtnOutline + " mt-2 min-h-11"}
            >
              {o("restoreReservation")}
            </Button>
          )}
        </div>
      ) : archiveAllowed ? (
        <div className="mt-3 rounded-xl border border-border px-4 py-3.5">
          <p className="text-sm leading-6 text-muted-foreground">{o("archiveReservationHint")}</p>
          <Button
            type="button"
            variant="ghost"
            disabled={busy}
            onClick={() => setPendingArchive(true)}
            className={flatBtnOutline + " mt-2 min-h-11"}
          >
            {o("archiveReservation")}
          </Button>
        </div>
      ) : archiveBlockedByPayments ? (
        <p role="note" className="mt-3 rounded-xl bg-secondary/40 px-4 py-3.5 text-sm leading-6">
          {o("archiveBlockedPayments")}
        </p>
      ) : null}

      {role.canWrite && (
        <section className="mt-5 rounded-2xl border border-border bg-secondary/30 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={labelCls}>{bc("adm.res.transition")}:</span>
            {TRANSITIONS[res.status].map((to) => {
              const blocked = to === "confirmed" && confirmBlocked;
              return (
                <Button
                  variant="ghost"
                  key={to}
                  disabled={busy || blocked}
                  aria-describedby={blocked ? "confirm-blocked-balance" : undefined}
                  title={blocked ? confirmBlockedMessage : undefined}
                  onClick={() => setStatus(to)}
                  className={flatBtnOutline}
                >
                  {bc(`bk.status.${to}`)}
                </Button>
              );
            })}
            {TRANSITIONS[res.status].length === 0 && (
              <span className="text-xs text-muted-foreground">—</span>
            )}
          </div>
          {confirmBlocked && TRANSITIONS[res.status].includes("confirmed") && (
            <p
              id="confirm-blocked-balance"
              role="alert"
              className="mt-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium leading-6 text-amber-800 dark:text-amber-200"
            >
              {confirmBlockedMessage}
            </p>
          )}
          {confirmPayAtProperty && TRANSITIONS[res.status].includes("confirmed") && (
            <p
              role="status"
              className="mt-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-medium leading-6 text-emerald-800 dark:text-emerald-200"
            >
              {o("confirmPayAtPropertyBalance").replace("{amount}", price(financial.balanceMinor))}
            </p>
          )}
          {offlineHold && (
            <p
              role={offlineHoldEnded ? "alert" : "status"}
              className="mt-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium leading-6 text-amber-800 dark:text-amber-200"
            >
              {o(offlineHoldEnded ? "offlineHoldEnded" : "offlineHoldUntil").replace(
                "{time}",
                formatDateTime(lang, res.paymentDueAt as string),
              )}
            </p>
          )}
          {existingConfirmedBalance && (
            <p
              role="alert"
              className="mt-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium leading-6 text-amber-800 dark:text-amber-200"
            >
              {existingConfirmedMessage}
            </p>
          )}
        </section>
      )}

      {role.canWrite && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm">
            {dc("assignee")}
            <select
              value={res.assignedTo ?? ""}
              disabled={busy}
              onChange={(e) =>
                void save((r) => ({ ...r, assignedTo: e.target.value || null }), dc("saved"))
              }
              className={flatInputCls + " mt-1 w-auto"}
            >
              <option value="">{dc("unassigned")}</option>
              {team.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
              {res.assignedTo && !team.some((t) => t.id === res.assignedTo) && (
                <option value={res.assignedTo}>{staffName(res.assignedTo)}</option>
              )}
            </select>
          </label>
        </div>
      )}

      {canReschedule && role.isAdmin && (
        <div className="mt-5 rounded-2xl border border-border p-4 sm:p-5">
          <h3 className={labelCls}>{o("changeDates")}</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="text-sm">
              {o("checkIn")}
              <input
                type="date"
                lang="ar-EG"
                value={newIn}
                onChange={(e) => {
                  setNewIn(e.target.value);
                  setPreview(null);
                }}
                dir="ltr"
                className={flatInputCls + " mt-1 text-left tabular-nums"}
              />
            </label>
            <label className="text-sm">
              {o("checkOut")}
              <input
                type="date"
                lang="ar-EG"
                value={newOut}
                min={newIn}
                onChange={(e) => {
                  setNewOut(e.target.value);
                  setPreview(null);
                }}
                dir="ltr"
                className={flatInputCls + " mt-1 text-left tabular-nums"}
              />
            </label>
            <Button
              variant="ghost"
              disabled={
                busy || !newIn || !newOut || (newIn === res.checkIn && newOut === res.checkOut)
              }
              onClick={() => void runReschedule(false)}
              className={flatBtnOutline}
            >
              {o("preview")}
            </Button>
          </div>
          {preview && (
            <div className="mt-2 text-sm">
              <p>
                {o("oldTotal")}: <bdi className="tabular-nums">{price(preview.old)}</bdi>{" "}
                <span aria-hidden className="inline-block rtl:rotate-180">
                  →
                </span>{" "}
                {o("newTotal")}:{" "}
                <strong>
                  <bdi className="tabular-nums">{price(preview.next)}</bdi>
                </strong>
              </p>
              <p className="text-xs text-muted-foreground">{o("paymentsKept")}</p>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => void runReschedule(true)}
                className={flatBtnPrimary + " mt-2"}
              >
                {o("confirmChange")}
              </Button>
            </div>
          )}
          {rsError && (
            <p
              id="reschedule-error"
              tabIndex={-1}
              role="alert"
              className="mt-2 text-sm text-destructive outline-none"
            >
              {rsError}
            </p>
          )}
        </div>
      )}

      {role.canWrite && ["pending", "awaiting_payment", "payment_failed"].includes(res.status) && (
        <section
          id="reservation-tab-payment"
          className="mt-5 scroll-mt-4 rounded-2xl border border-border bg-secondary/30 p-4 sm:p-5"
          aria-label={o("tabTitle")}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold">{o("tabTitle")}</h3>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="rounded-full bg-primary px-3 py-1.5 font-semibold text-primary-foreground tabular-nums">
                {o("tabAmountDue")}: <bdi>{price(tabRemainingMinor)}</bdi>
              </span>
            </div>
          </div>
          <div className="mt-3">
            <label className="block text-base font-semibold" htmlFor="tab-payment-link">
              {o("tabLinkLabel")}
            </label>
            <input
              id="tab-payment-link"
              type="url"
              inputMode="url"
              autoComplete="off"
              dir="ltr"
              maxLength={2048}
              value={tabPaymentLink}
              aria-describedby={
                [
                  showStagingTabLinkNote ? "staging-tab-link-note" : null,
                  tabLinkFeedback ? "tab-payment-link-feedback" : null,
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              onChange={(e) => {
                setTabPaymentLink(e.target.value);
                setTabLinkFeedback(null);
              }}
              placeholder="https://book.tab.travel/..."
              className={flatInputCls + " mt-3 min-h-12 text-left text-base"}
            />
            {tabLinkFeedback && (
              <div
                id="tab-payment-link-feedback"
                role={tabLinkFeedback.kind === "success" ? "status" : "alert"}
                aria-live={tabLinkFeedback.kind === "success" ? "polite" : "assertive"}
                className={`mt-2 flex items-start justify-between gap-3 rounded-xl border p-3 text-sm font-semibold leading-6 ${
                  tabLinkFeedback.kind === "success"
                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                    : "border-destructive/50 bg-destructive/10 text-destructive"
                }`}
              >
                <span className="flex min-w-0 items-start gap-2">
                  {tabLinkFeedback.kind === "success" && (
                    <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden />
                  )}
                  <span>
                    {tabLinkFeedback.message}
                    {tabLinkFeedback.kind === "success" && (
                      <>
                        {" "}
                        <bdi className="tabular-nums">{res.reference}</bdi>
                      </>
                    )}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setTabLinkFeedback(null)}
                  aria-label={lang === "ar" ? "إغلاق الرسالة" : "Dismiss message"}
                  className="shrink-0 rounded-md p-1 outline-none transition hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X size={16} aria-hidden />
                </button>
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="ghost"
                disabled={busy || !tabPaymentLink.trim()}
                className={flatBtnPrimary + " min-h-12"}
                onClick={() => void sendTabPaymentLink(false)}
              >
                <BellRing size={16} /> {o("tabLinkSend")}
              </Button>
              {res.tabPaymentLinkUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy || !tabPaymentLink.trim()}
                  className={flatBtnOutline + " min-h-12"}
                  onClick={() => void sendTabPaymentLink(true)}
                >
                  {o("tabLinkResend")}
                </Button>
              )}
            </div>
          </div>
          <details className="mt-3">
            <summary className="cursor-pointer text-sm font-medium">{o("tabStep2Title")}</summary>
            <div className="mt-3 grid gap-3">
              <div className="flex flex-wrap gap-2 text-sm">
                <span className="rounded-full border bg-background px-3 py-1.5 font-medium tabular-nums">
                  {o("tabPaymentDeadline")}:{" "}
                  <bdi>
                    {res.paymentDueAt
                      ? formatDateTime(lang, res.paymentDueAt)
                      : o("tabDeadlineUnset")}
                  </bdi>
                </span>
                <span className="rounded-full border bg-background px-3 py-1.5 font-medium">
                  {bc(`bk.status.${res.status}`)}
                </span>
              </div>
              <details className="mt-2 text-sm text-muted-foreground">
                <summary className="cursor-pointer font-medium">{o("tabStep2Title")}</summary>
                <p className="mt-1 max-w-2xl leading-6">{o("tabHint")}</p>
              </details>

              <details className="mt-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {tabStepTitles[currentTabStep - 1]}
                </summary>
                <ol className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  {tabStepTitles.map((title, index) => {
                    const step = index + 1;
                    const state =
                      step < currentTabStep
                        ? o("tabCompletedStep")
                        : step === currentTabStep
                          ? o("tabCurrentStep")
                          : o("tabUpcomingStep");
                    return (
                      <li
                        key={title}
                        aria-current={step === currentTabStep ? "step" : undefined}
                        className={`flex items-center gap-2 rounded-xl border p-2 text-sm ${
                          step === currentTabStep
                            ? "border-primary bg-primary/10 font-semibold"
                            : step < currentTabStep
                              ? "bg-background text-muted-foreground"
                              : "bg-background/60 text-muted-foreground"
                        }`}
                      >
                        <span
                          aria-hidden
                          className="flex size-7 shrink-0 items-center justify-center rounded-full border bg-background text-xs font-bold tabular-nums"
                        >
                          {step < currentTabStep ? <CheckCircle2 size={16} /> : step}
                        </span>
                        <span className="min-w-0">
                          <span className="block leading-5">{title}</span>
                          <span className="block text-xs font-normal">{state}</span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </details>

              <section className="rounded-xl border bg-background p-3">
                <h4 className="text-sm font-semibold">1. {o("tabStep1Title")}</h4>
                <details className="mt-1 text-sm text-muted-foreground">
                  <summary className="cursor-pointer">{o("tabPaymentDeadline")}</summary>
                  <p className="mt-1 leading-6">
                    {res.status === "awaiting_payment" && res.paymentDueAt
                      ? o("tabStep1Done")
                      : o("tabStep1Body")}
                  </p>
                </details>
                {res.status !== "awaiting_payment" && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy || !canTransition(res.status, "awaiting_payment")}
                    onClick={() => setStatus("awaiting_payment")}
                    className={flatBtnPrimary + " mt-2 min-h-11"}
                  >
                    {o("tabStartDeadline")}
                  </Button>
                )}
              </section>
              <section className="rounded-xl border bg-background p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-semibold">2. {o("tabStep2Title")}</h4>
                    <details className="mt-1 text-sm text-muted-foreground">
                      <summary className="cursor-pointer">{o("tabCopyAll")}</summary>
                      <p className="mt-1 max-w-3xl leading-6">{o("tabStep2Body")}</p>
                      <p className="mt-1 font-medium text-destructive">{o("tabCurrencyWarning")}</p>
                    </details>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    className={flatBtnOutline + " min-h-11 shrink-0"}
                    onClick={() => void copyAllTabFields()}
                  >
                    <Copy size={15} /> {o("tabCopyAll")}
                  </Button>
                </div>
                <details className="mt-1 text-sm text-muted-foreground">
                  <summary className="cursor-pointer">{o("tabLinkLabel")}</summary>
                  <p className="mt-1 leading-6">{o("tabLinkHint")}</p>
                </details>
                {showStagingTabLinkNote && (
                  <div
                    id="staging-tab-link-note"
                    className="mt-2 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-sm leading-6 text-amber-950 dark:text-amber-100"
                  >
                    <p className="font-semibold">Staging note: why Tab link sending is rejected</p>
                    <p className="mt-1">
                      Template:{" "}
                      <code dir="ltr" className="break-all font-semibold">
                        https://book.tab.travel/&lt;advance-booking-link&gt;
                      </code>
                    </p>
                    <ul className="mt-1 list-disc space-y-1 ps-5">
                      <li>
                        الصق لينك Advance Booking الكامل من Tab. أي <code>http</code> أو دومين تاني
                        أو لينك مختصر أو <code>test</code> أو لينك داشبورد Tab هيترفض.
                      </li>
                      <li>
                        مش لازم Gmail. أي إيميل ينفع، بس العميل لازم يكون عنده حساب Siwa Palace موثق
                        والحجز مربوط بنفس الحساب. الحجز اليدوي أو غير الموثق أو
                        <code> example.invalid </code>
                        هيترفض.
                      </li>
                      <li>
                        الحجز لازم يكون Pending أو Awaiting Payment أو Payment Failed ومهلة الدفع
                        لسه شغالة. Confirmed أو Cancelled أو Expired أو مهلة خلصت يعني رفض.
                      </li>
                      <li>
                        اتأكد بنفسك إن مبلغ لينك Tab بالدولار مطابق للمستحق الآن، لأن النظام ما
                        يقدرش يتحقق من مبلغ Tab تلقائيا.
                      </li>
                    </ul>
                  </div>
                )}
                {res.tabPaymentLinkSentAt && (
                  <div className="mt-3 space-y-1 text-sm" role="status">
                    <p className="text-xs text-muted-foreground">
                      {o("tabLinkLastSent")}:{" "}
                      <bdi className="tabular-nums">
                        {formatDateTime(lang, res.tabPaymentLinkSentAt)}
                      </bdi>
                    </p>
                    <p
                      className={
                        res.tabPaymentLinkEmailDeliveredAt
                          ? "font-medium text-emerald-700 dark:text-emerald-300"
                          : res.tabPaymentLinkEmailDeliveryFailedAt
                            ? "font-medium text-destructive"
                            : "text-muted-foreground"
                      }
                    >
                      {res.tabPaymentLinkEmailDeliveredAt
                        ? `${lang === "ar" ? "وصل لإيميل العميل" : "Delivered to customer email"} · ${formatDateTime(lang, res.tabPaymentLinkEmailDeliveredAt)}`
                        : res.tabPaymentLinkEmailDeliveryFailedAt
                          ? lang === "ar"
                            ? "إيميل العميل ما استلمش اللينك"
                            : "Customer email delivery failed"
                          : lang === "ar"
                            ? "مستني تأكيد وصول الإيميل"
                            : "Waiting for email delivery confirmation"}
                    </p>
                    <p
                      className={
                        res.tabPaymentLinkAccountSeenAt
                          ? "font-medium text-emerald-700 dark:text-emerald-300"
                          : "text-muted-foreground"
                      }
                    >
                      {res.tabPaymentLinkAccountSeenAt
                        ? `${lang === "ar" ? "العميل شافه في حسابه" : "Customer saw it in their account"} · ${formatDateTime(lang, res.tabPaymentLinkAccountSeenAt)}`
                        : lang === "ar"
                          ? "العميل لسه ما شافهوش في حسابه"
                          : "Customer has not seen it in their account yet"}
                    </p>
                  </div>
                )}
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {tabFields.map((field) => (
                    <div
                      key={field.label}
                      className="flex items-start justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-3"
                    >
                      <span className="min-w-0 text-sm">
                        <span className="block text-xs text-muted-foreground">{field.label}</span>
                        <span className="mt-0.5 block break-words font-medium leading-5">
                          <bdi>{field.display}</bdi>
                        </span>
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        className={flatBtnOutline + " min-h-10 shrink-0"}
                        onClick={() => void copyTabField(field.label, field.value)}
                        aria-label={`${o("tabCopy")} ${field.label}`}
                      >
                        <Copy size={14} /> {o("tabCopy")}
                      </Button>
                    </div>
                  ))}
                </div>
              </section>

              <details className="rounded-xl border bg-background p-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  3. {o("tabStep3Title")}
                </summary>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
                    {o("tabStep3Body")}
                  </p>
                  <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold tabular-nums">
                    {formatNumber(lang, tabChecks.filter(Boolean).length)} /{" "}
                    {formatNumber(lang, tabChecks.length)} {o("tabChecksDone")}
                  </span>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {[
                    o("tabCheckPaid"),
                    o("tabCheckGuestDates"),
                    o("tabCheckAmount"),
                    o("tabCheckDescription"),
                  ].map((label, index) => (
                    <label
                      key={label}
                      className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm leading-5 ${
                        tabChecks[index] ? "border-primary bg-primary/10" : ""
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="size-5 shrink-0"
                        checked={tabChecks[index]}
                        onChange={(e) =>
                          setTabChecks((checks) =>
                            checks.map((checked, i) => (i === index ? e.target.checked : checked)),
                          )
                        }
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </details>

              <section className="rounded-xl border bg-background p-3">
                <h4 className="text-sm font-semibold">4. {o("tabStep4Title")}</h4>
                <details className="mt-1 text-sm text-muted-foreground">
                  <summary className="cursor-pointer font-medium">
                    {o("tabWhatHappensTitle")}
                  </summary>
                  <p className="mt-1 leading-6">{o("tabStep4Body")}</p>
                  <p className="mt-1 leading-6">{o("tabWhatHappensBody")}</p>
                </details>
                {role.isAdmin ? (
                  <form
                    noValidate
                    onSubmit={(e) => void verifyTabPayment(e)}
                    className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
                  >
                    <label className="text-sm">
                      {o("tabReference")}
                      <input
                        required
                        maxLength={128}
                        dir="ltr"
                        autoComplete="off"
                        value={tabReference}
                        onChange={(e) => setTabReference(e.target.value)}
                        className={flatInputCls + " mt-1 text-left"}
                        aria-invalid={fieldErrors["tabReference"] ? true : undefined}
                        aria-describedby={
                          fieldErrors["tabReference"] ? "tab-reference-error" : undefined
                        }
                      />
                      <FieldError id="tab-reference-error" message={fieldErrors["tabReference"]} />
                      <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                        {o("tabReferenceHint")}
                      </span>
                    </label>
                    <label className="text-sm">
                      {o("tabAmount")}
                      <input
                        required
                        type="number"
                        min="0.01"
                        step="0.01"
                        inputMode="decimal"
                        dir="ltr"
                        placeholder="0.00"
                        value={tabAmount}
                        onChange={(e) => setTabAmount(e.target.value)}
                        className={flatInputCls + " mt-1 text-left tabular-nums"}
                        aria-invalid={fieldErrors["amountMinor"] ? true : undefined}
                        aria-describedby={
                          fieldErrors["amountMinor"] ? "tab-amount-error" : undefined
                        }
                      />
                      <FieldError id="tab-amount-error" message={fieldErrors["amountMinor"]} />
                      <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                        {o("tabAmountHint")}
                      </span>
                    </label>
                    <div
                      id="tab-verify-reasons"
                      className={`rounded-xl border p-3 text-sm leading-6 sm:col-span-2 xl:col-span-4 ${
                        tabBlockers.length
                          ? "border-destructive/40 bg-destructive/10"
                          : "border-primary/40 bg-primary/10"
                      }`}
                      aria-live="polite"
                    >
                      {tabBlockers.length ? (
                        <>
                          <p className="font-semibold">{o("tabVerifyBlockedTitle")}</p>
                          <ul className="mt-1 list-disc space-y-0.5 ps-5">
                            {tabBlockers.map((blocker) => (
                              <li key={blocker}>{tabBlockerCopy[blocker]}</li>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <p className="font-semibold">{o("tabVerifyReady")}</p>
                      )}
                    </div>
                    <Button
                      type="submit"
                      variant="ghost"
                      disabled={tabBlockers.length > 0}
                      aria-describedby="tab-verify-reasons"
                      className={flatBtnPrimary + " min-h-12 sm:col-span-2 xl:col-span-4"}
                    >
                      {o("tabVerify")}
                    </Button>
                    {tabError && (
                      <p
                        role="alert"
                        className="text-sm text-destructive sm:col-span-2 xl:col-span-4"
                      >
                        {tabError}
                      </p>
                    )}
                  </form>
                ) : (
                  <p className="mt-3 rounded-xl border p-3 text-sm leading-6 text-muted-foreground">
                    {o("tabStaffNote")}
                  </p>
                )}
              </section>
            </div>
          </details>
        </section>
      )}

      <label className={`${labelCls} mt-6 block`} htmlFor="res-notes">
        {dc("internalNotes")}
      </label>
      <textarea
        id="res-notes"
        rows={3}
        maxLength={4000}
        value={notes}
        readOnly={!role.canWrite}
        onChange={(e) => setNotes(e.target.value)}
        className={flatInputCls}
      />
      {role.canWrite && (
        <Button
          variant="ghost"
          disabled={busy || notes === res.notes}
          onClick={() =>
            void save((r) => ({ ...r, notes }), dc("saved")).then((ok) => ok && markNotesClean())
          }
          className={flatBtnOutline + " mt-2"}
        >
          {dc("saveNotes")}
        </Button>
      )}

      <h3 className={`${labelCls} mt-7`}>{bc("bk.manage.payments")}</h3>
      {payments.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">{bc("bk.manage.none")}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border text-sm">
          {payments.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2.5">
              <span>
                {dc(p.kind)} · {dc(paymentStatusKey(p.status))} · {dc(p.method)}
                {p.externalReference ? ` · ${p.externalReference}` : ""}
                {p.note ? ` · ${p.note}` : ""}
              </span>
              <span>
                <bdi className="tabular-nums">{formatMinor(p.amountMinor, lang, "USD")}</bdi>
              </span>
            </li>
          ))}
        </ul>
      )}
      {role.isAdmin ? (
        <form
          noValidate
          onSubmit={(e) => void recordPayment(e)}
          className="mt-4 grid gap-4 rounded-2xl border border-border bg-secondary/30 p-4 sm:grid-cols-4 sm:items-end sm:p-5"
        >
          {payable && (
            <>
              <label className="text-sm">
                {dc("amount")} (USD)
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  inputMode="decimal"
                  required
                  disabled={!payable}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={(financial.balanceMinor / 100).toFixed(2)}
                  className={flatInputCls + " mt-1"}
                  aria-invalid={fieldErrors["amountMinor"] ? true : undefined}
                  aria-describedby={fieldErrors["amountMinor"] ? "payment-amount-error" : undefined}
                />
                <FieldError id="payment-amount-error" message={fieldErrors["amountMinor"]} />
              </label>
              <label className="text-sm">
                {dc("method")}
                <select
                  value={method}
                  disabled={!payable}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  className={flatInputCls + " mt-1"}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {dc(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                {dc("note")}
                <input
                  value={note}
                  disabled={!payable}
                  maxLength={500}
                  onChange={(e) => setNote(e.target.value)}
                  className={flatInputCls + " mt-1"}
                />
              </label>
            </>
          )}
          {!payable && (
            <p role="alert" className="text-sm font-medium text-foreground sm:col-span-4">
              {dc("paymentNotPayable")}
            </p>
          )}
          <div className="flex flex-wrap gap-2 sm:col-span-4">
            {payable && (
              <Button type="submit" variant="ghost" disabled={busy} className={btnPrimary}>
                {dc("recordPayment")}
              </Button>
            )}
            {financial.refundAvailable > 0 && financial.pendingRefund === 0 && (
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => setPendingRefund(true)}
                className={flatBtnOutline}
              >
                {dc("recordRefund")}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <p className="mt-2 text-xs text-muted-foreground">{dc("adminOnly")}</p>
      )}

      <h3 className={`${labelCls} mt-7`}>{dc("history")}</h3>
      <ul className="mt-2 divide-y divide-border text-xs text-muted-foreground">
        {history.map((h) => (
          <li key={h.id} className="flex justify-between gap-3 py-2">
            <span>
              {h.action.startsWith("status_")
                ? bc(`bk.status.${h.action.slice(7)}`)
                : activityLabel(dc, h.action)}{" "}
              · {h.actor ? staffName(h.actor) : dc("guest")}
              {h.action === "rescheduled" && h.data ? ` · ${describeReschedule(h.data, lang)}` : ""}
            </span>
            <bdi className="shrink-0 tabular-nums">{formatDateTime(lang, h.at)}</bdi>
          </li>
        ))}
      </ul>
      {pendingStatus && (
        <ConfirmDialog
          message={`${bc(`bk.status.${pendingStatus}`)} — ${res.reference}`}
          busy={busy}
          onCancel={() => setPendingStatus(null)}
          onConfirm={() => {
            const to = pendingStatus;
            void save((r) => ({ ...r, status: to }), bc(`bk.status.${to}`)).then(() =>
              setPendingStatus(null),
            );
          }}
        />
      )}
      {pendingArchive && (
        <ConfirmDialog
          message={`${o("archiveReservationConfirm")} — ${res.reference}`}
          busy={busy}
          onCancel={() => setPendingArchive(false)}
          onConfirm={() => void archiveReservation()}
        />
      )}
      {pendingRefund && (
        <ConfirmDialog
          message={`${dc("recordRefund")} — ${res.reference}`}
          busy={busy}
          onCancel={() => setPendingRefund(false)}
          onConfirm={() => void recordRefund().then(() => setPendingRefund(false))}
        />
      )}
    </Modal>
  );
}

function describeReschedule(data: Record<string, unknown>, lang: string) {
  const o = data["old"] as { check_in?: string; check_out?: string } | undefined;
  const n = data["new"] as { check_in?: string; check_out?: string } | undefined;
  const f = (d?: string) => (d ? formatDate(d, lang as never) : "—");
  return `${f(o?.check_in)}–${f(o?.check_out)} → ${f(n?.check_in)}–${f(n?.check_out)}`;
}

/** Staff members the current user may see (admins see the whole team, staff see themselves). */
function useTeam() {
  const q = useQuery({
    queryKey: ["team"],
    staleTime: 60_000,
    queryFn: async () => {
      // /admin/users is admin-only; staff simply see no assignee list.
      const users = await apiListUsers().catch(() => []);
      const team = users.filter((u) => u.roles.length > 0);
      const labels = team.map((u) => (u.name || u.email).trim().toLocaleLowerCase());
      const seen = new Set<string>();
      return team.flatMap((u, index) => {
        if (seen.has(u.id)) return [];
        seen.add(u.id);
        const label = u.name || u.email;
        const duplicateLabel = labels.filter((candidate) => candidate === labels[index]).length > 1;
        return [{ id: u.id, label: duplicateLabel && u.name ? `${label} · ${u.email}` : label }];
      });
    },
  });
  return q.data ?? [];
}
