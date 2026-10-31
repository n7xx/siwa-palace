import { brandImageMetadata } from "@/lib/social-metadata";
import { Pencil, CircleCheck, Circle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { roomReferencePhotos } from "@/lib/room-reference-media";
import { makeId } from "@/lib/booking/engine";
import { useBc } from "@/lib/booking/copy";
import { useInterfaceCopy } from "@/lib/interface-copy";
import type { InventoryBlock, PhysicalRoom, RoomCategory } from "@/lib/booking/types";
import { Modal, LocalizedField, emptyL, inputCls, btnPrimary, btnOutline, btnDanger, useToast, Toast } from "@/components/admin/AdminUI";
import { importedText, useListingCopy } from '@/lib/booking-listing-copy';
import { listedRoom } from '@/lib/booking-listing';

export const Route = createFileRoute("/_authenticated/admin/inventory")({
  head: () => ({ meta: [
      ...brandImageMetadata(),{"title": "Rooms & inventory — Siwa Palace owner workspace"}, {"name": "description", "content": "Manage rooms & inventory in the local Siwa Palace demonstration workspace."}, {"property": "og:title", "content": "Rooms & inventory — Siwa Palace owner workspace"}, {"property": "og:description", "content": "Manage rooms & inventory in the local Siwa Palace demonstration workspace."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary_large_image"}, {"name": "robots", "content": "noindex"}] }),
  
  component: InventoryPage,
});

function InventoryPage() {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data, update } = useBooking();
  const [editCat, setEditCat] = useState<RoomCategory | null>(null);
  const [editRoom, setEditRoom] = useState<PhysicalRoom | null>(null);
  const [editBlock, setEditBlock] = useState<InventoryBlock | null>(null);
  const { msg, show } = useToast();

  const saveCat = (c: RoomCategory) => {
    update((d) => ({ ...d, categories: d.categories.some((x) => x.id === c.id) ? d.categories.map((x) => (x.id === c.id ? c : x)) : [...d.categories, c] }));
    setEditCat(null);
  };
  const saveRoom = (r: PhysicalRoom) => {
    update((d) => ({ ...d, rooms: d.rooms.some((x) => x.id === r.id) ? d.rooms.map((x) => (x.id === r.id ? r : x)) : [...d.rooms, r] }));
    setEditRoom(null);
  };
  const saveBlock = (b: InventoryBlock) => {
    update((d) => ({ ...d, blocks: [...d.blocks, b] }));
    setEditBlock(null);
  };

  return (
    <div>
      <h1 className="font-display text-3xl font-semibold">{bc("adm.inv.title")}</h1>

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl">{bc("adm.inv.categories")}</h2>
          <Button variant="ghost" className={btnPrimary} onClick={() => setEditCat({ id: makeId("cat"), name: emptyL(), description: emptyL(), maxOccupancy: 2, beds: "", amenities: [], photos: [], active: true })}>{bc("adm.inv.addCategory")}</Button>
        </div>
        <ul className="mt-3 grid gap-3 sm:grid-cols-2">
          {data.categories.map((c) => (
            <li key={c.id} className="overflow-hidden rounded-md border border-border bg-card p-4">
              <img src={c.photos[0] ?? roomReferencePhotos(c.maxOccupancy === 1 ? "single" : c.maxOccupancy === 2 ? "double" : "triple")[0]?.url} alt={importedText(c.name, lang)} className="mb-3 aspect-[16/7] w-full rounded-md object-cover"/>
              {!c.photos.length && <p className="mb-2 text-xs text-copper">{bc("bk.results.sample")} · {ui("Style reference, not the property")}</p>}
              <div className="flex items-center justify-between gap-2">
                <p className="font-medium">{importedText(c.name, lang) || c.id}{c.sample && <span className="mt-1 block text-xs font-normal text-copper">{bc("bk.results.sample")}</span>}</p>
                <div className="flex gap-2">
                  <Button variant="ghost" aria-label={bc("adm.inv.category")} title={bc("adm.inv.category")} className={btnOutline} onClick={() => setEditCat(c)}><Pencil size={16}/></Button>
                  <Button variant="ghost" title={bc("adm.pay.status")} aria-label={bc("adm.pay.status")} className={btnOutline} onClick={() => saveCat({ ...c, active: !c.active })}>{c.active ? <CircleCheck size={16}/> : <Circle size={16}/>}</Button>
                </div>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">{listedRoom(c.id) ? `${l(listedRoom(c.id)?.beds===2?'twoBeds':'threeBeds')} · ${l('roomNote')}` : `≤ ${c.maxOccupancy} · ${ui(c.beds)} · ${c.amenities.map(ui).join(', ')}`}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl">{bc("adm.inv.rooms")}</h2>
          <Button variant="ghost" className={btnPrimary} disabled={data.categories.length === 0} onClick={() => setEditRoom({ id: makeId("room"), categoryId: data.categories[0]?.id ?? "", label: "", active: true })}>{bc("adm.inv.addRoom")}</Button>
        </div>
        <ul className="mt-3 grid gap-3 sm:grid-cols-3">
          {data.rooms.map((r) => {
            const c = data.categories.find((x) => x.id === r.categoryId);
            return (
              <li key={r.id} className="rounded-md border border-border bg-card p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-medium">{r.label}{r.sample && <span className="mt-1 block text-xs font-normal text-copper">{bc("bk.results.sample")}</span>}</p>
                  <div className="flex gap-2">
                    <Button variant="ghost" aria-label={bc("adm.inv.label")} title={bc("adm.inv.label")} className={btnOutline} onClick={() => setEditRoom(r)}><Pencil size={16}/></Button>
                    <Button variant="ghost" title={bc("adm.pay.status")} aria-label={bc("adm.pay.status")} className={btnOutline} onClick={() => saveRoom({ ...r, active: !r.active })}>{r.active ? <CircleCheck size={16}/> : <Circle size={16}/>}</Button>
                  </div>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{c ? importedText(c.name, lang) : r.categoryId}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="mt-10">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl">{bc("adm.inv.blocks")}</h2>
          <Button variant="ghost" className={btnPrimary} disabled={data.rooms.length === 0} onClick={() => setEditBlock({ id: makeId("block"), roomId: data.rooms[0]?.id ?? "", start: "", end: "", reason: "" })}>{bc("adm.inv.addBlock")}</Button>
        </div>
        <ul className="mt-3 space-y-2">
          {data.blocks.map((b) => {
            const r = data.rooms.find((x) => x.id === b.roomId);
            return (
              <li key={b.id} className="flex items-center justify-between rounded-md border border-border bg-card px-4 py-2 text-sm">
                <span>{r?.label ?? b.roomId}: {b.start} → {b.end} — {b.reason === "Sample · routine maintenance" ? ui(b.reason) : b.reason}</span>
                <Button variant="ghost" className={btnDanger} onClick={() => { update((d) => ({ ...d, blocks: d.blocks.filter((x) => x.id !== b.id) })); show("✓"); }}><X size={16}/></Button>
              </li>
            );
          })}
        </ul>
      </section>

      {editCat && <CategoryModal cat={editCat} onSave={saveCat} onClose={() => setEditCat(null)} />}
      {editRoom && <RoomModal room={editRoom} onSave={saveRoom} onClose={() => setEditRoom(null)} />}
      {editBlock && <BlockModal block={editBlock} onSave={saveBlock} onClose={() => setEditBlock(null)} />}
      <Toast message={msg} />
    </div>
  );
}

function CategoryModal({ cat, onSave, onClose }: { cat: RoomCategory; onSave: (c: RoomCategory) => void; onClose: () => void }) {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const [c, setC] = useState(cat);
  return (
    <Modal title={bc("adm.inv.addCategory")} onClose={onClose}>
      <div className="space-y-4">
        <LocalizedField label={bc("adm.inv.category")} value={c.name} onChange={(v) => setC({ ...c, name: v })} />
        <LocalizedField label="Description" value={c.description} onChange={(v) => setC({ ...c, description: v })} multiline />
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">{bc("adm.inv.maxOcc")}
            <input type="number" min={1} max={10} className={inputCls} value={c.maxOccupancy} onChange={(e) => setC({ ...c, maxOccupancy: Number(e.target.value) })} /></label>
          <label className="text-sm">{bc("adm.inv.beds")}
            <input className={inputCls} value={c.beds} onChange={(e) => setC({ ...c, beds: e.target.value })} /></label>
        </div>
        <label className="block text-sm">{bc("adm.inv.amenities")}
          <input className={inputCls} value={c.amenities.map(ui).join(", ")} onChange={(e) => setC({ ...c, amenities: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} /></label>
        <Button variant="ghost" className={btnPrimary} disabled={!c.name.en.trim() || !Number.isInteger(c.maxOccupancy) || c.maxOccupancy < 1 || c.maxOccupancy > 10} onClick={() => onSave(c)}>{bc("adm.rates.saved").replace(".", "") || "Save"}</Button>
      </div>
    </Modal>
  );
}

function RoomModal({ room, onSave, onClose }: { room: PhysicalRoom; onSave: (r: PhysicalRoom) => void; onClose: () => void }) {
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useBooking();
  const [r, setR] = useState(room);
  return (
    <Modal title={bc("adm.inv.addRoom")} onClose={onClose}>
      <div className="space-y-4">
        <label className="block text-sm">{bc("adm.inv.label")}
          <input className={inputCls} value={r.label} onChange={(e) => setR({ ...r, label: e.target.value })} /></label>
        <label className="block text-sm">{bc("adm.inv.category")}
          <select className={inputCls} value={r.categoryId} onChange={(e) => setR({ ...r, categoryId: e.target.value })}>
            {data.categories.map((c) => <option key={c.id} value={c.id}>{importedText(c.name, lang) || c.id}</option>)}
          </select></label>
        <Button variant="ghost" className={btnPrimary} disabled={!r.label.trim()} onClick={() => onSave(r)}>Save</Button>
      </div>
    </Modal>
  );
}

function BlockModal({ block, onSave, onClose }: { block: InventoryBlock; onSave: (b: InventoryBlock) => void; onClose: () => void }) {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const { data } = useBooking();
  const [b, setB] = useState(block);
  const valid = b.start && b.end > b.start && b.reason.trim();
  return (
    <Modal title={bc("adm.inv.addBlock")} onClose={onClose}>
      <div className="space-y-4">
        <label className="block text-sm">{bc("adm.res.room")}
          <select className={inputCls} value={b.roomId} onChange={(e) => setB({ ...b, roomId: e.target.value })}>
            {data.rooms.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">{bc("adm.inv.from")}
            <input type="date" className={inputCls} value={b.start} onChange={(e) => setB({ ...b, start: e.target.value })} /></label>
          <label className="text-sm">{bc("adm.inv.to")}
            <input type="date" className={inputCls} value={b.end} onChange={(e) => setB({ ...b, end: e.target.value })} /></label>
        </div>
        <label className="block text-sm">{bc("adm.inv.reason")}
          <input className={inputCls} value={b.reason === "Sample · routine maintenance" ? ui(b.reason) : b.reason} onChange={(e) => setB({ ...b, reason: e.target.value })} /></label>
        <Button variant="ghost" className={btnPrimary} disabled={!valid} onClick={() => onSave(b)}>Save</Button>
      </div>
    </Modal>
  );
}
