import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { BadgeCheck, CalendarDays, PiggyBank, Search, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { inputCls, Toast, useToast } from "@/components/admin/AdminUI";
import {
  Badge,
  EmptyState,
  Initials,
  PageHeader,
  StatCard,
  statusTone,
} from "@/components/admin/DashboardUI";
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

function DepositsPage() {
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
    <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-5">
      <PageHeader
        title={bc("adm.dep.title")}
        description={bc("adm.dep.description")}
        actions={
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
        }
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          label={bc("adm.dep.guests")}
          value={<bdi className="tabular-nums">{formatNumber(lang, allRows.length)}</bdi>}
          icon={Users}
          tone="copper"
        />
        <StatCard
          label={bc("adm.dep.collected")}
          value={<bdi className="tabular-nums">{formatMinor(depositPaidTotal, lang)}</bdi>}
          icon={PiggyBank}
        />
        <StatCard
          label={bc("adm.dep.remaining")}
          value={<bdi className="tabular-nums">{formatMinor(remainingTotal, lang)}</bdi>}
          icon={Wallet}
          tone="neutral"
        />
      </div>

      <section className="admin-card overflow-hidden">
        <div className="border-b border-border/80 bg-gradient-to-br from-copper/10 via-transparent to-secondary/50 p-4 sm:p-5">
          <label className="relative mx-auto block w-full max-w-xl">
            <span className="sr-only">{bc("adm.dep.search")}</span>
            <Search
              aria-hidden
              size={16}
              className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-copper"
            />
            <input
              type="search"
              autoComplete="off"
              enterKeyHint="search"
              placeholder={bc("adm.dep.search")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={inputCls + " min-h-12 rounded-full ps-11 text-start shadow-sm"}
            />
          </label>
        </div>
        {rows.length === 0 ? (
          <EmptyState
            icon={BadgeCheck}
            title={query.trim() ? dc("noMatch") : bc("adm.dep.empty")}
            hint={query.trim() ? undefined : bc("adm.dep.emptyHint")}
          />
        ) : (
          <ul className="space-y-3 p-3 sm:p-4">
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
    <li className="grid gap-5 rounded-[1.5rem] border border-border/80 bg-gradient-to-br from-card to-secondary/40 p-4 shadow-[0_18px_45px_-32px_rgba(0,0,0,0.75)] transition hover:-translate-y-0.5 hover:border-copper/40 hover:shadow-[0_24px_55px_-32px_rgba(0,0,0,0.85)] sm:p-5 xl:grid-cols-[minmax(0,1fr)_minmax(440px,540px)] xl:items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <Initials name={reservation.guest.name} />
          <div className="min-w-0">
            <p className="truncate text-base font-extrabold tracking-tight">
              <bdi>{reservation.guest.name}</bdi>
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
              <Link
                to="/admin/reservations"
                className="rounded-full bg-primary/10 px-2 py-0.5 font-mono font-bold text-primary transition hover:bg-primary/20"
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
        <div className="mt-4 flex flex-wrap gap-2 text-sm font-semibold text-muted-foreground [&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5 [&>span]:rounded-full [&>span]:border [&>span]:border-border/70 [&>span]:bg-background/60 [&>span]:px-3 [&>span]:py-1.5">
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
        <dl className="mt-4 grid grid-cols-1 gap-2 text-sm min-[420px]:grid-cols-3">
          <div className="rounded-2xl border border-border/70 bg-background/60 px-4 py-3 shadow-sm">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              {bc("adm.res.total")}
            </dt>
            <dd className="mt-1 text-lg font-extrabold tabular-nums">
              <bdi className="tabular-nums">{formatMinor(reservation.price.totalMinor, lang)}</bdi>
            </dd>
          </div>
          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 shadow-sm">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              {bc("adm.dep.collected")}
            </dt>
            <dd className="mt-1 text-lg font-extrabold tabular-nums text-primary">
              <bdi className="tabular-nums">{formatMinor(paidMinor, lang)}</bdi>
            </dd>
          </div>
          <div className="rounded-2xl border border-copper/40 bg-gradient-to-br from-copper/15 to-primary/10 px-4 py-3 shadow-sm">
            <dt className="text-[11px] font-bold uppercase tracking-wide text-copper">
              {bc("adm.dep.remaining")}
            </dt>
            <dd className="mt-1 text-lg font-extrabold tabular-nums text-copper">
              <bdi className="tabular-nums">{formatMinor(remainingMinor, lang)}</bdi>
            </dd>
          </div>
        </dl>
      </div>
      {canWrite && (
        <form
          noValidate
          onSubmit={(event) => void collect(event)}
          className="grid gap-3 rounded-[1.5rem] border border-copper/25 bg-gradient-to-br from-background/80 to-copper/10 p-4 shadow-inner sm:grid-cols-2 sm:p-5"
        >
          <label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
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
                " mt-1.5 min-h-11 bg-background px-3 text-base font-medium tabular-nums shadow-sm sm:text-sm"
              }
            />
          </label>
          <label className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            {dc("method")}
            <select
              value={method}
              onChange={(event) =>
                setMethod(event.target.value as Exclude<PaymentMethod, "online_gateway">)
              }
              className={
                inputCls +
                " mt-1.5 min-h-11 bg-background px-3 text-base font-medium shadow-sm sm:text-sm"
              }
            >
              {PAYMENT_METHODS.map((item) => (
                <option key={item} value={item}>
                  {dc(item)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-bold uppercase tracking-wide text-muted-foreground sm:col-span-2">
            {dc("note")}
            <input
              value={note}
              maxLength={500}
              onChange={(event) => setNote(event.target.value)}
              className={
                inputCls + " mt-1.5 min-h-11 bg-background px-3 text-base shadow-sm sm:text-sm"
              }
            />
          </label>
          <Button
            type="submit"
            disabled={busy}
            className="min-h-12 w-full rounded-full bg-gradient-to-br from-primary to-copper text-sm font-extrabold shadow-md transition hover:-translate-y-0.5 hover:shadow-lg active:translate-y-0 sm:col-span-2"
          >
            <Wallet />
            {bc(busy ? "adm.dep.collecting" : "adm.dep.collect")}
          </Button>
        </form>
      )}
    </li>
  );
}
