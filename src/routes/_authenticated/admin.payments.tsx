import { brandImageMetadata } from "@/lib/social-metadata";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Download, Search } from "lucide-react";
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
import { CURRENCIES } from "@/lib/currency";
import { paymentBaseMinor } from "@/lib/booking/payment-currency";
import { TabLedgerPanel } from "@/components/admin/TabLedgerPanel";
import { tabLedgerCopy } from "@/lib/tab-ledger-copy";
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
  const { price, currency } = usePriceDisplay(true);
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
  const [currencyFilter, setCurrencyFilter] = useState("");
  const rows = [...data.payments]
    .filter((p) => !currencyFilter || p.currency === currencyFilter)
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
    const content = [
      [
        "reference",
        "kind",
        "status",
        "amount_minor",
        "currency",
        "base_egp_minor",
        "exchange_rate",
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
        p.exchangeRate ?? (p.currency === "EGP" ? 1 : ""),
        p.originalPaymentId ?? "",
        p.method,
        p.note ?? "",
        p.createdAt,
      ]),
    ]
      .map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(","))
      .join("\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "siwa-palace-financial-ledger.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>{bc("adm.pay.title")}</h1>
        <Button variant="outline" onClick={download} disabled={!rows.length}>
          <Download />
          {dc("export")}
        </Button>
      </div>
      <div className="mt-6 flex gap-2" role="tablist" aria-label={bc("adm.pay.title")}>
        <Button
          role="tab"
          aria-selected={tab === "payments"}
          variant={tab === "payments" ? "default" : "outline"}
          onClick={() => setTab("payments")}
        >
          {tabLedgerCopy(lang, "paymentsTab")}
        </Button>
        <Button
          role="tab"
          aria-selected={tab === "tab"}
          variant={tab === "tab" ? "default" : "outline"}
          onClick={() => setTab("tab")}
        >
          {tabLedgerCopy(lang, "tabTab")}
        </Button>
      </div>
      {tab === "tab" ? (
        <div className="mt-8">
          <TabLedgerPanel />
        </div>
      ) : (
        <>
          <CurrencyAccounts data={data} />
          <h2 className="mt-8 text-base">
            {cc("base")} · {currency}
          </h2>
          <div className="mt-7 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              { label: dc("collected"), amount: finance.collected },
              { label: dc("refunds"), amount: finance.refunded },
              { label: dc("net"), amount: finance.net },
              { label: dc("balance"), amount: finance.outstanding },
            ].map((s) => (
              <div key={s.label} className="rounded-lg border border-border bg-card p-5">
                <p className="text-xs text-muted-foreground">{s.label}</p>
                <p className="mt-3 text-xl font-semibold tabular-nums">{price(s.amount)}</p>
              </div>
            ))}
          </div>
          <div className="mt-6 flex flex-wrap gap-x-8 gap-y-2 text-sm text-muted-foreground">
            <p>
              {dc("pendingRefund")}:{" "}
              <span className="font-medium text-foreground">{price(finance.pendingRefund)}</span>
            </p>
            <p>
              {dc("tax")}: {price(finance.tax)}
            </p>
            <p>
              {dc("fees")}: {price(finance.fees)}
            </p>
          </div>
          <section className="mt-10">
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
                aria-label={cc("choose")}
                value={currencyFilter}
                onChange={(e) => setCurrencyFilter(e.target.value)}
              >
                <option value="">{bc("adm.res.all")}</option>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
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
            <div className="mt-4 overflow-x-auto rounded-lg border border-border bg-card">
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
                            className={`admin-status ${p.status === "failed" ? "bg-destructive/10 text-destructive" : p.status.includes("pending") ? "bg-secondary text-secondary-foreground" : "bg-primary/10 text-primary"}`}
                          >
                            {dc(paymentStatusKey(p.status))}
                          </span>
                        </td>
                        <td>{formatDateTime(lang, p.createdAt, { dateStyle: "medium" })}</td>
                        <td className="text-end tabular-nums">
                          {p.kind === "refund" ? "−" : ""}
                          {formatMinor(p.amountMinor, lang, p.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {!rows.length && (
                <p className="p-8 text-center text-sm text-muted-foreground">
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
