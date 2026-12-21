import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type FormEvent,
  type ReactNode,
} from "react";
import { BadgeCheck, CalendarDays, PiggyBank, Search, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inputCls, Toast, useToast } from "@/components/admin/AdminUI";
import { Badge, statusTone } from "@/components/admin/DashboardUI";
import { apiCollectDepositBalance } from "@/lib/api/contracts";
import { useBooking } from "@/lib/booking/db";
import { isDepositBalanceReservation } from "@/lib/booking/engine";
import { reservationFinance } from "@/lib/booking/finance";
import { formatMinor, useBc } from "@/lib/booking/copy";
import { PAYMENT_METHODS, type PaymentMethod, type Reservation } from "@/lib/booking/types";
import { formatDate } from "@/lib/currency";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { pickAdminName, useI18n } from "@/lib/i18n";
import { formatNumber } from "@/lib/locales";
import { showSaveErrorToast } from "@/lib/save-errors";
import { useStaffRole } from "@/lib/backend/roles";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { reservationSheet } from "@/lib/admin-export-sheets";

export const Route = createFileRoute("/_authenticated/admin/deposits")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Deposits — Siwa Palace owner workspace" },
      {
        name: "description",
        content: "Guests who paid a deposit and still have a balance to collect.",
      },
      { property: "og:title", content: "Deposits — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Guests who paid a deposit and still have a balance to collect.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DepositsPage,
});

/**
 * Flat premium surfaces: hierarchy from spacing, typography and hairline
 * borders only. No shadows, no gradients on this page.
 */
const labelCls = "text-[11px] font-semibold uppercase text-muted-foreground ltr:tracking-[0.14em]";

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
}: {
  icon: ComponentType<{ size?: number; className?: string }>;
  title: ReactNode;
  hint?: ReactNode;
}) {
  return (
    <div className="grid place-items-center px-6 py-14 text-center">
      <span className="grid size-11 place-items-center rounded-full border border-border bg-secondary/50 text-muted-foreground">
        <Icon size={19} />
      </span>
      <p className="mt-4 text-sm font-semibold">{title}</p>
      {hint && <p className="mt-1 max-w-sm text-xs leading-5 text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function DepositsPage({ embedded = false }: { embedded?: boolean } = {}) {
  const bc = useBc();
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const { data, refresh } = useBooking();
  const { msg, show } = useToast();
  const [query, setQuery] = useState("");

  const rows = useMemo(
    () =>
      data.reservations
        .map((reservation) => ({ reservation, finance: reservationFinance(data, reservation) }))
        .filter(({ reservation, finance }) => isDepositBalanceReservation(reservation, finance.net))
        .filter(({ reservation }) => {
          const needle = query.trim().toLowerCase();
          return (
            !needle ||
            reservation.reference.toLowerCase().includes(needle) ||
            reservation.guest.name.toLowerCase().includes(needle) ||
            reservation.guest.email.toLowerCase().includes(needle)
          );
        })
        .sort(
          (a, b) =>
            a.reservation.checkIn.localeCompare(b.reservation.checkIn) ||
            b.reservation.createdAt.localeCompare(a.reservation.createdAt),
        ),
    [data, query],
  );
  const allRows = useMemo(
    () =>
      data.reservations.filter((reservation) =>
        isDepositBalanceReservation(reservation, reservationFinance(data, reservation).net),
      ),
    [data],
  );
  const depositPaidTotal = allRows.reduce(
    (sum, reservation) => sum + reservationFinance(data, reservation).net,
    0,
  );
  const remainingTotal = allRows.reduce(
    (sum, reservation) => sum + reservationFinance(data, reservation).outstanding,
    0,
  );
  const categoryName = (id: string) => {
    const category = data.categories.find((item) => item.id === id);
    return category ? pickAdminName(category.name, lang, dc("roomTypes")) : dc("roomTypes");
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 sm:space-y-6">
      {!embedded && (
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 border-b border-border pb-6">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight">{bc("adm.dep.title")}</h1>
            <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted-foreground">
              {bc("adm.dep.description")}
            </p>
          </div>
          <AdminExportButtons
            section="deposits"
            title={bc("adm.dep.title")}
            filename="siwa-palace-deposits"
            sheets={(range) => [
              reservationSheet(
                data,
                rows.map((row) => row.reservation),
                lang,
                range,
                bc("adm.dep.title"),
              ),
            ]}
          />
        </header>
      )}

      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-border bg-border sm:grid-cols-3">
        {[
          {
            label: bc("adm.dep.guests"),
            value: formatNumber(lang, allRows.length),
            icon: Users,
            accent: false,
          },
          {
            label: bc("adm.dep.collected"),
            value: formatMinor(depositPaidTotal, lang),
            icon: PiggyBank,
            accent: false,
          },
          {
            label: bc("adm.dep.remaining"),
            value: formatMinor(remainingTotal, lang),
            icon: Wallet,
            accent: true,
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
              className={`mt-3 text-[1.75rem] font-semibold leading-none tracking-tight tabular-nums ${
                kpi.accent ? "text-copper" : ""
              }`}
            >
              <bdi>{kpi.value}</bdi>
            </p>
          </div>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
          <label className="relative block w-full max-w-xl flex-1">
            <span className="sr-only">{bc("adm.dep.search")}</span>
            <Search
              aria-hidden
              size={16}
              className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              autoComplete="off"
              enterKeyHint="search"
              placeholder={bc("adm.dep.search")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={inputCls + " rounded-xl ps-10 text-start shadow-none!"}
            />
          </label>
          <p className="text-sm text-muted-foreground">
            {bc("adm.dep.guests")}{" "}
            <span className="font-semibold tabular-nums text-foreground">
              <bdi>
                {formatNumber(lang, rows.length)} / {formatNumber(lang, allRows.length)}
              </bdi>
            </span>
          </p>
        </div>
        {rows.length === 0 ? (
          <FlatEmpty
            icon={BadgeCheck}
            title={query.trim() ? dc("noMatch") : bc("adm.dep.empty")}
            hint={query.trim() ? undefined : bc("adm.dep.emptyHint")}
          />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map(({ reservation, finance }) => (
              <DepositBalanceRow
                key={reservation.id}
                reservation={reservation}
                paidMinor={finance.net}
                remainingMinor={finance.outstanding}
                categoryName={categoryName(reservation.categoryId)}
                onCollected={async (paidInFull) => {
                  await refresh();
                  show(bc(paidInFull ? "adm.dep.balanceCollected" : "adm.dep.partialCollected"));
                }}
              />
            ))}
          </ul>
        )}
      </section>
      <Toast message={msg} />
    </div>
  );
}

function DepositBalanceRow({
  reservation,
  paidMinor,
  remainingMinor,
  categoryName,
  onCollected,
}: {
  reservation: Reservation;
  paidMinor: number;
  remainingMinor: number;
  categoryName: string;
  onCollected: (paidInFull: boolean) => Promise<void>;
}) {
  const bc = useBc();
  const dc = useDashboardCopy();
  const { canWrite } = useStaffRole();
  const { lang } = useI18n();
  const [amount, setAmount] = useState(() => (remainingMinor / 100).toFixed(2));
  const [method, setMethod] = useState<Exclude<PaymentMethod, "online_gateway">>("cash");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  const collect = async (event: FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    const amountMinor = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > remainingMinor) {
      showSaveErrorToast(new Error("payment_amount_exceeds_total"), lang, {
        context: "payment",
        fieldPath: "amountMinor",
      });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    idempotencyKeyRef.current ??= crypto.randomUUID();
    try {
      const result = await apiCollectDepositBalance(reservation.id, {
        amountMinor,
        method,
        note: note.trim(),
        idempotencyKey: idempotencyKeyRef.current,
      });
      idempotencyKeyRef.current = null;
      setNote("");
      if (!result.paidInFull) setAmount((result.remainingMinor / 100).toFixed(2));
      await onCollected(result.paidInFull);
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "payment" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <li className="grid gap-6 px-5 py-6 transition-colors hover:bg-secondary/30 sm:px-6 xl:grid-cols-[minmax(0,1fr)_minmax(440px,540px)] xl:items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <FlatInitials name={reservation.guest.name} />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold">
              <bdi>{reservation.guest.name}</bdi>
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
              <Link
                to="/admin/reservations"
                className="font-mono font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {reservation.reference}
              </Link>
              <span aria-hidden>·</span>
              <bdi dir="ltr" className="break-all">
                {reservation.guest.email}
              </bdi>
              {reservation.guest.phone && (
                <>
                  <span aria-hidden>·</span>
                  <bdi dir="ltr" className="tabular-nums">
                    {reservation.guest.phone}
                  </bdi>
                </>
              )}
            </p>
          </div>
          <Badge tone={statusTone(reservation.status)} dot>
            {bc(`bk.status.${reservation.status}`)}
          </Badge>
        </div>
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays size={15} aria-hidden />
            <bdi className="tabular-nums">{formatDate(reservation.checkIn, lang)}</bdi>
            <span aria-hidden className="inline-block rtl:rotate-180">
              →
            </span>
            <bdi className="tabular-nums">{formatDate(reservation.checkOut, lang)}</bdi>
          </span>
          <span>
            <bdi>{categoryName}</bdi>
            {reservation.roomLabels?.length ? ` · ${reservation.roomLabels.join(", ")}` : ""}
          </span>
        </div>
        <dl className="mt-5 grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border min-[420px]:grid-cols-3">
          <div className="bg-card px-4 py-3.5">
            <dt className={labelCls}>{bc("adm.res.total")}</dt>
            <dd className="mt-1.5 font-semibold tabular-nums">
              <bdi className="tabular-nums">{formatMinor(reservation.price.totalMinor, lang)}</bdi>
            </dd>
          </div>
          <div className="bg-card px-4 py-3.5">
            <dt className={labelCls}>{bc("adm.dep.collected")}</dt>
            <dd className="mt-1.5 font-semibold tabular-nums text-primary">
              <bdi className="tabular-nums">{formatMinor(paidMinor, lang)}</bdi>
            </dd>
          </div>
          <div className="bg-copper/5 px-4 py-3.5">
            <dt className="text-[11px] font-semibold uppercase text-copper ltr:tracking-[0.14em]">
              {bc("adm.dep.remaining")}
            </dt>
            <dd className="mt-1.5 font-semibold tabular-nums text-copper">
              <bdi className="tabular-nums">{formatMinor(remainingMinor, lang)}</bdi>
            </dd>
          </div>
        </dl>
        {reservation.price.totalMinor > 0 && (
          <div
            className="mt-3 h-1 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-label={bc("adm.dep.collected")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(
              Math.max(0, Math.min(100, (paidMinor / reservation.price.totalMinor) * 100)),
            )}
          >
            <div
              className="h-full rounded-full bg-primary"
              style={{
                width: `${Math.max(0, Math.min(100, (paidMinor / reservation.price.totalMinor) * 100))}%`,
              }}
            />
          </div>
        )}
      </div>
      {canWrite && (
        <form
          noValidate
          onSubmit={(event) => void collect(event)}
          className="grid gap-4 rounded-2xl border border-border bg-secondary/30 p-5 sm:grid-cols-2"
        >
          <label className="text-[11px] font-semibold uppercase text-muted-foreground ltr:tracking-[0.14em]">
            {dc("amount")} (USD)
            <input
              type="number"
              min="0.01"
              max={(remainingMinor / 100).toFixed(2)}
              step="0.01"
              inputMode="decimal"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className={
                inputCls +
                " mt-2 min-h-11 rounded-xl bg-card px-3 text-base font-medium tabular-nums shadow-none! sm:text-sm"
              }
            />
          </label>
          <label className="text-[11px] font-semibold uppercase text-muted-foreground ltr:tracking-[0.14em]">
            {dc("method")}
            <select
              value={method}
              onChange={(event) =>
                setMethod(event.target.value as Exclude<PaymentMethod, "online_gateway">)
              }
              className={
                inputCls +
                " mt-2 min-h-11 rounded-xl bg-card px-3 text-base font-medium shadow-none! sm:text-sm"
              }
            >
              {PAYMENT_METHODS.map((item) => (
                <option key={item} value={item}>
                  {dc(item)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-[11px] font-semibold uppercase text-muted-foreground ltr:tracking-[0.14em] sm:col-span-2">
            {dc("note")}
            <input
              value={note}
              maxLength={500}
              onChange={(event) => setNote(event.target.value)}
              className={
                inputCls +
                " mt-2 min-h-11 rounded-xl bg-card px-3 text-base shadow-none! sm:text-sm"
              }
            />
          </label>
          <Button
            type="submit"
            disabled={busy}
            className="min-h-11 w-full text-sm font-semibold shadow-none! sm:col-span-2"
          >
            <Wallet />
            {bc(busy ? "adm.dep.collecting" : "adm.dep.collect")}
          </Button>
        </form>
      )}
    </li>
  );
}
