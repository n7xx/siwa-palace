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
      <PageHeader title={bc("adm.dep.title")} description={bc("adm.dep.description")} />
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

      <section className="admin-card">
        <div className="border-b border-border p-3 sm:p-4">
          <label className="relative block max-w-xl">
            <span className="sr-only">{bc("adm.dep.search")}</span>
            <Search
              aria-hidden
              size={16}
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              autoComplete="off"
              enterKeyHint="search"
              placeholder={bc("adm.dep.search")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className={inputCls + " ps-9 text-start"}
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
    <li className="grid gap-5 p-4 sm:p-5 xl:grid-cols-[minmax(0,1fr)_minmax(440px,540px)] xl:items-start">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          <Initials name={reservation.guest.name} />
          <div className="min-w-0">
            <p className="truncate font-medium">
              <bdi>{reservation.guest.name}</bdi>
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
              <Link to="/admin/reservations" className="font-mono font-medium text-primary">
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
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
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
          <div className="rounded-xl bg-muted/35 px-3 py-2.5">
            <dt className="text-[11px] font-semibold text-muted-foreground">
              {bc("adm.res.total")}
            </dt>
            <dd className="mt-1 font-semibold tabular-nums">
              {formatMinor(reservation.price.totalMinor, lang)}
            </dd>
          </div>
          <div className="rounded-xl bg-muted/35 px-3 py-2.5">
            <dt className="text-[11px] font-semibold text-muted-foreground">
              {bc("adm.dep.collected")}
            </dt>
            <dd className="mt-1 font-semibold tabular-nums text-primary">
              {formatMinor(paidMinor, lang)}
            </dd>
          </div>
          <div className="rounded-xl border border-copper/30 bg-copper/10 px-3 py-2.5">
            <dt className="text-[11px] font-semibold text-copper">{bc("adm.dep.remaining")}</dt>
            <dd className="mt-1 font-semibold tabular-nums text-copper">
              {formatMinor(remainingMinor, lang)}
            </dd>
          </div>
        </dl>
      </div>
<<<<<<< HEAD
      <form
        noValidate
        onSubmit={(event) => void collect(event)}
        className="grid gap-3 rounded-2xl border border-border bg-muted/25 p-4 shadow-sm sm:grid-cols-2"
      >
        <label className="text-xs font-semibold text-muted-foreground">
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
        <label className="text-xs font-semibold text-muted-foreground">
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
        <label className="text-xs font-semibold text-muted-foreground sm:col-span-2">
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
          className="min-h-11 w-full text-sm font-semibold sm:col-span-2"
=======
      {canWrite && (
        <form
          onSubmit={(event) => void collect(event)}
          className="grid gap-3 rounded-2xl border border-border bg-muted/25 p-4 shadow-sm sm:grid-cols-2"
>>>>>>> origin/fix/instinct-permissions
        >
          <label className="text-xs font-semibold text-muted-foreground">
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
          <label className="text-xs font-semibold text-muted-foreground">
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
          <label className="text-xs font-semibold text-muted-foreground sm:col-span-2">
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
            className="min-h-11 w-full text-sm font-semibold sm:col-span-2"
          >
            <Wallet />
            {bc(busy ? "adm.dep.collecting" : "adm.dep.collect")}
          </Button>
        </form>
      )}
    </li>
  );
}
