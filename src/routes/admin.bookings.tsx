import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useI18n, pick } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";
import { availableUnits, bookingTotal, makeReference } from "@/lib/store";
import { formatDate, formatMoney } from "@/lib/currency";
import type { Booking, BookingStatus, PaymentState } from "@/lib/types";
import { Modal, ConfirmDialog, Toast, useToast, inputCls, btnPrimary, btnOutline, btnDanger } from "@/components/admin/AdminUI";

export const Route = createFileRoute("/admin/bookings")({
  head: () => ({ meta: [
      ...brandImageMetadata(),{"title": "Legacy bookings — Siwa Palace owner workspace"}, {"name": "description", "content": "Manage legacy bookings in the local Siwa Palace demonstration workspace."}, {"property": "og:title", "content": "Legacy bookings — Siwa Palace owner workspace"}, {"property": "og:description", "content": "Manage legacy bookings in the local Siwa Palace demonstration workspace."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary_large_image"}, {"name": "robots", "content": "noindex"}] }),
  
  component: AdminBookings,
});

const STATUSES: BookingStatus[] = ["pending", "confirmed", "cancelled"];
const PAYS: PaymentState[] = ["not_paid", "simulated_paid", "demo_failed", "pay_at_property"];

function blank(roomId: string): Booking {
  const d = new Date(); d.setDate(d.getDate() + 1);
  const o = new Date(); o.setDate(o.getDate() + 3);
  return {
    id: crypto.randomUUID(), reference: makeReference(), roomId,
    checkIn: d.toISOString().slice(0, 10), checkOut: o.toISOString().slice(0, 10),
    adults: 1, children: 0, rooms: 1, guestName: "", guestEmail: "", guestPhone: "", notes: "",
    status: "pending", paymentState: "not_paid", paymentMethod: "pay_at_property",
    totalEGP: 0, nights: 0, createdAt: new Date().toISOString(), source: "manual",
  };
}

function AdminBookings() {
  const ui = useInterfaceCopy();
  const { t, lang, currency } = useI18n();
  const { data, update } = useStore();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<BookingStatus | "all">("all");
  const [roomF, setRoomF] = useState("all");
  const [dateF, setDateF] = useState("");
  const [editing, setEditing] = useState<Booking | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [viewing, setViewing] = useState<Booking | null>(null);
  const [toDelete, setToDelete] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const fm = (n: number) => formatMoney(n, currency, data.settings.demoRates, lang);

  const list = data.bookings
    .filter((b) => status === "all" || b.status === status)
    .filter((b) => roomF === "all" || b.roomId === roomF)
    .filter((b) => !dateF || (b.checkIn <= dateF && b.checkOut > dateF))
    .filter((b) => !q || b.reference.toLowerCase().includes(q.toLowerCase()) || b.guestName.toLowerCase().includes(q.toLowerCase()) || b.guestEmail.includes(q.toLowerCase()))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const save = () => {
    if (!editing) return;
    const room = data.rooms.find((r) => r.id === editing.roomId);
    if (!room) { setError(t("error.generic")); return; }
    if (editing.checkOut <= editing.checkIn) { setError(t("booking.invalidDates")); return; }
    if (!editing.guestName.trim() || !editing.guestEmail.trim()) { setError(t("booking.requiredFields")); return; }
    if (editing.adults + editing.children > room.capacity * editing.rooms) { setError(t("booking.invalidGuests")); return; }
    if (editing.status !== "cancelled" && availableUnits(room, data.bookings, editing.checkIn, editing.checkOut, editing.id) < editing.rooms) {
      setError(t("booking.noAvailability")); return;
    }
    const p = bookingTotal(room, editing.checkIn, editing.checkOut, editing.rooms, data.settings);
    const rec = { ...editing, guestEmail: editing.guestEmail.trim().toLowerCase(), totalEGP: p.total, nights: p.nights };
    update((d) => ({ ...d, bookings: isNew ? [...d.bookings, rec] : d.bookings.map((b) => (b.id === rec.id ? rec : b)) }));
    setEditing(null); setError(""); toast.show(t("admin.settingsSaved"));
  };

  const setStatusFor = (b: Booking, s: BookingStatus) => {
    if (s !== "cancelled" && b.status === "cancelled") {
      const room = data.rooms.find((r) => r.id === b.roomId);
      if (room && availableUnits(room, data.bookings, b.checkIn, b.checkOut, b.id) < b.rooms) {
        toast.show(t("booking.noAvailability")); return;
      }
    }
    update((d) => ({ ...d, bookings: d.bookings.map((x) => (x.id === b.id ? { ...x, status: s } : x)) }));
  };

  const roomName = (id: string) => { const r = data.rooms.find((x) => x.id === id); return r ? pick(r.name, lang) : id; };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">{t("admin.bookings")}</h1>
        <Button variant="ghost" className={btnPrimary} disabled={data.rooms.length === 0}
          onClick={() => { setEditing(blank(data.rooms[0]?.id ?? "")); setIsNew(true); setError(""); }}>+ {t("admin.newBooking")}</Button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <input className={`${inputCls} max-w-xs`} placeholder={`${t("admin.reference")} / ${t("admin.guest")}`} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={`${inputCls} w-auto`} value={status} onChange={(e) => setStatus(e.target.value as BookingStatus | "all")} aria-label={t("common.status")}>
          <option value="all">{t("common.all")}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t(`booking.status.${s}`)}</option>)}
        </select>
        <select className={`${inputCls} w-auto`} value={roomF} onChange={(e) => setRoomF(e.target.value)} aria-label={t("admin.room")}>
          <option value="all">{t("common.all")}</option>
          {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.id}</option>)}
        </select>
        <input type="date" className={`${inputCls} w-auto`} value={dateF} onChange={(e) => setDateF(e.target.value)} aria-label={t("admin.dates")} />
      </div>

      <div className="mt-6 overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-secondary text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-3 py-2 text-start">{t("admin.reference")}</th>
              <th className="px-3 py-2 text-start">{t("admin.guest")}</th>
              <th className="px-3 py-2 text-start">{t("admin.room")}</th>
              <th className="px-3 py-2 text-start">{t("admin.dates")}</th>
              <th className="px-3 py-2 text-start">{t("common.total")}</th>
              <th className="px-3 py-2 text-start">{t("common.status")}</th>
              <th className="px-3 py-2 text-end">{t("common.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((b) => (
              <tr key={b.id} className="border-t border-border">
                <td className="px-3 py-2 font-mono text-xs">{b.reference}<span className="ms-1 rounded bg-secondary px-1 text-[10px] uppercase">{b.source}</span></td>
                <td className="px-3 py-2">{b.guestName}<div className="text-xs text-muted-foreground">{b.guestEmail}</div></td>
                <td className="px-3 py-2">{roomName(b.roomId)}</td>
                <td className="px-3 py-2 whitespace-nowrap">{formatDate(b.checkIn, lang)} → {formatDate(b.checkOut, lang)}</td>
                <td className="px-3 py-2">{fm(b.totalEGP)}</td>
                <td className="px-3 py-2">
                  <select className="rounded-sm border border-input bg-card px-1.5 py-1 text-xs" value={b.status} onChange={(e) => setStatusFor(b, e.target.value as BookingStatus)} aria-label={t("admin.changeStatus")}>
                    {STATUSES.map((s) => <option key={s} value={s}>{t(`booking.status.${s}`)}</option>)}
                  </select>
                </td>
                <td className="space-x-1 px-3 py-2 text-end whitespace-nowrap">
                  <Button variant="ghost" className={btnOutline} onClick={() => setViewing(b)}>{t("common.viewDetails")}</Button>
                  <Button variant="ghost" className={btnOutline} onClick={() => { setEditing({ ...b }); setIsNew(false); setError(""); }}>{t("common.edit")}</Button>
                  <Button variant="ghost" className={btnDanger} onClick={() => setToDelete(b)}>{t("common.delete")}</Button>
                </td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">—</td></tr>}
          </tbody>
        </table>
      </div>

      {viewing && (
        <Modal title={viewing.reference} onClose={() => setViewing(null)}>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <dt className="text-muted-foreground">{t("admin.guest")}</dt><dd>{viewing.guestName}</dd>
            <dt className="text-muted-foreground">{t("booking.guestEmail")}</dt><dd>{viewing.guestEmail}</dd>
            <dt className="text-muted-foreground">{t("booking.guestPhone")}</dt><dd>{viewing.guestPhone || "—"}</dd>
            <dt className="text-muted-foreground">{t("admin.room")}</dt><dd>{roomName(viewing.roomId)} ({viewing.roomId})</dd>
            <dt className="text-muted-foreground">{t("admin.dates")}</dt><dd>{formatDate(viewing.checkIn, lang)} → {formatDate(viewing.checkOut, lang)} ({viewing.nights} {t("common.nights")})</dd>
            <dt className="text-muted-foreground">{t("common.guests")}</dt><dd>{viewing.adults} + {viewing.children} · {viewing.rooms} {t("common.rooms")}</dd>
            <dt className="text-muted-foreground">{t("common.status")}</dt><dd>{t(`booking.status.${viewing.status}`)}</dd>
            <dt className="text-muted-foreground">{t("booking.paymentMethod")}</dt><dd>{t(`booking.pay.${viewing.paymentState}`)}</dd>
            <dt className="text-muted-foreground">{t("common.total")}</dt><dd className="font-semibold">{fm(viewing.totalEGP)}</dd>
            <dt className="text-muted-foreground">{ui('Source')}</dt><dd>{ui(viewing.source === "manual" ? "Manual (owner)" : "Simulated guest booking")}</dd>
            <dt className="text-muted-foreground">{ui('Created')}</dt><dd>{new Date(viewing.createdAt).toLocaleString(lang)}</dd>
            {viewing.notes && <><dt className="text-muted-foreground">{t("booking.notes")}</dt><dd>{viewing.notes}</dd></>}
          </dl>
        </Modal>
      )}

      {editing && (
        <Modal title={isNew ? t("admin.newBooking") : `${t("common.edit")} ${editing.reference}`} onClose={() => setEditing(null)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm sm:col-span-2">{t("admin.room")}
              <select className={inputCls} value={editing.roomId} onChange={(e) => setEditing({ ...editing, roomId: e.target.value })}>
                {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.id} — {pick(r.name, lang)} ({r.capacity})</option>)}
              </select></label>
            <label className="text-sm">{t("common.checkIn")}<input type="date" className={inputCls} value={editing.checkIn} onChange={(e) => setEditing({ ...editing, checkIn: e.target.value })} /></label>
            <label className="text-sm">{t("common.checkOut")}<input type="date" className={inputCls} value={editing.checkOut} onChange={(e) => setEditing({ ...editing, checkOut: e.target.value })} /></label>
            <label className="text-sm">{t("common.adults")}<input type="number" min={1} className={inputCls} value={editing.adults} onChange={(e) => setEditing({ ...editing, adults: Number(e.target.value) })} /></label>
            <label className="text-sm">{t("common.children")}<input type="number" min={0} className={inputCls} value={editing.children} onChange={(e) => setEditing({ ...editing, children: Number(e.target.value) })} /></label>
            <label className="text-sm">{t("common.rooms")}<input type="number" min={1} className={inputCls} value={editing.rooms} onChange={(e) => setEditing({ ...editing, rooms: Number(e.target.value) })} /></label>
            <label className="text-sm">{t("common.status")}
              <select className={inputCls} value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as BookingStatus })}>
                {STATUSES.map((s) => <option key={s} value={s}>{t(`booking.status.${s}`)}</option>)}
              </select></label>
            <label className="text-sm sm:col-span-2">{t("booking.paymentMethod")}
              <select className={inputCls} value={editing.paymentState} onChange={(e) => setEditing({ ...editing, paymentState: e.target.value as PaymentState })}>
                {PAYS.map((p) => <option key={p} value={p}>{t(`booking.pay.${p}`)}</option>)}
              </select></label>
            <label className="text-sm">{t("booking.guestName")} *<input className={inputCls} value={editing.guestName} onChange={(e) => setEditing({ ...editing, guestName: e.target.value })} /></label>
            <label className="text-sm">{t("booking.guestEmail")} *<input type="email" className={inputCls} value={editing.guestEmail} onChange={(e) => setEditing({ ...editing, guestEmail: e.target.value })} /></label>
            <label className="text-sm">{t("booking.guestPhone")}<input className={inputCls} value={editing.guestPhone} onChange={(e) => setEditing({ ...editing, guestPhone: e.target.value })} /></label>
            <label className="text-sm">{t("booking.notes")}<input className={inputCls} value={editing.notes} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /></label>
          </div>
          {error && <p className="mt-3 text-sm text-destructive" role="alert">{error}</p>}
          <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="ghost" className={btnOutline} onClick={() => setEditing(null)}>{t("common.cancel")}</Button>
            <Button variant="ghost" className={btnPrimary} onClick={save}>{t("common.save")}</Button>
          </div>
        </Modal>
      )}

      {toDelete && (
        <ConfirmDialog message={`${t("admin.deleteConfirm")} (${toDelete.reference})`} onCancel={() => setToDelete(null)}
          onConfirm={() => { update((d) => ({ ...d, bookings: d.bookings.filter((b) => b.id !== toDelete.id) })); setToDelete(null); }} />
      )}
      <Toast message={toast.msg} />
    </div>
  );
}
