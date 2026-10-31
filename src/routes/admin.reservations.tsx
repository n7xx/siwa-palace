import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { usePriceDisplay } from '@/lib/use-price-display';
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { assignRoom, canTransition, makeId, TRANSITIONS } from "@/lib/booking/engine";
import { formatMinor, useBc } from "@/lib/booking/copy";
import type { PaymentRecord, Reservation, ReservationStatus } from "@/lib/booking/types";
import { reservationFinance } from "@/lib/booking/finance";
import { createRefundRecords, isPaymentCurrency, paymentQuote } from "@/lib/booking/payment-currency";
import { useStore } from "@/lib/store-context";
import { CURRENCIES } from "@/lib/currency";
import { useCurrencyCopy } from "@/lib/booking/currency-copy";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { Modal, inputCls, btnPrimary, btnOutline, useToast, Toast } from "@/components/admin/AdminUI";

export const Route = createFileRoute("/admin/reservations")({
  head: () => ({ meta: [
      ...brandImageMetadata(),{"title": "Reservations — Siwa Palace owner workspace"}, {"name": "description", "content": "Manage reservations in the local Siwa Palace demonstration workspace."}, {"property": "og:title", "content": "Reservations — Siwa Palace owner workspace"}, {"property": "og:description", "content": "Manage reservations in the local Siwa Palace demonstration workspace."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary_large_image"}, {"name": "robots", "content": "noindex"}] }),
  
  component: ReservationsPage,
});

const STATUSES: ReservationStatus[] = ["pending", "awaiting_payment", "confirmed", "cancelled", "expired", "payment_failed", "refund_pending", "refunded"];

function ReservationsPage() {
  const ui = useInterfaceCopy();
  const { price } = usePriceDisplay(true);
  const bc = useBc();
  const { lang } = useI18n();
  const { data, update } = useBooking();
  const [q, setQ] = useState("");
  const dc = useDashboardCopy();
  const [status, setStatus] = useState("");
  const [detail, setDetail] = useState<string | null>(null);
  const { msg, show } = useToast();

  const list = useMemo(
    () =>
      data.reservations
        .filter((r) => !status || r.status === status)
        .filter((r) => {
          const needle = q.trim().toLowerCase();
          return !needle || r.reference.toLowerCase().includes(needle) || r.guest.name.toLowerCase().includes(needle) || r.guest.email.includes(needle);
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [data.reservations, q, status],
  );

  const exportCsv = () => {
    const rows = [
      ["reference", "status", "guest", "email", "check_in", "check_out", "nights", "rooms", "total_egp_minor", "created_at"],
      ...list.map((r) => [r.reference, r.status, r.guest.name, r.guest.email, r.checkIn, r.checkOut, String(r.nights), String(r.rooms), String(r.price.totalMinor), r.createdAt]),
    ];
    const csv = rows.map((row) => row.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "siwa-palace-reservations.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const sel = detail ? data.reservations.find((r) => r.id === detail) : null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">{bc("adm.res.title")}</h1>
        <Button variant="ghost" onClick={exportCsv} className={btnOutline} disabled={list.length === 0}>{bc("adm.res.export")}</Button>
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <input placeholder={bc("adm.res.search")} value={q} onChange={(e) => setQ(e.target.value)} className={inputCls + " max-w-xs"} />
        <select aria-label={bc("adm.res.filterStatus")} value={status} onChange={(e) => setStatus(e.target.value)} className={inputCls + " w-auto"}>
          <option value="">{bc("adm.res.all")}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{bc(`bk.status.${s}`)}</option>)}
        </select>
      </div>

      {list.length === 0 ? (
        <p className="mt-8 rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{bc("adm.res.empty")}</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-secondary text-start">
              <tr>
                <th className="px-3 py-2 text-start">{bc("bk.conf.reference")}</th>
                <th className="px-3 py-2 text-start">{bc("adm.res.guest")}</th>
                <th className="px-3 py-2 text-start">{bc("adm.res.dates")}</th>
                <th className="px-3 py-2 text-start">{bc("adm.res.filterStatus")}</th>
                <th className="px-3 py-2 text-end">{bc("adm.res.total")}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.id} className="cursor-pointer border-t border-border hover:bg-secondary/50" onClick={() => setDetail(r.id)}>
                  <td className="px-3 py-2 font-mono"><Button variant="link" className="h-auto p-0 font-mono" onClick={(e) => { e.stopPropagation(); setDetail(r.id); }}>{r.reference}</Button>{r.sample && <span className="mt-1 block text-[11px] text-muted-foreground">{dc("sample")}</span>}</td>
                  <td className="px-3 py-2">{r.guest.name}</td>
                  <td className="px-3 py-2">{formatDate(r.checkIn, lang)} → {formatDate(r.checkOut, lang)}</td>
                  <td className="px-3 py-2">{bc(`bk.status.${r.status}`)}</td>
                  <td className="px-3 py-2 text-end">{price(r.price.totalMinor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sel && <ReservationDetail res={sel} onClose={() => setDetail(null)} show={show} />}
      <Toast message={msg} />
    </div>
  );
}

function ReservationDetail({ res, onClose, show }: { res: Reservation; onClose: () => void; show: (m: string) => void }) {
  const ui = useInterfaceCopy();
  const { price } = usePriceDisplay(true);
  const bc = useBc();
  const { lang } = useI18n();
  const { data, update } = useBooking();
  const { data: site } = useStore(); const cc = useCurrencyCopy();
  const [paymentCurrency, setPaymentCurrency] = useState('EGP');
  const cat = data.categories.find((c) => c.id === res.categoryId);
  const room = data.rooms.find((r) => r.id === res.roomId);
  const payments = data.payments.filter((p) => p.reservationId === res.id);
  const financial = reservationFinance(data, res);
  const paidMinor = financial.net;
  const dc = useDashboardCopy();

  const mutate = (fn: (r: Reservation) => Reservation, action: string) =>
    update((d) => ({
      ...d,
      reservations: d.reservations.map((r) => (r.id === res.id ? fn(r) : r)),
      audit: [...d.audit, { id: makeId("audit"), at: new Date().toISOString(), action, detail: res.reference }],
    }));

  const setStatus = (to: ReservationStatus) => {
    if (!canTransition(res.status, to)) return;
    mutate((r) => ({ ...r, status: to, updatedAt: new Date().toISOString() }), `status_${to}`);
    show(bc(`bk.status.${to}`));
  };

  const assign = () => {
    const free = assignRoom(data, res);
    if (!free) return;
    mutate((r) => ({ ...r, roomId: free }), "room_assigned");
    show(free);
  };

  const simPayment = (outcome: "success" | "failed") => {
    try {
    update((d) => {
      const cur = d.reservations.find((r) => r.id === res.id);
      if (!cur) return d;
      const summary = reservationFinance(d, cur);
      if (summary.outstanding <= 0) return d;
      const amount = summary.collected === 0 && cur.price.depositMinor > 0 ? Math.min(cur.price.depositMinor, summary.outstanding) : summary.outstanding;
      const record: PaymentRecord = {
        id: makeId("pay"), reservationId: cur.id, kind: "payment", ...paymentQuote(amount, isPaymentCurrency(paymentCurrency) ? paymentCurrency : "EGP", site.settings.demoRates),
        status: outcome === "success" ? "simulated_success" : "simulated_failed", createdAt: new Date().toISOString(), simulated: true,
      };
      let st = cur.status;
      if (outcome === "success" && canTransition(cur.status, "confirmed")) st = "confirmed";
      if (outcome === "failed" && canTransition(cur.status, "payment_failed")) st = "payment_failed";
      return {
        ...d,
        payments: [...d.payments, record],
        reservations: d.reservations.map((r) => (r.id === cur.id ? { ...r, status: st, updatedAt: new Date().toISOString() } : r)),
        audit: [...d.audit, { id: makeId("audit"), at: new Date().toISOString(), action: `admin_payment_${outcome}`, detail: cur.reference }],
      };
    });
    show(bc("adm.pay.title"));
    } catch { show(cc("invalid")); }
  };

  const simRefund = () => {
    try {
    update((d) => {
      const cur = d.reservations.find((r) => r.id === res.id);
      if (!cur || !["confirmed", "cancelled", "refund_pending"].includes(cur.status)) return d;
      const records = createRefundRecords(d, cur.id);
      if (!records.length || reservationFinance(d, cur).pendingRefund > 0) return d;
      return {
        ...d,
        payments: [...d.payments, ...records],
        reservations: d.reservations.map((r) => (r.id === cur.id ? { ...r, status: "refunded" as const, updatedAt: new Date().toISOString() } : r)),
        audit: [...d.audit, { id: makeId("audit"), at: new Date().toISOString(), action: "admin_refund", detail: cur.reference }],
      };
    });
    show(bc("bk.status.refunded"));
    } catch { show(cc("invalid")); }
  };

  return (
    <Modal title={`${bc("adm.res.detail")} — ${res.reference}`} onClose={onClose}>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-muted-foreground">{bc("adm.res.guest")}</dt><dd>{res.guest.name} · {res.guest.email} · {res.guest.phone}</dd></div>
        <div><dt className="text-muted-foreground">{bc("adm.res.dates")}</dt><dd>{formatDate(res.checkIn, lang)} → {formatDate(res.checkOut, lang)} ({res.nights})</dd></div>
        <div><dt className="text-muted-foreground">{bc("bk.review.room")}</dt><dd>{cat ? pick(cat.name, lang) : "—"} × {res.rooms}</dd></div>
        <div><dt className="text-muted-foreground">{bc("adm.res.room")}</dt><dd>{room ? room.label : "—"}</dd></div>
        <div><dt className="text-muted-foreground">{bc("adm.res.total")}</dt><dd>{price(res.price.totalMinor)}</dd></div>
        <div><dt className="text-muted-foreground">{bc("adm.res.paid")}</dt><dd>{price(paidMinor)} ({bc("adm.res.simPay")})</dd></div>
      <div><dt className="text-muted-foreground">{dc("balance")}</dt><dd>{price(financial.outstanding)}</dd></div>
        <div><dt className="text-muted-foreground">{dc("refunds")}</dt><dd>{price(financial.refunded)}</dd></div>
      </dl>
      <p className="mt-2 text-xs text-muted-foreground">{cc("base")}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="text-xs uppercase tracking-wide text-muted-foreground">{bc("adm.res.transition")}:</span>
        {TRANSITIONS[res.status].filter(to => to !== "refunded" && to !== "refund_pending").map((to) => (
          <Button variant="ghost" key={to} onClick={() => setStatus(to)} className={btnOutline}>{bc(`bk.status.${to}`)}</Button>
        ))}
        {TRANSITIONS[res.status].length === 0 && <span className="text-xs text-muted-foreground">—</span>}
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <label className="flex items-center gap-2 text-sm">{cc('choose')}<select value={paymentCurrency} onChange={e=>setPaymentCurrency(e.target.value)} className={inputCls+' w-auto'}>{CURRENCIES.map(c=><option key={c} value={c}>{c}</option>)}</select></label>
        {!res.roomId ? (
          <Button variant="ghost" onClick={assign} className={btnPrimary}>{bc("adm.res.assign")}</Button>
        ) : (
          <Button variant="ghost" onClick={() => mutate((r) => ({ ...r, roomId: null }), "room_unassigned")} className={btnOutline}>{bc("adm.res.unassign")}</Button>
        )}
        <Button variant="ghost" disabled={financial.outstanding <= 0} onClick={() => simPayment("success")} className={btnOutline}>{bc("adm.res.simPay")} ✓</Button>
        <Button variant="ghost" disabled={financial.outstanding <= 0} onClick={() => simPayment("failed")} className={btnOutline}>{bc("adm.res.simPay")} ✗</Button>
        {["confirmed", "cancelled", "refund_pending"].includes(res.status) && financial.refundAvailable > 0 && financial.pendingRefund === 0 && (
          <Button variant="ghost" onClick={simRefund} className={btnOutline}>{bc("adm.res.simRefund")}</Button>
        )}
      </div>

      <label className="mt-4 block text-xs uppercase tracking-wide text-muted-foreground" htmlFor="res-notes">{bc("adm.res.notes")}</label>
      <textarea id="res-notes" rows={2} defaultValue={res.notes} onBlur={(e) => mutate((r) => ({ ...r, notes: e.target.value }), "notes")} className={inputCls} />

      <h3 className="mt-4 text-xs uppercase tracking-wide text-muted-foreground">{bc("bk.manage.payments")}</h3>
      {payments.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">{bc("bk.manage.none")}</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm">
          {payments.map((p) => (
            <li key={p.id} className="flex justify-between"><span>{dc(p.kind)} · {dc(p.status)}</span><span>{formatMinor(p.amountMinor, lang, p.currency)}</span></li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
