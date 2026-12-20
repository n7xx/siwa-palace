import { brandImageMetadata } from "@/lib/social-metadata";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { CreditCard, Download, Search, Wallet } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatDateTime } from "@/lib/locales";
import { useBooking } from "@/lib/booking/db";
import { paymentStatusKey } from "@/lib/booking/payment-labels";
import { financeSummary } from "@/lib/booking/finance";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { formatMinor, useBc } from "@/lib/booking/copy";
import { Button } from "@/components/ui/button";
import { inputCls } from "@/components/admin/AdminUI";
import { CurrencyAccounts } from "@/components/admin/CurrencyAccounts";
import { useCurrencyCopy } from "@/lib/booking/currency-copy";
import { paymentBaseMinor } from "@/lib/booking/payment-currency";
import { TabLedgerPanel } from "@/components/admin/TabLedgerPanel";
import { tabLedgerCopy } from "@/lib/tab-ledger-copy";
import { toCsv } from "@/lib/csv";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { paymentSheet } from "@/lib/admin-export-sheets";
export const Route = createFileRoute("/_authenticated/admin/payments")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Payments — Siwa Palace owner workspace" },
      { name: "description", content: "Siwa Palace payments, refunds and outstanding balances." },
      { property: "og:title", content: "Payments — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Siwa Palace payments, refunds and outstanding balances.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PaymentsPage,
});
function PaymentsPage() {
  const { price, currency } = usePriceDisplay();
  const bc = useBc();
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const { data } = useBooking();
  const [tab, setTab] = useState<"payments" | "tab">("payments");
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [status, setStatus] = useState("");
  const finance = financeSummary(data);
  const cc = useCurrencyCopy();
  const rows = [...data.payments]
    .filter((p) => p.currency === "USD")
    .filter((p) => !kind || p.kind === kind)
    .filter((p) => !status || p.status === status)
    .filter((p) => {
      const r = data.reservations.find((r) => r.id === p.reservationId);
      return (
        !query || `${r?.reference} ${r?.guest.name}`.toLowerCase().includes(query.toLowerCase())
      );
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const download = () => {
    const content = toCsv([
      [
        "reference",
        "kind",
        "status",
        "amount_minor",
        "currency",
        "base_usd_minor",
        "original_payment_id",
        "method",
        "note",
        "created_at",
      ],
      ...rows.map((p) => [
        data.reservations.find((r) => r.id === p.reservationId)?.reference ?? p.reservationId,
        p.kind,
        p.status,
        p.amountMinor,
        p.currency,
        paymentBaseMinor(p),
        p.originalPaymentId ?? "",
        p.method,
        p.note ?? "",
        p.createdAt,
      ]),
    ]);
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "siwa-palace-financial-ledger.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-6">
      <div className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-7">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-copper/20 via-transparent to-secondary/60"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg">
              <Wallet size={26} aria-hidden />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-copper">
                Siwa Palace
              </p>
              <h1 className="mt-1">{bc("adm.pay.title")}</h1>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <AdminExportButtons
              section="payments"
              title={bc("adm.pay.title")}
              filename="siwa-palace-payments"
              sheets={(range) => [paymentSheet(data, rows, lang, range)]}
            />
            <Button
              variant="outline"
              className="min-h-11 rounded-full px-5 font-bold shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2"
              onClick={download}
              disabled={!rows.length}
            >
              <Download />
              CSV
            </Button>
          </div>
        </div>
      </div>
      <div
        className="flex w-fit max-w-full gap-1.5 overflow-x-auto rounded-full border border-border bg-secondary/70 p-1.5 shadow-inner"
        role="tablist"
        aria-label={bc("adm.pay.title")}
      >
        <Button
          role="tab"
          aria-selected={tab === "payments"}
          variant="ghost"
          style={
            tab === "payments"
              ? {
                  background: "var(--foreground)",
                  color: "var(--background)",
                  boxShadow: "0 10px 24px -12px rgba(0,0,0,.7)",
                }
              : undefined
          }
          className="min-h-11 shrink-0 rounded-full px-5 font-extrabold transition hover:-translate-y-0.5 focus-visible:ring-2"
          onClick={() => setTab("payments")}
        >
          {tabLedgerCopy(lang, "paymentsTab")}
        </Button>
        <Button
          role="tab"
          aria-selected={tab === "tab"}
          variant="ghost"
          style={
            tab === "tab"
              ? {
                  background: "var(--foreground)",
                  color: "var(--background)",
                  boxShadow: "0 10px 24px -12px rgba(0,0,0,.7)",
                }
              : undefined
          }
          className="min-h-11 shrink-0 rounded-full px-5 font-extrabold transition hover:-translate-y-0.5 focus-visible:ring-2"
          onClick={() => setTab("tab")}
        >
          {tabLedgerCopy(lang, "tabTab")}
        </Button>
      </div>
      {tab === "tab" ? (
        <div>
          <TabLedgerPanel />
        </div>
      ) : (
        <>
          <CurrencyAccounts data={data} />
          <h2 className="mt-2 flex items-center gap-2 text-base">
            <CreditCard size={18} aria-hidden className="text-copper" />
            {cc("base")} · {currency}
          </h2>
          <div className="mt-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: dc("collected"), amount: finance.collected },
              { label: dc("refunds"), amount: finance.refunded },
              { label: dc("net"), amount: finance.net },
              { label: dc("balance"), amount: finance.outstanding },
            ].map((s) => (
              <div
                key={s.label}
                className="relative overflow-hidden rounded-[1.5rem] border border-border/80 bg-gradient-to-br from-card to-secondary/50 p-5 shadow-[0_18px_45px_-30px_rgba(0,0,0,0.7)] transition hover:-translate-y-0.5"
              >
                <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  {s.label}
                </p>
                <p className="mt-3 break-words text-2xl font-extrabold tabular-nums">
                  <bdi className="tabular-nums">{price(s.amount)}</bdi>
                </p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-3 text-sm text-muted-foreground [&>p]:rounded-full [&>p]:border [&>p]:border-border [&>p]:bg-card [&>p]:px-4 [&>p]:py-2 [&>p]:shadow-sm">
            <p>
              {dc("pendingRefund")}:{" "}
              <span className="font-medium text-foreground">
                <bdi className="tabular-nums">{price(finance.pendingRefund)}</bdi>
              </span>
            </p>
            <p>
              {dc("tax")}: <bdi className="tabular-nums">{price(finance.tax)}</bdi>
            </p>
            <p>
              {dc("fees")}: <bdi className="tabular-nums">{price(finance.fees)}</bdi>
            </p>
          </div>
          <section className="rounded-[1.75rem] border border-border/80 bg-card/70 p-4 shadow-[0_22px_60px_-38px_rgba(0,0,0,0.7)] sm:p-6">
            <h2>{dc("ledger")}</h2>
            <div className="mt-4 flex flex-wrap gap-3">
              <div className="relative max-w-sm flex-1">
                <Search
                  aria-hidden
                  size={16}
                  className="absolute start-3 top-3 text-muted-foreground"
                />
                <input
                  type="search"
                  autoComplete="off"
                  enterKeyHint="search"
                  className={inputCls + " ps-9"}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={dc("search")}
                  aria-label={dc("search")}
                />
              </div>
              <select
                className={inputCls + " w-auto"}
                aria-label={bc("adm.pay.kind")}
                value={kind}
                onChange={(e) => setKind(e.target.value)}
              >
                <option value="">{bc("adm.res.all")}</option>
                <option value="payment">{dc("payment")}</option>
                <option value="refund">{dc("refund")}</option>
              </select>
              <select
                className={inputCls + " w-auto"}
                value={status}
                aria-label={bc("adm.pay.status")}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">{bc("adm.res.all")}</option>
                {(
                  ["succeeded", "failed", "pending", "refund_pending", "refund_completed"] as const
                ).map((s) => (
                  <option key={s} value={s}>
                    {dc(paymentStatusKey(s))}
                  </option>
                ))}
              </select>
            </div>
            <div className="mt-4 overflow-x-auto rounded-[1.5rem] border border-border/80 bg-card shadow-inner">
              <table className="w-full min-w-[680px] text-sm">
                <thead>
                  <tr>
                    <th>{bc("bk.conf.reference")}</th>
                    <th>{bc("adm.pay.kind")}</th>
                    <th>{bc("adm.pay.status")}</th>
                    <th>{bc("adm.pay.date")}</th>
                    <th className="text-end">{bc("adm.pay.amount")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const r = data.reservations.find((r) => r.id === p.reservationId);
                    return (
                      <tr key={p.id}>
                        <td>
                          <Link to="/admin/reservations" className="font-medium text-primary">
                            {r?.reference ?? p.reservationId}
                          </Link>
                          <p className="mt-1 text-xs text-muted-foreground">{r?.guest.name}</p>
                        </td>
                        <td>{dc(p.kind)}</td>
                        <td>
                          <span
                            className="admin-status font-extrabold"
                            style={
                              p.status === "failed"
                                ? {
                                    background: "#ffe4e6",
                                    color: "#881337",
                                    border: "1px solid #f43f5e",
                                  }
                                : p.status.includes("pending")
                                  ? {
                                      background: "#fef3c7",
                                      color: "#78350f",
                                      border: "1px solid #f59e0b",
                                    }
                                  : {
                                      background: "#dcfce7",
                                      color: "#14532d",
                                      border: "1px solid #16a34a",
                                    }
                            }
                          >
                            {dc(paymentStatusKey(p.status))}
                          </span>
                        </td>
                        <td>{formatDateTime(lang, p.createdAt, { dateStyle: "medium" })}</td>
                        <td className="text-end tabular-nums">
                          {p.kind === "refund" ? "−" : ""}
                          <bdi className="tabular-nums">
                            {formatMinor(p.amountMinor, lang, "USD")}
                          </bdi>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!rows.length && (
                <p className="p-10 text-center text-sm font-medium text-muted-foreground">
                  {bc("adm.pay.empty")}
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
