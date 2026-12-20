import { brandImageMetadata } from "@/lib/social-metadata";
import { useOpsCopy } from "@/lib/ops-copy";
import {
  Pencil,
  CircleCheck,
  Circle,
  Plus,
  Layers,
  BedDouble,
  Wrench,
  CalendarOff,
  DoorOpen,
  Users,
  Trash2,
} from "lucide-react";
import { Badge, EmptyState, PageHeader, Panel, StatCard } from "@/components/admin/DashboardUI";
import { dashboardCount, useDashboardCopy } from "@/lib/dashboard-copy";
import { formatNumber } from "@/lib/locales";
import { formatDate } from "@/lib/currency";
import { ownerLabel } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { formValuesEqual } from "@/lib/admin-form-sync";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { useStaffRole } from "@/lib/backend/roles";
import { roomReferencePhotos } from "@/lib/room-reference-media";
import { classifyPersistedMedia } from "@/lib/legacy-media";
import { closureCoversRoom, isSellableRoom, makeId, todayISO } from "@/lib/booking/engine";
import { useBc } from "@/lib/booking/copy";
import { useInterfaceCopy } from "@/lib/interface-copy";
import type { InventoryBlock, PhysicalRoom, RoomCategory } from "@/lib/booking/types";
import {
  ConfirmDialog,
  FieldError,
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
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { inExportRange } from "@/lib/admin-export";
import {
  AvailabilityCalendar,
  SelectAllToggle,
  type CalendarClosureTarget,
} from "@/components/admin/AvailabilityCalendar";
import {
  clientSaveError,
  showSaveErrorToast,
  type SaveErrorInfo,
  type SaveResult,
} from "@/lib/save-errors";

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

export function InventoryPage({ mode = "inventory" }: { mode?: "inventory" | "closures" } = {}) {
  const closuresMode = mode === "closures";
  useEffect(() => {
    if (!closuresMode && window.location.hash === "#room-closures")
      window.location.replace("/admin/closures");
  }, [closuresMode]);
  const ui = useInterfaceCopy();
  const bc = useBc();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data, update } = useBooking();
  const { canWrite } = useStaffRole();
  const [editCat, setEditCat] = useState<RoomCategory | null>(null);
  const [editRoom, setEditRoom] = useState<PhysicalRoom | null>(null);
  const [editBlock, setEditBlock] = useState<InventoryBlock | null>(null);
  const [pendingDeleteBlock, setPendingDeleteBlock] = useState<InventoryBlock | null>(null);
  const [selectedBlocks, setSelectedBlocks] = useState<Set<string>>(new Set());
  const [pendingReopenSelected, setPendingReopenSelected] = useState(false);
  const [pendingDeleteRoom, setPendingDeleteRoom] = useState<PhysicalRoom | null>(null);
  const [pendingDeleteCategory, setPendingDeleteCategory] = useState<RoomCategory | null>(null);
  const [blockedDeleteCategory, setBlockedDeleteCategory] = useState<RoomCategory | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const { msg, show } = useToast();

  const o = useOpsCopy();
  const dc = useDashboardCopy();
  const guarded = async (fn: () => Promise<SaveResult>): Promise<SaveResult | null> => {
    if (busyRef.current) return null;
    busyRef.current = true;
    setBusy(true);
    try {
      return await fn();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const finish = (r: SaveResult | null, context: string, modal = false, success?: string) => {
    if (!r) return r;
    if (r.ok) show(r.recovered ? dc("categorySavedRefresh") : (success ?? o("saved")));
    // Modal saves render the refusal under its field; only a refusal
    // with no known field also gets the one exact toast.
    else if (!modal || Object.keys(r.error.fieldErrors).length === 0) {
      showSaveErrorToast(r.error, lang, { context });
    }
    return r;
  };
  const duplicateCategory = (c: RoomCategory): SaveResult | null => {
    for (const [locale, value] of Object.entries(c.name)) {
      const normalized = value.trim().toLowerCase();
      if (!normalized) continue;
      const clash = data.categories.some(
        (x) =>
          x.id !== c.id &&
          (x.name as Record<string, string>)[locale]?.trim().toLowerCase() === normalized,
      );
      if (clash) {
        const error = clientSaveError(
          lang,
          "duplicate_category_name",
          `name.${locale}`,
          "inventory-category",
        );
        return { ok: false, reason: error.code, error };
      }
    }
    return null;
  };
  const saveCat = async (c: RoomCategory, modal = false) => {
    const r = finish(
      await guarded(async () => {
        const duplicate = duplicateCategory(c);
        if (duplicate) return duplicate;
        return update((d) => ({
          ...d,
          categories: d.categories.some((x) => x.id === c.id)
            ? d.categories.map((x) => (x.id === c.id ? c : x))
            : [...d.categories, c],
        }));
      }),
      "inventory-category",
      modal,
    );
    if (r?.ok) setEditCat(null);
    return r;
  };
  const saveRoom = async (room: PhysicalRoom, modal = false) => {
    const r = finish(
      await guarded(async () => {
        const label = room.label.trim().toLowerCase();
        if (
          label &&
          data.rooms.some((x) => x.id !== room.id && x.label.trim().toLowerCase() === label)
        ) {
          const error = clientSaveError(lang, "duplicate_room_label", "label", "inventory-room");
          return { ok: false, reason: error.code, error };
        }
        return update((d) => ({
          ...d,
          rooms: d.rooms.some((x) => x.id === room.id)
            ? d.rooms.map((x) => (x.id === room.id ? room : x))
            : [...d.rooms, room],
        }));
      }),
      "inventory-room",
      modal,
    );
    if (r?.ok) setEditRoom(null);
    return r;
  };
  const closureLabel = (b: InventoryBlock) =>
    b.scope === "all"
      ? dc("closureAll")
      : b.scope === "category"
        ? `${dc("closureCategory")}: ${
            importedText(
              data.categories.find((x) => x.id === b.categoryId)?.name ?? { en: "" },
              lang,
            ) || b.categoryId
          }`
        : `${dc("closureRoom")}: ${data.rooms.find((x) => x.id === b.roomId)?.label ?? b.roomId}`;
  const saveBlock = async (b: InventoryBlock, modal = false) => {
    const isEdit = data.blocks.some((x) => x.id === b.id);
    const r = finish(
      await guarded(async () => {
        const covered = (block: InventoryBlock) =>
          new Set(
            data.rooms.filter((room) => closureCoversRoom(block, room)).map((room) => room.id),
          );
        const nextCovered = covered(b);
        if (
          data.blocks.some(
            (x) =>
              x.id !== b.id &&
              x.start < b.end &&
              b.start < x.end &&
              [...covered(x)].some((roomId) => nextCovered.has(roomId)),
          )
        ) {
          const error = clientSaveError(
            lang,
            "inventory_block_overlap",
            "startDate",
            "inventory-block",
          );
          return { ok: false, reason: error.code, error };
        }
        return update((d) => ({
          ...d,
          blocks: d.blocks.some((x) => x.id === b.id)
            ? d.blocks.map((x) => (x.id === b.id ? b : x))
            : [...d.blocks, b],
        }));
      }),
      "inventory-block",
      modal,
      isEdit ? dc("blockUpdated") : undefined,
    );
    if (r?.ok) setEditBlock(null);
    return r;
  };
  const saveBlocks = async (blocks: InventoryBlock[]) => {
    const r = finish(
      await guarded(async () => {
        const covered = (block: InventoryBlock) =>
          new Set(
            data.rooms.filter((room) => closureCoversRoom(block, room)).map((room) => room.id),
          );
        const active = data.reservations.filter((x) =>
          ["pending", "awaiting_payment", "confirmed"].includes(x.status),
        );
        for (const b of blocks) {
          const rooms = covered(b);
          const conflict = active.some(
            (x) =>
              x.checkIn < b.end &&
              b.start < x.checkOut &&
              ((x.roomIds ?? (x.roomId ? [x.roomId] : [])).some((id) => rooms.has(id)) ||
                (b.scope !== "room" && (b.scope === "all" || b.categoryId === x.categoryId))),
          );
          if (conflict) {
            const error = clientSaveError(
              lang,
              "closure_booking_conflict",
              "startDate",
              "inventory-block",
            );
            return { ok: false, reason: error.code, error };
          }
          if (
            data.blocks.some(
              (x) =>
                x.start < b.end &&
                b.start < x.end &&
                [...covered(x)].some((roomId) => rooms.has(roomId)),
            )
          ) {
            const error = clientSaveError(
              lang,
              "inventory_block_overlap",
              "startDate",
              "inventory-block",
            );
            return { ok: false, reason: error.code, error };
          }
        }
        return update((d) => ({ ...d, blocks: [...d.blocks, ...blocks] }));
      }),
      "inventory-block",
      true,
    );
    if (r?.ok) setEditBlock(null);
    return r;
  };
  const deleteRoom = async (room: PhysicalRoom) => {
    const r = finish(
      await guarded(() =>
        update((d) => ({
          ...d,
          rooms: d.rooms.filter((x) => x.id !== room.id),
          blocks: d.blocks.filter((x) => x.roomId !== room.id),
        })),
      ),
      "inventory-room-delete",
    );
    if (r?.ok) setPendingDeleteRoom(null);
  };
  const tryDeleteCategory = (c: RoomCategory) => {
    if (data.rooms.some((room) => room.categoryId === c.id)) {
      setBlockedDeleteCategory(c);
      return;
    }
    setPendingDeleteCategory(c);
  };
  const deleteCategory = async (c: RoomCategory) => {
    const r = finish(
      await guarded(() =>
        update((d) => ({
          ...d,
          categories: d.categories.filter((x) => x.id !== c.id),
          ratePlans: d.ratePlans.filter((x) => x.categoryId !== c.id),
          blocks: d.blocks.filter((x) => !(x.scope === "category" && x.categoryId === c.id)),
        })),
      ),
      "inventory-category-delete",
    );
    if (r?.ok) setPendingDeleteCategory(null);
  };
  const deleteBlock = async (b: InventoryBlock) => {
    const r = finish(
      await guarded(() => update((d) => ({ ...d, blocks: d.blocks.filter((x) => x.id !== b.id) }))),
      "inventory-block-delete",
      false,
      dc("blockOpened"),
    );
    if (r?.ok) setPendingDeleteBlock(null);
  };

  const deleteBlocks = async (ids: Set<string>) => {
    const r = finish(
      await guarded(() =>
        update((d) => ({ ...d, blocks: d.blocks.filter((x) => !ids.has(x.id)) })),
      ),
      "inventory-block-delete",
      false,
      dc("blockOpened"),
    );
    if (r?.ok) {
      setSelectedBlocks(new Set());
      setPendingReopenSelected(false);
    }
  };
  const today = todayISO();
  const inService = data.rooms.filter(isSellableRoom).length;
  const outOfService = data.rooms.filter((r) => r.active && !isSellableRoom(r)).length;
  const closedToday = data.rooms.filter((room) =>
    data.blocks.some((b) => b.start <= today && b.end > today && closureCoversRoom(b, room)),
  ).length;
  const fmt = (d: string) => formatDate(d, lang);
  const sortedBlocks = [...data.blocks].sort((a, b) => a.start.localeCompare(b.start));
  const openNewBlock = () =>
    setEditBlock({
      id: makeId("block"),
      scope: data.rooms.length ? "room" : "all",
      roomId: data.rooms[0]?.id ?? null,
      categoryId: null,
      start: "",
      end: "",
      reason: "",
    });
  const closeFromCalendar = (
    targets: CalendarClosureTarget[],
    input: { start: string; end: string; reason: string },
  ) =>
    saveBlocks(
      targets.map((t) => ({
        id: makeId("block"),
        scope: t.scope,
        roomId: t.scope === "room" ? t.id : null,
        categoryId: t.scope === "category" ? t.id : null,
        start: input.start,
        end: input.end,
        reason: input.reason,
      })),
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title={closuresMode ? dc("roomClosures") : bc("adm.inv.title")}
        description={closuresMode ? dc("roomClosuresHint") : dc("liveHint")}
        actions={
          <div className="flex flex-wrap gap-2">
            <AdminExportButtons
              section={closuresMode ? "closures" : "inventory"}
              title={closuresMode ? dc("roomClosures") : bc("adm.inv.title")}
              filename={closuresMode ? "siwa-palace-closures" : "siwa-palace-inventory"}
              sheets={(range) =>
                closuresMode
                  ? [
                      {
                        name: dc("roomClosures"),
                        columns: [
                          dc("closureScope"),
                          dc("closedFrom"),
                          dc("reopenDate"),
                          lang === "ar" ? "السبب" : "Reason",
                        ],
                        rows: sortedBlocks
                          .filter((b) => inExportRange(b.start, range))
                          .map((b) => [closureLabel(b), b.start, b.end, b.reason]),
                      },
                    ]
                  : [
                      {
                        name: bc("adm.inv.categories"),
                        columns: [
                          bc("adm.inv.category"),
                          lang === "ar" ? "السعة" : "Capacity",
                          lang === "ar" ? "الغرف" : "Rooms",
                          bc("adm.inv.active"),
                          dc("testDataBadge"),
                        ],
                        rows: data.categories.map((c) => [
                          importedText(c.name, lang) || dc("unnamedRoom"),
                          c.maxOccupancy,
                          data.rooms.filter((r) => r.categoryId === c.id).length,
                          c.active,
                          !!c.isTest,
                        ]),
                      },
                      {
                        name: bc("adm.inv.rooms"),
                        columns: [
                          bc("adm.inv.label"),
                          bc("adm.inv.category"),
                          bc("adm.pay.status"),
                          lang === "ar" ? "ملاحظات" : "Notes",
                        ],
                        rows: data.rooms.map((r) => [
                          r.label,
                          importedText(
                            data.categories.find((c) => c.id === r.categoryId)?.name ?? { en: "" },
                            lang,
                          ),
                          r.active
                            ? o(`rs_${r.status ?? "in_service"}`)
                            : dc("galleryCategoryInactive"),
                          r.notes,
                        ]),
                      },
                    ]
              }
            />
            {closuresMode && canWrite ? (
              <Button size="sm" onClick={openNewBlock}>
                <CalendarOff />
                {dc("closeRooms")}
              </Button>
            ) : null}
          </div>
        }
      />

      {!closuresMode && (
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
      )}

      {closuresMode && (
        <>
          <section id="room-closures" className="scroll-mt-24" aria-label={dc("roomClosures")}>
            <Panel
              title={dc("roomClosures")}
              icon={CalendarOff}
              bodyClassName="p-2"
              action={
                canWrite ? (
                  <Button size="sm" onClick={openNewBlock}>
                    <CalendarOff />
                    {dc("closeRooms")}
                  </Button>
                ) : undefined
              }
            >
              <p className="px-3 pb-2 pt-3 text-sm text-muted-foreground">
                {dc("roomClosuresHint")}
              </p>
              {sortedBlocks.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-muted-foreground">
                  {dc("noBlocks")}
                </p>
              ) : (
                <>
                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <SelectAllToggle
                        checked={
                          sortedBlocks.length > 0 && selectedBlocks.size === sortedBlocks.length
                        }
                        indeterminate={
                          selectedBlocks.size > 0 && selectedBlocks.size < sortedBlocks.length
                        }
                        selectLabel={dc("closureSelectAll")}
                        clearLabel={dc("closureClearSelection")}
                        onToggle={() =>
                          setSelectedBlocks(
                            selectedBlocks.size === sortedBlocks.length
                              ? new Set()
                              : new Set(sortedBlocks.map((b) => b.id)),
                          )
                        }
                      />
                      <span className="text-sm text-muted-foreground">
                        {formatNumber(lang, selectedBlocks.size)} {dc("closureSelectedCount")}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={!selectedBlocks.size || busy}
                        onClick={() => setPendingReopenSelected(true)}
                      >
                        <DoorOpen size={16} />
                        {dc("closureReopenSelected")}
                      </Button>
                    </div>
                  )}
                  <ul>
                    {sortedBlocks.map((b) => {
                      const r = data.rooms.find((x) => x.id === b.roomId);
                      const phase =
                        b.end <= today ? "ended" : b.start <= today ? "activeNow" : "upcoming";
                      return (
                        <li
                          key={b.id}
                          className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-secondary/60"
                        >
                          {canWrite && (
                            <input
                              type="checkbox"
                              className="size-5 shrink-0 accent-current"
                              aria-label={`${dc("closureReopenSelected")}: ${closureLabel(b)}`}
                              checked={selectedBlocks.has(b.id)}
                              onChange={(e) =>
                                setSelectedBlocks((prev) => {
                                  const next = new Set(prev);
                                  if (e.target.checked) next.add(b.id);
                                  else next.delete(b.id);
                                  return next;
                                })
                              }
                            />
                          )}
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-copper/15 text-copper">
                            <CalendarOff size={16} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium">
                              {closureLabel(b)} · {dc("closedFrom")} {fmt(b.start)} ·{" "}
                              {dc("reopenDate")} {fmt(b.end)}
                            </p>
                            {b.reason && (
                              <p className="truncate text-xs text-muted-foreground">{b.reason}</p>
                            )}
                          </div>
                          <Badge tone={phase === "activeNow" ? "copper" : "neutral"}>
                            {dc(phase)}
                          </Badge>
                          {canWrite && (
                            <>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`${dc("editBlock")}: ${closureLabel(b)} ${fmt(b.start)} - ${fmt(b.end)}`}
                                disabled={busy}
                                onClick={() => setEditBlock({ ...b })}
                              >
                                <Pencil size={16} />
                              </Button>
                              <Button
                                variant="outline"
                                size="sm"
                                aria-label={`${dc("openBlockDays")}: ${closureLabel(b)} ${fmt(b.start)} - ${fmt(b.end)}`}
                                disabled={busy}
                                onClick={() => setPendingDeleteBlock(b)}
                              >
                                <DoorOpen size={16} />
                                {dc("openBlockDays")}
                              </Button>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </Panel>
          </section>

          <AvailabilityCalendar canWrite={canWrite} onCloseRooms={closeFromCalendar} />
        </>
      )}

      {!closuresMode && (
        <>
          <section
            id="room-categories"
            className="scroll-mt-24"
            aria-label={bc("adm.inv.categories")}
          >
            <Panel
              title={bc("adm.inv.categories")}
              icon={Layers}
              action={
                canWrite ? (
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
                        isTest: false,
                      })
                    }
                  >
                    <Plus />
                    {bc("adm.inv.addCategory")}
                  </Button>
                ) : undefined
              }
            >
              <p className="mb-4 text-sm text-muted-foreground">{dc("roomCategoriesHint")}</p>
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
                        {!realPhoto && (
                          <span className="absolute bottom-0 inset-x-0 bg-ink/70 px-3 py-1 text-[11px] text-ink-foreground">
                            {ui("Placeholder — awaiting owner photos")}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-1 flex-col p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-semibold">
                              {importedText(c.name, lang) || dc("unnamedRoom")}
                              {data.categories.some(
                                (x) =>
                                  x.id !== c.id &&
                                  importedText(x.name, lang) &&
                                  importedText(x.name, lang) === importedText(c.name, lang),
                              ) ? (
                                <span className="ms-1.5 text-xs font-normal text-muted-foreground">
                                  <bdi dir="ltr">#{c.id.slice(0, 6)}</bdi>
                                </span>
                              ) : null}
                            </p>
                            {c.isTest && (
                              <span className="mt-1 inline-flex rounded-full bg-copper/15 px-2 py-0.5 text-xs font-semibold text-copper">
                                {dc("testDataBadge")}
                              </span>
                            )}
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              <Users size={12} className="me-1 inline" />≤ {c.maxOccupancy} ·{" "}
                              {formatNumber(lang, units.filter(isSellableRoom).length)}/{" "}
                              {dashboardCount(lang, units.length, "units")}
                            </p>
                          </div>
                          {canWrite && (
                            <div className="flex shrink-0 gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={`${dc("editCategory")}: ${importedText(c.name, lang) || dc("unnamedRoom")}`}
                                title={`${dc("editCategory")}: ${importedText(c.name, lang) || dc("unnamedRoom")}`}
                                onClick={() => setEditCat(c)}
                              >
                                <Pencil size={16} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                title={`${dc(c.active ? "deactivate" : "activate")}: ${importedText(c.name, lang) || dc("unnamedRoom")}`}
                                aria-label={`${dc(c.active ? "deactivate" : "activate")}: ${importedText(c.name, lang) || dc("unnamedRoom")}`}
                                aria-pressed={c.active}
                                disabled={busy}
                                onClick={() => void saveCat({ ...c, active: !c.active })}
                              >
                                {c.active ? (
                                  <CircleCheck size={16} className="text-primary" />
                                ) : (
                                  <Circle size={16} />
                                )}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                title={`${dc("deleteCategory")}: ${importedText(c.name, lang) || dc("unnamedRoom")}`}
                                aria-label={`${dc("deleteCategory")}: ${importedText(c.name, lang) || dc("unnamedRoom")}`}
                                disabled={busy}
                                onClick={() => tryDeleteCategory(c)}
                              >
                                <Trash2 size={16} />
                                {dc("deleteCategory")}
                              </Button>
                            </div>
                          )}
                        </div>
                        {(c.discountPercent ?? 0) > 0 &&
                          c.discountStartDate &&
                          c.discountEndDate && (
                            <p className="mt-2 inline-flex self-start rounded-full bg-copper px-2.5 py-1 text-xs font-bold text-copper-foreground">
                              {c.discountPercent}% · {fmt(c.discountStartDate)} →{" "}
                              {fmt(c.discountEndDate)}
                            </p>
                          )}
                        <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                          {listedRoom(c.id)
                            ? `${l(listedRoom(c.id)?.beds === 1 ? "oneBed" : listedRoom(c.id)?.beds === 2 ? "twoBeds" : "threeBeds")} · ${l("roomNote")}`
                            : [
                                ownerLabel(lang, c.beds),
                                ...c.amenities.map((a) => ownerLabel(lang, a)),
                              ]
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
          </section>

          <section id="physical-rooms" className="scroll-mt-24" aria-label={bc("adm.inv.rooms")}>
            <Panel
              title={bc("adm.inv.rooms")}
              icon={DoorOpen}
              bodyClassName="p-0"
              action={
                canWrite ? (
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
                ) : undefined
              }
            >
              <p className="px-5 pt-4 text-sm text-muted-foreground">{dc("physicalRoomsHint")}</p>
              {data.rooms.length === 0 ? (
                <EmptyState icon={DoorOpen} title={dc("noRoomsYet")} />
              ) : (
                <>
                  <ul className="grid gap-3 p-4 md:hidden">
                    {data.rooms.map((r) => {
                      const c = data.categories.find((x) => x.id === r.categoryId);
                      const st = r.status ?? "in_service";
                      return (
                        <li
                          key={r.id}
                          className="rounded-xl border border-border bg-background/40 p-4"
                        >
                          <p className="text-xs text-muted-foreground">{bc("adm.inv.label")}</p>
                          <p className="break-words text-lg font-semibold">
                            {r.label || dc("unnamedRoom")}
                          </p>
                          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                            <div>
                              <dt className="text-xs text-muted-foreground">
                                {bc("adm.inv.category")}
                              </dt>
                              <dd className="mt-0.5 font-medium">
                                {c
                                  ? importedText(c.name, lang) || dc("unnamedRoom")
                                  : dc("unnamedRoom")}
                              </dd>
                            </div>
                            <div>
                              <dt className="text-xs text-muted-foreground">
                                {bc("adm.pay.status")}
                              </dt>
                              <dd className="mt-0.5 font-medium">
                                {r.active ? o(`rs_${st}`) : dc("galleryCategoryInactive")}
                              </dd>
                            </div>
                          </dl>
                          {canWrite && (
                            <div className="mt-4 flex flex-wrap gap-2">
                              <Button variant="outline" size="sm" onClick={() => setEditRoom(r)}>
                                <Pencil size={16} /> {dc("editRoom")}
                              </Button>
                              <Button
                                variant="destructive"
                                size="sm"
                                disabled={busy}
                                onClick={() => setPendingDeleteRoom(r)}
                              >
                                <Trash2 size={16} /> {dc("deleteRoom")}
                              </Button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  <div className="admin-scroll hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead>
                        <tr>
                          <th>{bc("adm.inv.label")}</th>
                          <th>{bc("adm.inv.category")}</th>
                          <th>{bc("adm.pay.status")}</th>
                          <th className="text-end">
                            <span className="sr-only">{dc("actions")}</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.rooms.map((r) => {
                          const c = data.categories.find((x) => x.id === r.categoryId);
                          const closed = data.blocks.find(
                            (b) => closureCoversRoom(b, r) && b.start <= today && b.end > today,
                          );
                          const st = r.status ?? "in_service";
                          return (
                            <tr key={r.id} className={r.active ? "" : "opacity-60"}>
                              <td>
                                <p className="font-medium">{r.label || dc("unnamedRoom")}</p>
                                {r.notes && (
                                  <p className="text-xs text-muted-foreground">{r.notes}</p>
                                )}
                              </td>
                              <td>
                                {c
                                  ? importedText(c.name, lang) || dc("unnamedRoom")
                                  : dc("unnamedRoom")}
                              </td>
                              <td>
                                <div className="flex flex-wrap gap-1.5">
                                  <Badge
                                    tone={
                                      !r.active
                                        ? "neutral"
                                        : st === "in_service"
                                          ? "primary"
                                          : "danger"
                                    }
                                    dot
                                  >
                                    {r.active ? o(`rs_${st}`) : dc("galleryCategoryInactive")}
                                  </Badge>
                                  {closed && (
                                    <Badge tone="copper">
                                      {dc("closedNow")} → {fmt(closed.end)}
                                    </Badge>
                                  )}
                                </div>
                              </td>
                              <td className="text-end whitespace-nowrap">
                                {canWrite && (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      aria-label={`${dc("editRoom")}: ${r.label}`}
                                      title={`${dc("editRoom")}: ${r.label}`}
                                      onClick={() => setEditRoom(r)}
                                    >
                                      <Pencil size={16} />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      title={`${dc(r.active ? "deactivate" : "activate")}: ${r.label}`}
                                      aria-label={`${dc(r.active ? "deactivate" : "activate")}: ${r.label}`}
                                      aria-pressed={r.active}
                                      disabled={busy}
                                      onClick={() => void saveRoom({ ...r, active: !r.active })}
                                    >
                                      {r.active ? (
                                        <CircleCheck size={16} className="text-primary" />
                                      ) : (
                                        <Circle size={16} />
                                      )}
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                      title={`${dc("deleteRoom")}: ${r.label}`}
                                      aria-label={`${dc("deleteRoom")}: ${r.label}`}
                                      disabled={busy}
                                      onClick={() => setPendingDeleteRoom(r)}
                                    >
                                      <Trash2 size={16} />
                                      {dc("deleteRoom")}
                                    </Button>
                                  </>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </Panel>
          </section>
        </>
      )}

      {editCat && (
        <CategoryModal
          cat={editCat}
          onSave={(c) => saveCat(c, true)}
          onClose={() => setEditCat(null)}
        />
      )}
      {editRoom && (
        <RoomModal
          room={editRoom}
          onSave={(r) => saveRoom(r, true)}
          onClose={() => setEditRoom(null)}
        />
      )}
      {editBlock && (
        <BlockModal
          block={editBlock}
          onSave={(b) => saveBlock(b, true)}
          onSaveMany={saveBlocks}
          onClose={() => setEditBlock(null)}
        />
      )}
      {pendingDeleteBlock && (
        <ConfirmDialog
          message={`${dc("reopenBlockConfirm")} ${closureLabel(pendingDeleteBlock)} · ${fmt(pendingDeleteBlock.start)} → ${fmt(pendingDeleteBlock.end)}`}
          busy={busy}
          onCancel={() => setPendingDeleteBlock(null)}
          onConfirm={() => void deleteBlock(pendingDeleteBlock)}
        />
      )}
      {pendingReopenSelected && (
        <ConfirmDialog
          message={`${dc("reopenBlockConfirm")} (${formatNumber(lang, selectedBlocks.size)} ${dc("closureSelectedCount")})`}
          busy={busy}
          onCancel={() => setPendingReopenSelected(false)}
          onConfirm={() => void deleteBlocks(selectedBlocks)}
        />
      )}
      {pendingDeleteRoom && (
        <ConfirmDialog
          message={`${dc("deleteRoomConfirm")} ${pendingDeleteRoom.label}`}
          busy={busy}
          onCancel={() => setPendingDeleteRoom(null)}
          onConfirm={() => void deleteRoom(pendingDeleteRoom)}
        />
      )}
      {blockedDeleteCategory && (
        <Modal
          title={`${dc("deleteCategory")}: ${importedText(blockedDeleteCategory.name, lang) || dc("unnamedRoom")}`}
          onClose={() => setBlockedDeleteCategory(null)}
        >
          <div className="space-y-4">
            <p className="text-sm">{dc("categoryDeleteBlocked")}</p>
            <ul className="list-disc space-y-1 ps-5 text-sm font-medium">
              {data.rooms
                .filter((room) => room.categoryId === blockedDeleteCategory.id)
                .map((room) => (
                  <li key={room.id}>
                    <bdi>{room.label || dc("unnamedRoom")}</bdi>
                  </li>
                ))}
            </ul>
            <a
              href="#physical-rooms"
              className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
              onClick={() => setBlockedDeleteCategory(null)}
            >
              {dc("goToPhysicalRooms")}
            </a>
          </div>
        </Modal>
      )}
      {pendingDeleteCategory && (
        <ConfirmDialog
          message={`${dc("deleteCategoryConfirm")} ${
            importedText(pendingDeleteCategory.name, lang) || dc("unnamedRoom")
          }`}
          busy={busy}
          onCancel={() => setPendingDeleteCategory(null)}
          onConfirm={() => void deleteCategory(pendingDeleteCategory)}
        />
      )}
      <Toast message={msg} />
    </div>
  );
}

function firstLocalizedError(
  errors: Record<string, string>,
  root: string,
): { message?: string | undefined; lang?: string | undefined } {
  const path = Object.keys(errors).find((key) => key === root || key.startsWith(`${root}.`));
  if (!path) return {};
  return { message: errors[path], lang: path.split(".")[1] };
}

function CategoryModal({
  cat,
  onSave,
  onClose,
}: {
  cat: RoomCategory;
  onSave: (c: RoomCategory) => Promise<SaveResult | null>;
  onClose: () => void;
}) {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const o = useOpsCopy();
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const [c, setC] = useState(cat);
  const dirty = !formValuesEqual(c, cat);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const nameError = firstLocalizedError(errors, "name");
  const descriptionError = firstLocalizedError(errors, "description");
  const submit = async () => {
    if (saving) return;
    const local: Record<string, string> = {};
    if (!c.name.en.trim()) {
      local["name.en"] = clientSaveError(lang, "invalid_body", "name.en").fieldErrors["name.en"]!;
    }
    if (!Number.isInteger(c.maxOccupancy) || c.maxOccupancy < 1 || c.maxOccupancy > 20) {
      local["maxOccupancy"] = clientSaveError(lang, "invalid_body", "maxOccupancy").fieldErrors[
        "maxOccupancy"
      ]!;
    }
    const discountPercent = c.discountPercent ?? 0;
    if (
      !Number.isFinite(discountPercent) ||
      discountPercent < 0 ||
      discountPercent > 100 ||
      (discountPercent > 0 &&
        (!c.discountStartDate || !c.discountEndDate || c.discountEndDate < c.discountStartDate))
    ) {
      local["discountPercent"] = clientSaveError(
        lang,
        "invalid_body",
        "discountPercent",
      ).fieldErrors["discountPercent"]!;
    }
    if (Object.keys(local).length) {
      setErrors(local);
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const result = await onSave({
        ...c,
        discountPercent,
        discountStartDate: discountPercent > 0 ? c.discountStartDate : null,
        discountEndDate: discountPercent > 0 ? c.discountEndDate : null,
      });
      if (result && !result.ok) setErrors(result.error.fieldErrors);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal title={bc("adm.inv.addCategory")} onClose={onClose}>
      <div className="space-y-4">
        <LocalizedField
          maxLength={60}
          label={bc("adm.inv.category")}
          value={c.name}
          error={nameError.message}
          errorLang={nameError.lang as never}
          onChange={(v) => {
            setC({ ...c, name: v });
            setErrors((prev) =>
              Object.fromEntries(Object.entries(prev).filter(([key]) => !key.startsWith("name"))),
            );
          }}
        />
        <LocalizedField
          maxLength={300}
          label="Description"
          value={c.description}
          error={descriptionError.message}
          errorLang={descriptionError.lang as never}
          onChange={(v) => setC({ ...c, description: v })}
          multiline
        />
        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm">
            {bc("adm.inv.maxOcc")}
            <input
              type="number"
              min={1}
              max={20}
              className={inputCls}
              value={c.maxOccupancy}
              aria-invalid={errors["maxOccupancy"] ? true : undefined}
              aria-describedby={errors["maxOccupancy"] ? "category-occupancy-error" : undefined}
              onChange={(e) => setC({ ...c, maxOccupancy: Number(e.target.value) })}
            />
            <FieldError id="category-occupancy-error" message={errors["maxOccupancy"]} />
          </label>
          <label className="text-sm">
            {bc("adm.inv.beds")}
            <input
              autoComplete="off"
              maxLength={200}
              className={inputCls}
              value={c.beds}
              aria-invalid={errors["beds"] ? true : undefined}
              aria-describedby={errors["beds"] ? "category-beds-error" : undefined}
              onChange={(e) => setC({ ...c, beds: e.target.value })}
            />
            <FieldError id="category-beds-error" message={errors["beds"]} />
          </label>
        </div>
        <div className="rounded-xl border border-border bg-card/40 p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="text-sm">
              {dc("discountPercent")}
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                inputMode="decimal"
                dir="ltr"
                className={inputCls}
                value={c.discountPercent ?? 0}
                aria-invalid={errors["discountPercent"] ? true : undefined}
                aria-describedby={errors["discountPercent"] ? "category-discount-error" : undefined}
                onChange={(e) => setC({ ...c, discountPercent: Number(e.target.value) })}
              />
            </label>
            <label className="text-sm">
              {dc("discountStart")}
              <input
                type="date"
                className={inputCls}
                value={c.discountStartDate ?? ""}
                onChange={(e) => setC({ ...c, discountStartDate: e.target.value || null })}
              />
            </label>
            <label className="text-sm">
              {dc("discountEnd")}
              <input
                type="date"
                className={inputCls}
                value={c.discountEndDate ?? ""}
                onChange={(e) => setC({ ...c, discountEndDate: e.target.value || null })}
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">{dc("discountHint")}</p>
          <FieldError id="category-discount-error" message={errors["discountPercent"]} />
        </div>
        <label className="block text-sm">
          {bc("adm.inv.amenities")}
          <input
            className={inputCls}
            maxLength={1000}
            value={c.amenities.map(ui).join(", ")}
            aria-invalid={errors["amenities"] ? true : undefined}
            aria-describedby={errors["amenities"] ? "category-amenities-error" : undefined}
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
          <FieldError id="category-amenities-error" message={errors["amenities"]} />
        </label>
        <label className="block text-sm">
          {dc("categoryPhotos")}
          <textarea
            className={inputCls}
            rows={3}
            maxLength={10000}
            autoComplete="off"
            dir="ltr"
            value={c.photos.join("\n")}
            onChange={(e) =>
              setC({
                ...c,
                photos: e.target.value
                  .split(/\r?\n/)
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
        </label>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-card/40 px-3 py-2 text-sm font-medium sm:px-4">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-primary"
            checked={c.isTest ?? false}
            onChange={(e) => setC({ ...c, isTest: e.target.checked })}
          />
          <span>
            {dc("testDataToggle")}
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
              {dc("testDataHint")}
            </span>
          </span>
        </label>
        <Button
          variant="ghost"
          className={btnPrimary}
          disabled={saving || !dirty}
          onClick={() => void submit()}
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
  onSave: (r: PhysicalRoom) => Promise<SaveResult | null>;
  onClose: () => void;
}) {
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useBooking();
  const o = useOpsCopy();
  const dc = useDashboardCopy();
  const [r, setR] = useState(room);
  const dirty = !formValuesEqual(r, room);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (saving) return;
    if (!r.label.trim()) {
      setErrors({
        label: clientSaveError(lang, "invalid_body", "label").fieldErrors["label"]!,
      });
      document.getElementById("inventory-room-label")?.focus();
      return;
    }
    if (!r.categoryId) {
      setErrors({
        categoryId: clientSaveError(lang, "invalid_body", "categoryId").fieldErrors["categoryId"]!,
      });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const result = await onSave({ ...r, label: r.label.trim() });
      if (result && !result.ok) {
        setErrors(result.error.fieldErrors);
        if (result.error.fieldErrors["label"]) {
          document.getElementById("inventory-room-label")?.focus();
        }
      }
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal title={bc("adm.inv.addRoom")} onClose={onClose}>
      <div className="space-y-4">
        <label className="block text-sm">
          {bc("adm.inv.label")}
          <input
            id="inventory-room-label"
            autoComplete="off"
            maxLength={120}
            className={inputCls}
            value={r.label}
            aria-invalid={errors["label"] ? true : undefined}
            aria-describedby={errors["label"] ? "inventory-room-label-error" : undefined}
            onChange={(e) => {
              setR({ ...r, label: e.target.value });
              setErrors((prev) => ({ ...prev, label: "" }));
            }}
          />
          <FieldError id="inventory-room-label-error" message={errors["label"]} />
        </label>
        <label className="block text-sm">
          {bc("adm.inv.category")}
          <select
            className={inputCls}
            value={r.categoryId}
            aria-invalid={errors["categoryId"] ? true : undefined}
            aria-describedby={errors["categoryId"] ? "inventory-room-category-error" : undefined}
            onChange={(e) => setR({ ...r, categoryId: e.target.value })}
          >
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {importedText(c.name, lang) || dc("unnamedRoom")}
              </option>
            ))}
          </select>
          <FieldError id="inventory-room-category-error" message={errors["categoryId"]} />
        </label>
        <label className="block text-sm">
          {o("roomStatus")}
          <select
            className={inputCls}
            value={r.status ?? "in_service"}
            aria-invalid={errors["status"] ? true : undefined}
            aria-describedby={errors["status"] ? "inventory-room-status-error" : undefined}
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
          <FieldError id="inventory-room-status-error" message={errors["status"]} />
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
            aria-invalid={errors["notes"] ? true : undefined}
            aria-describedby={errors["notes"] ? "inventory-room-notes-error" : undefined}
            onChange={(e) => setR({ ...r, notes: e.target.value })}
          />
          <FieldError id="inventory-room-notes-error" message={errors["notes"]} />
        </label>
        <Button
          variant="ghost"
          className={btnPrimary}
          disabled={saving || !dirty}
          onClick={() => void submit()}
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
  onSaveMany,
  onClose,
}: {
  block: InventoryBlock;
  onSave: (b: InventoryBlock) => Promise<SaveResult | null>;
  onSaveMany: (blocks: InventoryBlock[]) => Promise<SaveResult | null>;
  onClose: () => void;
}) {
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useBooking();
  const [b, setB] = useState(block);
  const isNew = !data.blocks.some((x) => x.id === block.id);
  const [roomIds, setRoomIds] = useState<Set<string>>(
    () => new Set(block.scope === "room" && block.roomId ? [block.roomId] : []),
  );
  const [categoryIds, setCategoryIds] = useState<Set<string>>(
    () => new Set(block.scope === "category" && block.categoryId ? [block.categoryId] : []),
  );
  const [allRooms, setAllRooms] = useState(block.scope === "all");
  const [skipConflicting, setSkipConflicting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const o = useOpsCopy();
  const dc = useDashboardCopy();
  const scope = b.scope ?? "room";
  const toggle = (set: Set<string>, id: string, checked: boolean) => {
    const next = new Set(set);
    if (checked) next.add(id);
    else next.delete(id);
    return next;
  };
  const targets = [
    ...(allRooms ? [{ scope: "all" as const, id: "all", label: dc("closureAll") }] : []),
    ...[...categoryIds].map((id) => ({
      scope: "category" as const,
      id,
      label: `${dc("closureCategory")}: ${importedText(data.categories.find((c) => c.id === id)?.name ?? { en: "" }, lang) || id}`,
    })),
    ...[...roomIds]
      .filter(
        (id) =>
          !allRooms && !categoryIds.has(data.rooms.find((r) => r.id === id)?.categoryId ?? ""),
      )
      .map((id) => ({
        scope: "room" as const,
        id,
        label: `${dc("closureRoom")}: ${data.rooms.find((r) => r.id === id)?.label ?? id}`,
      })),
  ];
  const affectedRoomIds = new Set(
    data.rooms
      .filter((r) => allRooms || categoryIds.has(r.categoryId) || roomIds.has(r.id))
      .map((r) => r.id),
  );
  const activeReservations = data.reservations.filter((x) =>
    ["pending", "awaiting_payment", "confirmed"].includes(x.status),
  );
  const conflictsFor = (target: (typeof targets)[number]) => {
    if (!b.start || !b.end || b.end <= b.start) return [];
    const covered = new Set(
      data.rooms
        .filter(
          (r) =>
            target.scope === "all" ||
            (target.scope === "category" && r.categoryId === target.id) ||
            (target.scope === "room" && r.id === target.id),
        )
        .map((r) => r.id),
    );
    return activeReservations.filter(
      (x) =>
        x.checkIn < b.end &&
        b.start < x.checkOut &&
        ((x.roomIds ?? (x.roomId ? [x.roomId] : [])).some((id) => covered.has(id)) ||
          (target.scope !== "room" && (target.scope === "all" || target.id === x.categoryId))),
    );
  };
  const conflictRows = targets
    .map((target) => ({ target, reservations: conflictsFor(target) }))
    .filter((row) => row.reservations.length);
  const dirty = isNew
    ? Boolean(b.start || b.end || b.reason || targets.length)
    : !formValuesEqual(b, block);
  const submit = async (onlyNonConflicting = false) => {
    if (saving) return;
    const local: Record<string, string> = {};
    if (!isNew && scope === "room" && !b.roomId)
      local["roomId"] = clientSaveError(lang, "invalid_body", "roomId").fieldErrors["roomId"]!;
    if (!isNew && scope === "category" && !b.categoryId)
      local["categoryId"] = clientSaveError(lang, "invalid_body", "categoryId").fieldErrors[
        "categoryId"
      ]!;
    if (isNew && !targets.length) local["roomId"] = dc("closureSelectOne");
    if (!b.start || !b.end || b.end <= b.start)
      local["endDate"] = clientSaveError(lang, "invalid_body", "endDate").fieldErrors["endDate"]!;
    if (!b.reason.trim())
      local["reason"] = clientSaveError(lang, "invalid_body", "reason").fieldErrors["reason"]!;
    if (Object.keys(local).length) {
      setErrors(local);
      return;
    }
    if (isNew && conflictRows.length && !onlyNonConflicting && !skipConflicting) {
      setErrors({ startDate: dc("closureBookingConflict") });
      return;
    }
    const usable =
      onlyNonConflicting || skipConflicting
        ? targets.filter((t) => !conflictsFor(t).length)
        : targets;
    if (isNew && !usable.length) {
      setErrors({ startDate: dc("closureBookingConflict") });
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const result = isNew
        ? await onSaveMany(
            usable.map((t, i) => ({
              id: i === 0 ? b.id : makeId("block"),
              scope: t.scope,
              roomId: t.scope === "room" ? t.id : null,
              categoryId: t.scope === "category" ? t.id : null,
              start: b.start,
              end: b.end,
              reason: b.reason,
            })),
          )
        : await onSave({
            ...b,
            scope,
            roomId: scope === "room" ? b.roomId : null,
            categoryId: scope === "category" ? b.categoryId : null,
          });
      if (result && !result.ok) setErrors(result.error.fieldErrors);
    } finally {
      setSaving(false);
    }
  };
  const checkboxRow = (
    id: string,
    label: string,
    checked: boolean,
    onChange: (checked: boolean) => void,
  ) => (
    <label
      key={id}
      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm hover:bg-secondary/60"
    >
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-current"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0 flex-1 break-words">{label}</span>
    </label>
  );
  const selectableCount = data.categories.length + data.rooms.length;
  const checkedCount = categoryIds.size + roomIds.size;
  const allSelected = allRooms || (selectableCount > 0 && checkedCount === selectableCount);
  const partiallySelected = !allSelected && checkedCount > 0;
  const toggleSelectAll = () => {
    setSkipConflicting(false);
    if (allSelected) {
      setRoomIds(new Set());
      setCategoryIds(new Set());
      setAllRooms(false);
    } else {
      setRoomIds(new Set(data.rooms.map((r) => r.id)));
      setCategoryIds(new Set(data.categories.map((c) => c.id)));
    }
  };
  return (
    <Modal title={isNew ? dc("closeRooms") : dc("editBlock")} onClose={onClose}>
      <div className="space-y-4">
        {isNew ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <SelectAllToggle
                checked={allSelected}
                indeterminate={partiallySelected}
                selectLabel={dc("closureSelectAll")}
                clearLabel={dc("closureClearSelection")}
                onToggle={toggleSelectAll}
              />
              <span className="text-sm text-muted-foreground" aria-live="polite">
                {formatNumber(lang, targets.length)} {dc("closureSelectedCount")} ·{" "}
                {formatNumber(lang, affectedRoomIds.size)} {dc("closureAffectedRooms")}
              </span>
            </div>
            {checkboxRow("all", dc("closureAll"), allRooms, (checked) => {
              setAllRooms(checked);
              setSkipConflicting(false);
            })}
            <fieldset className="space-y-2">
              <legend className="pb-1 text-sm font-medium">{dc("closureSelectTypes")}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {data.categories.map((c) =>
                  checkboxRow(
                    c.id,
                    importedText(c.name, lang) || dc("unnamedRoom"),
                    categoryIds.has(c.id),
                    (checked) => {
                      setCategoryIds((prev) => toggle(prev, c.id, checked));
                      setSkipConflicting(false);
                    },
                  ),
                )}
              </div>
            </fieldset>
            <fieldset className="space-y-2">
              <legend className="pb-1 text-sm font-medium">{dc("closureSelectRooms")}</legend>
              <div className="grid max-h-64 gap-2 overflow-y-auto pe-1 sm:grid-cols-2">
                {data.rooms.map((r) =>
                  checkboxRow(
                    r.id,
                    `${r.label} · ${importedText(data.categories.find((c) => c.id === r.categoryId)?.name ?? { en: "" }, lang)}`,
                    roomIds.has(r.id),
                    (checked) => {
                      setRoomIds((prev) => toggle(prev, r.id, checked));
                      setSkipConflicting(false);
                    },
                  ),
                )}
              </div>
            </fieldset>
            <FieldError id="block-room-error" message={errors["roomId"]} />
          </>
        ) : (
          <>
            <label className="block text-sm">
              {dc("closureScope")}
              <select
                className={inputCls}
                value={scope}
                onChange={(e) => {
                  const next = e.target.value as NonNullable<InventoryBlock["scope"]>;
                  setB({
                    ...b,
                    scope: next,
                    roomId: next === "room" ? (b.roomId ?? data.rooms[0]?.id ?? null) : null,
                    categoryId:
                      next === "category" ? (b.categoryId ?? data.categories[0]?.id ?? null) : null,
                  });
                }}
              >
                <option value="room" disabled={data.rooms.length === 0}>
                  {dc("closureRoom")}
                </option>
                <option value="category" disabled={data.categories.length === 0}>
                  {dc("closureCategory")}
                </option>
                <option value="all">{dc("closureAll")}</option>
              </select>
            </label>
            {scope === "room" && (
              <label className="block text-sm">
                {bc("adm.res.room")}
                <select
                  className={inputCls}
                  value={b.roomId ?? ""}
                  onChange={(e) => setB({ ...b, roomId: e.target.value })}
                >
                  {data.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}
                    </option>
                  ))}
                </select>
                <FieldError id="block-room-error" message={errors["roomId"]} />
              </label>
            )}
            {scope === "category" && (
              <label className="block text-sm">
                {bc("adm.inv.category")}
                <select
                  className={inputCls}
                  value={b.categoryId ?? ""}
                  onChange={(e) => setB({ ...b, categoryId: e.target.value })}
                >
                  {data.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {importedText(c.name, lang) || dc("unnamedRoom")}
                    </option>
                  ))}
                </select>
                <FieldError id="block-category-error" message={errors["categoryId"]} />
              </label>
            )}
          </>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-sm">
            {dc("closedFrom")}
            <input
              type="date"
              className={inputCls}
              value={b.start}
              onChange={(e) => {
                setB({ ...b, start: e.target.value });
                setSkipConflicting(false);
              }}
            />
            <FieldError id="block-start-error" message={errors["startDate"]} />
          </label>
          <label className="text-sm">
            {dc("reopenDate")}
            <input
              type="date"
              className={inputCls}
              value={b.end}
              onChange={(e) => {
                setB({ ...b, end: e.target.value });
                setSkipConflicting(false);
              }}
            />
            <FieldError id="block-end-error" message={errors["endDate"]} />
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
          <FieldError id="block-reason-error" message={errors["reason"]} />
        </label>
        {isNew && conflictRows.length > 0 && (
          <div
            role="alert"
            className="space-y-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm"
          >
            <p className="font-medium">{dc("closureBookingConflict")}</p>
            <p className="text-muted-foreground">{dc("closureConflictHint")}</p>
            <ul className="space-y-1">
              {conflictRows.map(({ target, reservations }) => (
                <li key={`${target.scope}-${target.id}`}>
                  {target.label}:{" "}
                  {reservations
                    .map((r) => `${r.reference} (${r.checkIn} → ${r.checkOut})`)
                    .join("، ")}
                </li>
              ))}
            </ul>
            {targets.length > conflictRows.length && (
              <Button
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={() => void submit(true)}
              >
                {dc("closureCloseNonConflicting")}
              </Button>
            )}
          </div>
        )}
        <Button
          variant="ghost"
          className={btnPrimary}
          disabled={saving || !dirty}
          onClick={() => void submit()}
        >
          {o("save")}
        </Button>
      </div>
    </Modal>
  );
}
