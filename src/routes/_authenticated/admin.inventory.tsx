import { brandImageMetadata } from "@/lib/social-metadata";
import { useOpsCopy } from "@/lib/ops-copy";
import {
  Pencil,
  CircleCheck,
  Circle,
  X,
  Plus,
  Layers,
  BedDouble,
  Wrench,
  CalendarOff,
  DoorOpen,
  Users,
} from "lucide-react";
import { Badge, EmptyState, PageHeader, Panel, StatCard } from "@/components/admin/DashboardUI";
import { dashboardCount, useDashboardCopy } from "@/lib/dashboard-copy";
import { formatNumber } from "@/lib/locales";
import { formatDate } from "@/lib/currency";
import { ownerLabel } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { roomReferencePhotos } from "@/lib/room-reference-media";
import { classifyPersistedMedia } from "@/lib/legacy-media";
import { isSellableRoom, makeId, todayISO } from "@/lib/booking/engine";
import { useBc } from "@/lib/booking/copy";
import { useInterfaceCopy } from "@/lib/interface-copy";
import type { InventoryBlock, PhysicalRoom, RoomCategory } from "@/lib/booking/types";
import {
  ConfirmDialog,
  Modal,
  LocalizedField,
  emptyL,
  inputCls,
  btnPrimary,
  btnOutline,
  btnDanger,
  useToast,
  Toast,
} from "@/components/admin/AdminUI";
import { importedText, useListingCopy } from "@/lib/booking-listing-copy";
import { listedRoom } from "@/lib/booking-listing";
import { BookingVisibilityNote } from "@/components/admin/BookingVisibilityNote";

export const Route = createFileRoute("/_authenticated/admin/inventory")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Rooms & inventory — Siwa Palace owner workspace" },
      {
        name: "description",
        content: "Manage rooms & inventory in the local Siwa Palace demonstration workspace.",
      },
      { property: "og:title", content: "Rooms & inventory — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Manage rooms & inventory in the local Siwa Palace demonstration workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),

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
  const [pendingDeleteBlock, setPendingDeleteBlock] = useState<InventoryBlock | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const { msg, show } = useToast();

  const o = useOpsCopy();
  const dc = useDashboardCopy();
  const done = (ok: boolean) => show(ok ? o("saved") : o("failedSave"));
  const guarded = async (fn: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const saveCat = (c: RoomCategory) =>
    guarded(async () => {
      const r = await update((d) => ({
        ...d,
        categories: d.categories.some((x) => x.id === c.id)
          ? d.categories.map((x) => (x.id === c.id ? c : x))
          : [...d.categories, c],
      }));
      done(r.ok);
      if (r.ok) setEditCat(null);
    });
  const saveRoom = (room: PhysicalRoom) =>
    guarded(async () => {
      const r = await update((d) => ({
        ...d,
        rooms: d.rooms.some((x) => x.id === room.id)
          ? d.rooms.map((x) => (x.id === room.id ? room : x))
          : [...d.rooms, room],
      }));
      done(r.ok);
      if (r.ok) setEditRoom(null);
    });
  const saveBlock = (b: InventoryBlock) =>
    guarded(async () => {
      const r = await update((d) => ({ ...d, blocks: [...d.blocks, b] }));
      done(r.ok);
      if (r.ok) setEditBlock(null);
    });
  const deleteBlock = (b: InventoryBlock) =>
    guarded(async () => {
      const r = await update((d) => ({ ...d, blocks: d.blocks.filter((x) => x.id !== b.id) }));
      done(r.ok);
      setPendingDeleteBlock(null);
    });

  const today = todayISO();
  const inService = data.rooms.filter(isSellableRoom).length;
  const outOfService = data.rooms.filter((r) => r.active && !isSellableRoom(r)).length;
  const closedToday = new Set(
    data.blocks.filter((b) => b.start <= today && b.end > today).map((b) => b.roomId),
  ).size;
  const fmt = (d: string) => formatDate(d, lang);
  const sortedBlocks = [...data.blocks].sort((a, b) => a.start.localeCompare(b.start));

  return (
    <div className="space-y-6">
      <PageHeader title={bc("adm.inv.title")} description={dc("liveHint")} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={dc("roomTypes")}
          value={`${data.categories.filter((c) => c.active).length} / ${data.categories.length}`}
          hint={bc("adm.inv.active")}
          icon={Layers}
          tone="neutral"
        />
        <StatCard label={dc("inService")} value={inService} icon={BedDouble} />
        <StatCard
          label={dc("outOfService")}
          value={outOfService}
          icon={Wrench}
          tone={outOfService ? "danger" : "neutral"}
        />
        <StatCard
          label={dc("closedNow")}
          value={closedToday}
          icon={CalendarOff}
          tone={closedToday ? "copper" : "neutral"}
        />
      </div>

      <Panel
        title={bc("adm.inv.categories")}
        icon={Layers}
        action={
          <Button
            size="sm"
            onClick={() =>
              setEditCat({
                id: makeId("cat"),
                name: emptyL(),
                description: emptyL(),
                maxOccupancy: 2,
                beds: "",
                amenities: [],
                photos: [],
                active: true,
              })
            }
          >
            <Plus />
            {bc("adm.inv.addCategory")}
          </Button>
        }
      >
        <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {data.categories.map((c) => {
            const units = data.rooms.filter((r) => r.categoryId === c.id);
            const realPhoto = c.photos
              .map((url) => classifyPersistedMedia(url, false))
              .find((media) => media.url && !media.isPlaceholder);
            return (
              <li
                key={c.id}
                className={`flex flex-col overflow-hidden rounded-xl border border-border bg-background/40 transition-shadow hover:shadow-md ${c.active ? "" : "opacity-75"}`}
              >
                <div className="relative">
                  <img
                    src={
                      realPhoto?.url ??
                      roomReferencePhotos(
                        c.maxOccupancy === 1
                          ? "single"
                          : c.maxOccupancy === 2
                            ? "double"
                            : "triple",
                      )[0]?.url
                    }
                    alt={realPhoto ? importedText(c.name, lang) : ""}
                    className="aspect-[16/8] w-full object-cover"
                    loading="lazy"
                  />
                  <span className="absolute start-3 top-3 rounded-full bg-card shadow-sm">
                    <Badge tone={c.active ? "primary" : "neutral"} dot>
                      {c.active ? bc("adm.inv.active") : "—"}
                    </Badge>
                  </span>
                  {!realPhoto && (
                    <span className="absolute bottom-0 inset-x-0 bg-ink/70 px-3 py-1 text-[11px] text-ink-foreground">
                      {ui("Placeholder — awaiting owner photos")}
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{importedText(c.name, lang) || c.id}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <Users size={12} className="me-1 inline" />≤ {c.maxOccupancy} ·{" "}
                        {formatNumber(lang, units.filter(isSellableRoom).length)}/{" "}
                        {dashboardCount(lang, units.length, "units")}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={bc("adm.inv.category")}
                        title={bc("adm.inv.category")}
                        onClick={() => setEditCat(c)}
                      >
                        <Pencil size={16} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        title={bc("adm.pay.status")}
                        aria-label={bc("adm.pay.status")}
                        disabled={busy}
                        onClick={() => void saveCat({ ...c, active: !c.active })}
                      >
                        {c.active ? (
                          <CircleCheck size={16} className="text-primary" />
                        ) : (
                          <Circle size={16} />
                        )}
                      </Button>
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                    {listedRoom(c.id)
                      ? `${l(listedRoom(c.id)?.beds === 2 ? "twoBeds" : "threeBeds")} · ${l("roomNote")}`
                      : [ownerLabel(lang, c.beds), ...c.amenities.map((a) => ownerLabel(lang, a))]
                          .filter(Boolean)
                          .join(" · ")}
                  </p>
                  <div className="mt-auto pt-3">
                    <BookingVisibilityNote categoryId={c.id} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {data.categories.length === 0 && (
          <EmptyState icon={Layers} title={bc("adm.inv.categories")} />
        )}
      </Panel>

      <Panel
        title={bc("adm.inv.rooms")}
        icon={DoorOpen}
        bodyClassName="p-0"
        action={
          <Button
            size="sm"
            disabled={data.categories.length === 0}
            onClick={() =>
              setEditRoom({
                id: makeId("room"),
                categoryId: data.categories[0]?.id ?? "",
                label: "",
                active: true,
                status: "in_service",
                notes: "",
              })
            }
          >
            <Plus />
            {bc("adm.inv.addRoom")}
          </Button>
        }
      >
        {data.rooms.length === 0 ? (
          <EmptyState icon={DoorOpen} title={dc("noRoomsYet")} />
        ) : (
          <div className="admin-scroll overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr>
                  <th>{bc("adm.inv.label")}</th>
                  <th>{bc("adm.inv.category")}</th>
                  <th>{bc("adm.pay.status")}</th>
                  <th className="text-end">
                    <span className="sr-only">{bc("adm.inv.label")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.rooms.map((r) => {
                  const c = data.categories.find((x) => x.id === r.categoryId);
                  const closed = data.blocks.find(
                    (b) => b.roomId === r.id && b.start <= today && b.end > today,
                  );
                  const st = r.status ?? "in_service";
                  return (
                    <tr key={r.id} className={r.active ? "" : "opacity-60"}>
                      <td>
                        <p className="font-medium">{r.label}</p>
                        {r.notes && <p className="text-xs text-muted-foreground">{r.notes}</p>}
                      </td>
                      <td>{c ? importedText(c.name, lang) : r.categoryId}</td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <Badge
                            tone={
                              !r.active ? "neutral" : st === "in_service" ? "primary" : "danger"
                            }
                            dot
                          >
                            {r.active ? o(`rs_${st}`) : "—"}
                          </Badge>
                          {closed && (
                            <Badge tone="copper">
                              {dc("closedNow")} → {fmt(closed.end)}
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="text-end whitespace-nowrap">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={bc("adm.inv.label")}
                          title={bc("adm.inv.label")}
                          onClick={() => setEditRoom(r)}
                        >
                          <Pencil size={16} />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title={bc("adm.pay.status")}
                          aria-label={bc("adm.pay.status")}
                          disabled={busy}
                          onClick={() => void saveRoom({ ...r, active: !r.active })}
                        >
                          {r.active ? (
                            <CircleCheck size={16} className="text-primary" />
                          ) : (
                            <Circle size={16} />
                          )}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title={bc("adm.inv.blocks")}
        icon={CalendarOff}
        bodyClassName="p-2"
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={data.rooms.length === 0}
            onClick={() =>
              setEditBlock({
                id: makeId("block"),
                roomId: data.rooms[0]?.id ?? "",
                start: "",
                end: "",
                reason: "",
              })
            }
          >
            <Plus />
            {bc("adm.inv.addBlock")}
          </Button>
        }
      >
        {sortedBlocks.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">{dc("noBlocks")}</p>
        ) : (
          <ul>
            {sortedBlocks.map((b) => {
              const r = data.rooms.find((x) => x.id === b.roomId);
              const phase = b.end <= today ? "ended" : b.start <= today ? "activeNow" : "upcoming";
              return (
                <li
                  key={b.id}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-secondary/60"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-copper/15 text-copper">
                    <CalendarOff size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {r?.label ?? b.roomId} · {fmt(b.start)} → {fmt(b.end)}
                    </p>
                    {b.reason && (
                      <p className="truncate text-xs text-muted-foreground">{b.reason}</p>
                    )}
                  </div>
                  <Badge tone={phase === "activeNow" ? "copper" : "neutral"}>{dc(phase)}</Badge>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    aria-label={bc("adm.inv.blocks")}
                    disabled={busy}
                    onClick={() => setPendingDeleteBlock(b)}
                  >
                    <X size={16} />
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {editCat && (
        <CategoryModal
          cat={editCat}
          onSave={(c) => void saveCat(c)}
          onClose={() => setEditCat(null)}
        />
      )}
      {editRoom && (
        <RoomModal
          room={editRoom}
          onSave={(r) => void saveRoom(r)}
          onClose={() => setEditRoom(null)}
        />
      )}
      {editBlock && (
        <BlockModal
          block={editBlock}
          onSave={(b) => void saveBlock(b)}
          onClose={() => setEditBlock(null)}
        />
      )}
      {pendingDeleteBlock && (
        <ConfirmDialog
          message={`${bc("adm.inv.blocks")} — ${data.rooms.find((x) => x.id === pendingDeleteBlock.roomId)?.label ?? pendingDeleteBlock.roomId} · ${fmt(pendingDeleteBlock.start)} → ${fmt(pendingDeleteBlock.end)}`}
          busy={busy}
          onCancel={() => setPendingDeleteBlock(null)}
          onConfirm={() => void deleteBlock(pendingDeleteBlock)}
        />
      )}
      <Toast message={msg} />
    </div>
  );
}

function CategoryModal({
  cat,
  onSave,
  onClose,
}: {
  cat: RoomCategory;
  onSave: (c: RoomCategory) => void;
  onClose: () => void;
}) {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const o = useOpsCopy();
  const [c, setC] = useState(cat);
  return (
    <Modal title={bc("adm.inv.addCategory")} onClose={onClose}>
      <div className="space-y-4">
        <LocalizedField
          label={bc("adm.inv.category")}
          value={c.name}
          onChange={(v) => setC({ ...c, name: v })}
        />
        <LocalizedField
          label="Description"
          value={c.description}
          onChange={(v) => setC({ ...c, description: v })}
          multiline
        />
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">
            {bc("adm.inv.maxOcc")}
            <input
              type="number"
              min={1}
              max={10}
              className={inputCls}
              value={c.maxOccupancy}
              onChange={(e) => setC({ ...c, maxOccupancy: Number(e.target.value) })}
            />
          </label>
          <label className="text-sm">
            {bc("adm.inv.beds")}
            <input
              autoComplete="off"
              maxLength={200}
              className={inputCls}
              value={c.beds}
              onChange={(e) => setC({ ...c, beds: e.target.value })}
            />
          </label>
        </div>
        <label className="block text-sm">
          {bc("adm.inv.amenities")}
          <input
            className={inputCls}
            value={c.amenities.map(ui).join(", ")}
            onChange={(e) =>
              setC({
                ...c,
                amenities: e.target.value
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
        </label>
        <Button
          variant="ghost"
          className={btnPrimary}
          disabled={
            !c.name.en.trim() ||
            !Number.isInteger(c.maxOccupancy) ||
            c.maxOccupancy < 1 ||
            c.maxOccupancy > 10
          }
          onClick={() => onSave(c)}
        >
          {o("save")}
        </Button>
      </div>
    </Modal>
  );
}

function RoomModal({
  room,
  onSave,
  onClose,
}: {
  room: PhysicalRoom;
  onSave: (r: PhysicalRoom) => void;
  onClose: () => void;
}) {
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useBooking();
  const o = useOpsCopy();
  const [r, setR] = useState(room);
  return (
    <Modal title={bc("adm.inv.addRoom")} onClose={onClose}>
      <div className="space-y-4">
        <label className="block text-sm">
          {bc("adm.inv.label")}
          <input
            autoComplete="off"
            maxLength={120}
            className={inputCls}
            value={r.label}
            onChange={(e) => setR({ ...r, label: e.target.value })}
          />
        </label>
        <label className="block text-sm">
          {bc("adm.inv.category")}
          <select
            className={inputCls}
            value={r.categoryId}
            onChange={(e) => setR({ ...r, categoryId: e.target.value })}
          >
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {importedText(c.name, lang) || c.id}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          {o("roomStatus")}
          <select
            className={inputCls}
            value={r.status ?? "in_service"}
            onChange={(e) =>
              setR({ ...r, status: e.target.value as NonNullable<PhysicalRoom["status"]> })
            }
          >
            {(["in_service", "maintenance", "out_of_service"] as const).map((v) => (
              <option key={v} value={v}>
                {o(`rs_${v}`)}
              </option>
            ))}
          </select>
          {(r.status ?? "in_service") !== "in_service" && (
            <span className="mt-1 block text-xs text-muted-foreground">{o("notSellable")}</span>
          )}
        </label>
        <label className="block text-sm">
          {o("roomNotes")}
          <input
            className={inputCls}
            maxLength={500}
            value={r.notes ?? ""}
            onChange={(e) => setR({ ...r, notes: e.target.value })}
          />
        </label>
        <Button
          variant="ghost"
          className={btnPrimary}
          disabled={!r.label.trim()}
          onClick={() => onSave(r)}
        >
          {o("save")}
        </Button>
      </div>
    </Modal>
  );
}

function BlockModal({
  block,
  onSave,
  onClose,
}: {
  block: InventoryBlock;
  onSave: (b: InventoryBlock) => void;
  onClose: () => void;
}) {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const { data } = useBooking();
  const [b, setB] = useState(block);
  const o = useOpsCopy();
  const valid = b.start && b.end > b.start && b.reason.trim();
  return (
    <Modal title={bc("adm.inv.addBlock")} onClose={onClose}>
      <div className="space-y-4">
        <label className="block text-sm">
          {bc("adm.res.room")}
          <select
            className={inputCls}
            value={b.roomId}
            onChange={(e) => setB({ ...b, roomId: e.target.value })}
          >
            {data.rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">
            {bc("adm.inv.from")}
            <input
              type="date"
              className={inputCls}
              value={b.start}
              onChange={(e) => setB({ ...b, start: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {bc("adm.inv.to")}
            <input
              type="date"
              className={inputCls}
              value={b.end}
              onChange={(e) => setB({ ...b, end: e.target.value })}
            />
          </label>
        </div>
        <label className="block text-sm">
          {bc("adm.inv.reason")}
          <input
            autoComplete="off"
            maxLength={300}
            className={inputCls}
            value={b.reason}
            onChange={(e) => setB({ ...b, reason: e.target.value })}
          />
        </label>
        <Button variant="ghost" className={btnPrimary} disabled={!valid} onClick={() => onSave(b)}>
          {o("save")}
        </Button>
      </div>
    </Modal>
  );
}
