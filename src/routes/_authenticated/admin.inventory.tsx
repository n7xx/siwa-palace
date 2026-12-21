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
  UserRound,
  UsersRound,
  Power,
  BadgeCheck,
  Trash2,
  ImagePlus,
  GripVertical,
  ArrowUp,
  ArrowDown,
  Star,
  Search,
  SlidersHorizontal,
  Archive,
  ArchiveRestore,
  Camera,
  Ruler,
  Building2,
  Eye,
  Sparkles,
  CalendarRange,
  Clock3,
  MoveRight,
  Percent,
  TriangleAlert,
} from "lucide-react";
import { Badge, EmptyState, PageHeader, Panel, StatCard } from "@/components/admin/DashboardUI";
import { SubTabs, useSubTab } from "@/components/admin/SubTabs";
import { dashboardCount, useDashboardCopy } from "@/lib/dashboard-copy";
import { formatNumber } from "@/lib/locales";
import { formatDate } from "@/lib/currency";
import { ownerLabel } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { formValuesEqual } from "@/lib/admin-form-sync";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { useStaffRole } from "@/lib/backend/roles";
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
import {
  CANONICAL_ROOM_CATEGORIES,
  archivedCategoryRestorePlan,
  archivedRoomRestorePlan,
  canonicalRoomCategories,
  canonicalRoomKind,
  groupAllRoomsForClosure,
  restoreArchivedCategory,
  restoreArchivedRoom,
} from "@/lib/room-categories";
import { uploadSiteMedia } from "@/lib/backend/media";
import { GalleryMediaPreview } from "@/components/admin/GalleryMediaPreview";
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
  const [roomQuery, setRoomQuery] = useState("");
  const [roomCategoryFilter, setRoomCategoryFilter] = useState("all");
  const [roomStatusFilter, setRoomStatusFilter] = useState("all");
  const [roomSort, setRoomSort] = useState<"name" | "category" | "status">("name");
  const [showLegacyRooms, setShowLegacyRooms] = useState(false);
  const [closuresTab, setClosuresTab] = useSubTab<"current" | "calendar">("current");
  const [inventoryTab, setInventoryTab] = useSubTab<"categories" | "rooms" | "archive">(
    "categories",
  );
  const busyRef = useRef(false);
  const { msg, show } = useToast();
  // Deep links (#room-categories / #physical-rooms /
  // #rooms-categories-archive) open the matching sub-tab.
  useEffect(() => {
    if (closuresMode) return;
    const fromHash = () => {
      if (window.location.hash === "#physical-rooms") setInventoryTab("rooms");
      else if (window.location.hash === "#rooms-categories-archive") setInventoryTab("archive");
      else if (window.location.hash === "#room-categories") setInventoryTab("categories");
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [closuresMode, setInventoryTab]);
  const selectInventoryTab = (tab: "categories" | "rooms" | "archive") => {
    setInventoryTab(tab);
    const hash =
      tab === "rooms"
        ? "#physical-rooms"
        : tab === "archive"
          ? "#rooms-categories-archive"
          : "#room-categories";
    window.history.replaceState(null, "", hash);
  };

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
          x.archived !== true &&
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
    if (r?.ok) {
      setPendingDeleteRoom(null);
      setEditRoom(null);
    }
  };
  const tryDeleteCategory = (c: RoomCategory) => {
    if (data.rooms.some((room) => room.categoryId === c.id)) {
      setBlockedDeleteCategory(c);
      return;
    }
    setPendingDeleteCategory(c);
  };
  const deleteCategory = async (c: RoomCategory) => {
    // Only the category leaves the local model. Rate plans, closures and
    // reservations are never stripped here: the server hard-deletes an
    // unreferenced category and soft-deletes an empty archived one with
    // history, preserving every historical reference.
    const r = finish(
      await guarded(() =>
        update((d) => ({
          ...d,
          categories: d.categories.filter((x) => x.id !== c.id),
        })),
      ),
      "inventory-category-delete",
      false,
      dc("categoryDeleted"),
    );
    if (r?.ok) {
      setPendingDeleteCategory(null);
      setEditCat(null);
    }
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
  const categories = canonicalRoomCategories(data.categories);
  const archivedCategoryCount = data.categories.length - categories.length;
  const canonicalCategoryIds = new Set(categories.map((c) => c.id));
  const isLegacyRoom = (room: PhysicalRoom) => !canonicalCategoryIds.has(room.categoryId);
  const legacyRoomCount = data.rooms.filter(isLegacyRoom).length;
  const archivedCategories = data.categories.filter((c) => !canonicalCategoryIds.has(c.id));
  const archivedRooms = data.rooms.filter((room) => isLegacyRoom(room) || !room.active);
  const archiveCount = archivedCategories.length + archivedRooms.length;
  // Empty legacy categories (rooms already moved into a working category,
  // or never attached) are history records, not pending restores. Saying
  // so up front stops the archive count looking like stuck work.
  const archiveNothingToRestore =
    archivedCategories.length > 0 &&
    archivedRooms.length === 0 &&
    archivedCategories.every(
      (category) => !archivedCategoryRestorePlan(category, data.categories, data.rooms),
    );
  const restoreCategory = async (category: RoomCategory) => {
    await finish(
      await guarded(() =>
        update((d) => {
          const restored = restoreArchivedCategory(d.categories, d.rooms, category.id);
          return restored ? { ...d, categories: restored.categories, rooms: restored.rooms } : d;
        }),
      ),
      "inventory-category-restore",
      false,
      dc("categoryRestored"),
    );
  };
  const restoreRoom = async (room: PhysicalRoom) => {
    await finish(
      await guarded(() =>
        update((d) => {
          const restored = restoreArchivedRoom(d.categories, d.rooms, room.id);
          return restored ? { ...d, categories: restored.categories, rooms: restored.rooms } : d;
        }),
      ),
      "inventory-room-restore",
      false,
      dc("roomRestored"),
    );
  };
  const roomCategoryName = (room: PhysicalRoom) => {
    const category = data.categories.find((c) => c.id === room.categoryId);
    return category ? importedText(category.name, lang) || dc("unnamedRoom") : dc("unnamedRoom");
  };
  const roomStatusKey = (room: PhysicalRoom) =>
    !room.active ? "inactive" : (room.status ?? "in_service");
  const visibleRooms = data.rooms
    .filter((room) => showLegacyRooms || !isLegacyRoom(room))
    .filter((room) => roomCategoryFilter === "all" || room.categoryId === roomCategoryFilter)
    .filter((room) => {
      if (roomStatusFilter === "all") return true;
      if (roomStatusFilter === "closed")
        return data.blocks.some(
          (b) => closureCoversRoom(b, room) && b.start <= todayISO() && b.end > todayISO(),
        );
      return roomStatusKey(room) === roomStatusFilter;
    })
    .filter((room) => {
      const q = roomQuery.trim().toLocaleLowerCase(lang);
      if (!q) return true;
      return [
        room.label,
        roomCategoryName(room),
        room.notes,
        room.beds,
        room.floorLabel,
        room.viewLabel,
      ]
        .filter(Boolean)
        .join(" ")
        .toLocaleLowerCase(lang)
        .includes(q);
    })
    .sort((a, b) => {
      if (isLegacyRoom(a) !== isLegacyRoom(b)) return isLegacyRoom(a) ? 1 : -1;
      if (roomSort === "category")
        return (
          roomCategoryName(a).localeCompare(roomCategoryName(b), lang) ||
          a.label.localeCompare(b.label, lang)
        );
      if (roomSort === "status") {
        const order = { in_service: 0, maintenance: 1, out_of_service: 2, inactive: 3 } as const;
        return (
          order[roomStatusKey(a)] - order[roomStatusKey(b)] || a.label.localeCompare(b.label, lang)
        );
      }
      return a.label.localeCompare(b.label, lang, { numeric: true });
    });
  const missingCategory = CANONICAL_ROOM_CATEGORIES.find(
    (entry) => !categories.some((category) => canonicalRoomKind(category) === entry.kind),
  );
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
                        rows: categories.map((c) => [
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
            {!closuresMode ? (
              <Button asChild variant="outline" size="sm">
                <a href="#rooms-categories-archive" onClick={() => selectInventoryTab("archive")}>
                  <Archive />
                  {dc("archiveRoomsCategories")} ({formatNumber(lang, archiveCount)})
                </a>
              </Button>
            ) : null}
            {closuresMode && canWrite ? (
              <Button
                size="sm"
                className="min-h-11 rounded-full px-5 font-extrabold focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                onClick={openNewBlock}
              >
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
            value={`${categories.filter((c) => c.active).length} / 3`}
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label={dc("roomClosures")}
              value={formatNumber(lang, sortedBlocks.length)}
              icon={CalendarOff}
              tone="neutral"
            />
            <StatCard
              label={dc("activeNow")}
              value={formatNumber(
                lang,
                sortedBlocks.filter((b) => b.start <= today && b.end > today).length,
              )}
              icon={Clock3}
              tone={
                sortedBlocks.some((b) => b.start <= today && b.end > today) ? "copper" : "neutral"
              }
            />
            <StatCard
              label={dc("upcoming")}
              value={formatNumber(lang, sortedBlocks.filter((b) => b.start > today).length)}
              icon={CalendarRange}
              tone="neutral"
            />
            <StatCard
              label={dc("closedNow")}
              value={formatNumber(lang, closedToday)}
              icon={BedDouble}
              tone={closedToday ? "copper" : "neutral"}
            />
          </div>

          <SubTabs
            tabs={[
              {
                id: "current",
                label: lang === "ar" ? "الإغلاقات الحالية" : "Current closures",
                count: sortedBlocks.length,
              },
              { id: "calendar", label: lang === "ar" ? "تقويم التوفر" : "Availability calendar" },
            ]}
            value={closuresTab}
            onChange={setClosuresTab}
          />
          <section
            hidden={closuresTab !== "current"}
            id="room-closures"
            className="scroll-mt-24"
            aria-label={dc("roomClosures")}
          >
            <Panel title={dc("roomClosures")} icon={CalendarOff} bodyClassName="p-4 sm:p-5">
              <p className="max-w-3xl text-sm leading-6 text-muted-foreground">
                {dc("roomClosuresHint")}
              </p>
              {sortedBlocks.length === 0 ? (
                <EmptyState icon={DoorOpen} title={dc("noBlocks")} hint={dc("roomClosuresHint")} />
              ) : (
                <>
                  {canWrite && (
                    <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-secondary/40 px-3 py-2.5">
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
                      <span className="inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground">
                        {formatNumber(lang, selectedBlocks.size)} {dc("closureSelectedCount")}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="ms-auto min-h-11 rounded-full border-copper/40 px-4 font-extrabold hover:border-copper hover:bg-copper/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper"
                        disabled={!selectedBlocks.size || busy}
                        onClick={() => setPendingReopenSelected(true)}
                      >
                        <DoorOpen size={16} />
                        {dc("closureReopenSelected")}
                      </Button>
                    </div>
                  )}
                  <ul className="mt-5 grid gap-4 xl:grid-cols-2" aria-label={dc("roomClosures")}>
                    {sortedBlocks.map((b) => {
                      const phase =
                        b.end <= today ? "ended" : b.start <= today ? "activeNow" : "upcoming";
                      const affectedRooms = data.rooms.filter((room) =>
                        closureCoversRoom(b, room),
                      ).length;
                      const selected = selectedBlocks.has(b.id);
                      return (
                        <li key={b.id} className="min-w-0">
                          <article
                            data-closure-card={phase}
                            className={`flex h-full flex-col overflow-hidden rounded-[1.75rem] border bg-card transition-colors ${selected ? "border-copper ring-1 ring-copper" : phase === "ended" ? "border-border opacity-80" : "border-border hover:border-copper/50"}`}
                          >
                            <div
                              aria-hidden
                              className={`h-1.5 ${phase === "activeNow" ? "bg-copper" : phase === "upcoming" ? "bg-primary" : "bg-muted-foreground/40"}`}
                            />
                            <div className="flex flex-1 flex-col p-5">
                              <div className="flex items-start gap-3">
                                {canWrite && (
                                  <label className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-2xl border border-border bg-secondary/40 transition-colors hover:border-copper/60">
                                    <input
                                      type="checkbox"
                                      className="size-5 accent-current"
                                      aria-label={`${dc("closureReopenSelected")}: ${closureLabel(b)}`}
                                      checked={selected}
                                      onChange={(e) =>
                                        setSelectedBlocks((prev) => {
                                          const next = new Set(prev);
                                          if (e.target.checked) next.add(b.id);
                                          else next.delete(b.id);
                                          return next;
                                        })
                                      }
                                    />
                                  </label>
                                )}
                                <span
                                  className={`grid size-11 shrink-0 place-items-center rounded-2xl border ${phase === "activeNow" ? "border-copper/40 bg-copper/15 text-copper" : "border-border bg-secondary/50 text-muted-foreground"}`}
                                >
                                  {phase === "ended" ? (
                                    <CircleCheck size={20} aria-hidden />
                                  ) : phase === "upcoming" ? (
                                    <CalendarRange size={20} aria-hidden />
                                  ) : (
                                    <CalendarOff size={20} aria-hidden />
                                  )}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-[0.68rem] font-extrabold uppercase tracking-[0.18em] text-copper">
                                    {dc("closureScope")}
                                  </p>
                                  <h3 className="mt-0.5 break-words text-lg font-extrabold leading-snug text-foreground">
                                    <bdi>{closureLabel(b)}</bdi>
                                  </h3>
                                </div>
                                <Badge tone={phase === "activeNow" ? "copper" : "neutral"} dot>
                                  {dc(phase)}
                                </Badge>
                              </div>

                              <dl className="mt-5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2">
                                <div className="rounded-2xl border border-border bg-secondary/40 px-3.5 py-3">
                                  <dt className="text-[0.68rem] font-extrabold uppercase tracking-wide text-muted-foreground">
                                    {dc("closedFrom")}
                                  </dt>
                                  <dd className="mt-1 break-words text-base font-extrabold tabular-nums text-foreground">
                                    <bdi>{fmt(b.start)}</bdi>
                                  </dd>
                                </div>
                                <span aria-hidden className="grid place-items-center text-copper">
                                  <MoveRight size={18} className="rtl:rotate-180" />
                                </span>
                                <div className="rounded-2xl border border-border bg-secondary/40 px-3.5 py-3">
                                  <dt className="text-[0.68rem] font-extrabold uppercase tracking-wide text-muted-foreground">
                                    {dc("reopenDate")}
                                  </dt>
                                  <dd className="mt-1 break-words text-base font-extrabold tabular-nums text-foreground">
                                    <bdi>{fmt(b.end)}</bdi>
                                  </dd>
                                </div>
                              </dl>

                              <div className="mt-3 flex flex-wrap items-center gap-2">
                                <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-extrabold text-foreground">
                                  <BedDouble size={14} className="text-copper" aria-hidden />
                                  <bdi>
                                    {dashboardCount(lang, affectedRooms, "units")} ·{" "}
                                    {bc("adm.inv.rooms")}
                                  </bdi>
                                </span>
                                {b.reason && (
                                  <span className="inline-flex min-h-9 min-w-0 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-semibold text-muted-foreground">
                                    <Wrench
                                      size={14}
                                      className="shrink-0 text-copper"
                                      aria-hidden
                                    />
                                    <span className="break-words">{b.reason}</span>
                                  </span>
                                )}
                              </div>

                              {canWrite && (
                                <div className="mt-auto flex flex-wrap gap-2 pt-5">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="min-h-11 flex-1 rounded-full border-copper/35 bg-card px-4 font-extrabold hover:border-copper hover:bg-copper/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                                    aria-label={`${dc("editBlock")}: ${closureLabel(b)} ${fmt(b.start)} - ${fmt(b.end)}`}
                                    disabled={busy}
                                    onClick={() => setEditBlock({ ...b })}
                                  >
                                    <Pencil size={16} aria-hidden />
                                    {dc("editBlock")}
                                  </Button>
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="min-h-11 flex-1 rounded-full border-emerald-600/40 bg-emerald-500/10 px-4 font-extrabold text-emerald-800 hover:bg-emerald-500/20 hover:text-emerald-900 focus-visible:ring-2 focus-visible:ring-emerald-600 dark:text-emerald-200 dark:hover:text-emerald-100"
                                    aria-label={`${dc("openBlockDays")}: ${closureLabel(b)} ${fmt(b.start)} - ${fmt(b.end)}`}
                                    disabled={busy}
                                    onClick={() => setPendingDeleteBlock(b)}
                                  >
                                    <DoorOpen size={16} aria-hidden />
                                    {dc("openBlockDays")}
                                  </Button>
                                </div>
                              )}
                            </div>
                          </article>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </Panel>
          </section>

          <div hidden={closuresTab !== "calendar"}>
            <AvailabilityCalendar canWrite={canWrite} onCloseRooms={closeFromCalendar} />
          </div>
        </>
      )}

      {!closuresMode && (
        <>
          <SubTabs
            tabs={[
              { id: "categories", label: bc("adm.inv.categories"), count: categories.length },
              {
                id: "rooms",
                label: bc("adm.inv.rooms"),
                count: data.rooms.length - legacyRoomCount,
              },
              { id: "archive", label: dc("archiveRoomsCategories"), count: archiveCount },
            ]}
            value={inventoryTab}
            onChange={selectInventoryTab}
          />
          <section
            id="room-categories"
            hidden={inventoryTab !== "categories"}
            className="scroll-mt-24"
            aria-label={bc("adm.inv.categories")}
          >
            <Panel
              title={bc("adm.inv.categories")}
              icon={Layers}
              bodyClassName="p-4 sm:p-5"
              action={
                canWrite && missingCategory ? (
                  <Button
                    size="sm"
                    className="min-h-11 rounded-full px-5 font-extrabold transition focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                    onClick={() =>
                      setEditCat({
                        id: makeId("cat"),
                        name: { ...emptyL(), en: missingCategory.label },
                        description: emptyL(),
                        maxOccupancy: missingCategory.maxOccupancy,
                        minOccupancy: missingCategory.minOccupancy,
                        beds: "",
                        amenities: [],
                        photos: [],
                        active: true,
                        archived: false,
                        isTest: false,
                      })
                    }
                  >
                    <Plus />
                    {bc("adm.inv.addCategory")} {missingCategory.label}
                  </Button>
                ) : undefined
              }
            >
              <div className="mb-5 flex flex-wrap items-center gap-3 rounded-3xl border border-copper/35 bg-card px-4 py-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-copper text-copper-foreground">
                  <Sparkles size={20} aria-hidden />
                </span>
                <p className="min-w-0 flex-1 text-sm font-semibold leading-6 text-foreground/90">
                  {dc("fixedCategoriesHint")} {dc("archivedCategoriesHidden")}
                </p>
                {archivedCategoryCount > 0 && (
                  <span
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-secondary px-3 text-xs font-extrabold text-foreground"
                    aria-label={`${dc("legacyRoom")}: ${formatNumber(lang, archivedCategoryCount)}`}
                  >
                    <Archive size={14} className="text-copper" aria-hidden />
                    {dc("legacyRoom")}
                    <bdi className="tabular-nums">{formatNumber(lang, archivedCategoryCount)}</bdi>
                  </span>
                )}
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="min-h-11 rounded-full px-4 font-extrabold"
                >
                  <a
                    href="#rooms-categories-archive"
                    aria-controls="rooms-categories-archive-content"
                    onClick={() => selectInventoryTab("archive")}
                  >
                    <Archive size={16} aria-hidden />
                    {dc("archiveRoomsCategories")} ({formatNumber(lang, archiveCount)})
                  </a>
                </Button>
              </div>
              <ul className="grid gap-5 lg:grid-cols-3" aria-label={bc("adm.inv.categories")}>
                {categories.map((c) => {
                  const units = data.rooms.filter((r) => r.categoryId === c.id);
                  const sellableUnits = units.filter(isSellableRoom).length;
                  const kind = canonicalRoomKind(c);
                  const CategoryIcon =
                    kind === "single" ? UserRound : kind === "triple" ? UsersRound : Users;
                  const categoryName = importedText(c.name, lang) || dc("unnamedRoom");
                  return (
                    <li key={c.id} className="min-w-0">
                      <article
                        data-room-category-card={kind ?? c.id}
                        className={`group relative flex h-full flex-col overflow-hidden rounded-[1.75rem] border bg-card transition duration-300 ${c.active ? "border-border/80 hover:border-copper/50" : "border-dashed border-border opacity-90"}`}
                      >
                        <div
                          aria-hidden
                          className="h-1.5 bg-gradient-to-r from-copper via-amber-400 to-primary"
                        />
                        <div className="flex flex-1 flex-col p-5">
                          <div className="flex items-start justify-between gap-3">
                            <span className="grid size-14 shrink-0 place-items-center rounded-[1.15rem] border border-copper/25 bg-gradient-to-br from-copper/25 via-secondary to-background text-copper">
                              <CategoryIcon size={27} strokeWidth={1.7} aria-hidden />
                            </span>
                            <div className="flex min-w-0 flex-wrap justify-end gap-1.5">
                              <Badge tone={c.active ? "success" : "neutral"} dot>
                                {c.active ? bc("adm.inv.active") : dc("galleryCategoryInactive")}
                              </Badge>
                              {c.isTest && <Badge tone="copper">{dc("testDataBadge")}</Badge>}
                            </div>
                          </div>

                          <p className="mt-5 text-[0.68rem] font-extrabold uppercase tracking-[0.18em] text-copper">
                            <bdi>{kind ?? bc("adm.inv.category")}</bdi>
                          </p>
                          <h3 className="mt-1 break-words text-2xl font-extrabold leading-tight text-foreground">
                            <bdi>{categoryName}</bdi>
                          </h3>

                          <dl className="mt-5 grid grid-cols-2 gap-2.5">
                            <div className="rounded-2xl border border-border/80 bg-background/60 px-3.5 py-3">
                              <dt className="flex items-center gap-1.5 text-[0.68rem] font-extrabold uppercase tracking-wide text-muted-foreground">
                                <Users size={13} className="text-copper" aria-hidden />
                                {bc("adm.inv.maxOcc")}
                              </dt>
                              <dd className="mt-1 text-lg font-extrabold tabular-nums text-foreground">
                                ≤ <bdi>{formatNumber(lang, c.maxOccupancy)}</bdi>
                              </dd>
                            </div>
                            <div className="rounded-2xl border border-border/80 bg-background/60 px-3.5 py-3">
                              <dt className="flex items-center gap-1.5 text-[0.68rem] font-extrabold uppercase tracking-wide text-muted-foreground">
                                <DoorOpen size={13} className="text-copper" aria-hidden />
                                {bc("adm.inv.rooms")}
                              </dt>
                              <dd className="mt-1 text-lg font-extrabold tabular-nums text-foreground">
                                <bdi>
                                  {formatNumber(lang, sellableUnits)} /{" "}
                                  {dashboardCount(lang, units.length, "units")}
                                </bdi>
                              </dd>
                            </div>
                          </dl>

                          {importedText(c.description, lang) && (
                            <p className="mt-4 line-clamp-3 text-sm leading-6 text-muted-foreground">
                              {importedText(c.description, lang)}
                            </p>
                          )}
                          {(c.beds || c.amenities.length > 0) && (
                            <ul className="mt-4 flex flex-wrap gap-2">
                              {c.beds && (
                                <li className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-secondary/40 px-2.5 text-xs font-bold text-foreground">
                                  <BedDouble size={13} className="text-copper" aria-hidden />
                                  <bdi>{c.beds}</bdi>
                                </li>
                              )}
                              {c.amenities.slice(0, 6).map((amenity) => (
                                <li
                                  key={amenity}
                                  className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-secondary/40 px-2.5 text-xs font-semibold text-foreground/85"
                                >
                                  <Sparkles size={12} className="text-copper" aria-hidden />
                                  {ui(amenity)}
                                </li>
                              ))}
                              {c.amenities.length > 6 && (
                                <li className="inline-flex min-h-8 items-center rounded-full border border-copper/40 bg-copper/10 px-2.5 text-xs font-extrabold text-copper">
                                  +{formatNumber(lang, c.amenities.length - 6)}
                                </li>
                              )}
                            </ul>
                          )}

                          {(c.discountPercent ?? 0) > 0 &&
                            c.discountStartDate &&
                            c.discountEndDate && (
                              <p className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-copper px-3 py-1.5 text-xs font-extrabold text-copper-foreground">
                                <BadgeCheck size={14} aria-hidden />
                                {c.discountPercent}% · {fmt(c.discountStartDate)} →{" "}
                                {fmt(c.discountEndDate)}
                              </p>
                            )}

                          <div className="mt-4">
                            <BookingVisibilityNote categoryId={c.id} />
                          </div>

                          {canWrite && (
                            <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
                              <Button
                                variant="outline"
                                size="sm"
                                className="min-h-11 flex-1 rounded-full border-copper/35 bg-card px-4 font-extrabold transition hover:border-copper hover:bg-copper/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                                aria-label={`${dc("editCategory")}: ${categoryName}`}
                                title={`${dc("editCategory")}: ${categoryName}`}
                                disabled={busy}
                                onClick={() => setEditCat(c)}
                              >
                                <Pencil size={16} aria-hidden />
                                {dc("editCategory")}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                className={`min-h-11 rounded-full border px-4 font-extrabold transition focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card ${c.active ? "border-emerald-600/35 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 hover:text-emerald-900 dark:text-emerald-200 dark:hover:text-emerald-100" : "border-copper/40 bg-copper/10 text-copper hover:bg-copper/20 hover:text-copper"}`}
                                title={`${dc(c.active ? "deactivate" : "activate")}: ${categoryName}`}
                                aria-label={`${dc(c.active ? "deactivate" : "activate")}: ${categoryName}`}
                                aria-pressed={c.active}
                                disabled={busy}
                                onClick={() =>
                                  void saveCat({ ...c, photos: [], active: !c.active })
                                }
                              >
                                <Power size={16} aria-hidden />
                                {dc(c.active ? "deactivate" : "activate")}
                              </Button>
                            </div>
                          )}
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
              {categories.length === 0 && (
                <EmptyState icon={Layers} title={bc("adm.inv.categories")} />
              )}
            </Panel>
          </section>

          <section
            id="physical-rooms"
            hidden={inventoryTab !== "rooms"}
            className="scroll-mt-24"
            aria-label={bc("adm.inv.rooms")}
          >
            <Panel
              title={bc("adm.inv.rooms")}
              icon={DoorOpen}
              bodyClassName="p-0"
              action={
                canWrite ? (
                  <Button
                    size="sm"
                    className="min-h-11 rounded-full px-5 font-extrabold focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                    disabled={categories.length === 0}
                    onClick={() =>
                      setEditRoom({
                        id: makeId("room"),
                        categoryId: categories[0]?.id ?? "",
                        label: "",
                        description: emptyL(),
                        amenities: [],
                        photos: [],
                        beds: "",
                        sizeSqm: null,
                        floorLabel: "",
                        viewLabel: "",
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
              <div className="space-y-5 p-4 sm:p-5">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Sparkles size={16} className="text-copper" />
                      {bc("adm.inv.rooms")}:{" "}
                      <bdi className="tabular-nums">
                        {formatNumber(lang, visibleRooms.length)} /{" "}
                        {formatNumber(lang, data.rooms.length)}
                      </bdi>
                    </p>
                    <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
                      {dc("physicalRoomsHint")}
                    </p>
                  </div>
                  {legacyRoomCount > 0 && (
                    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background/60 px-4 text-sm font-semibold transition hover:border-copper/50">
                      <Archive size={16} className="text-copper" />
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={showLegacyRooms}
                        onChange={(e) => setShowLegacyRooms(e.target.checked)}
                      />
                      {dc("showLegacyRooms")} ({formatNumber(lang, legacyRoomCount)})
                    </label>
                  )}
                </div>
                <div className="grid gap-3 rounded-3xl border border-border bg-secondary/30 p-4 sm:grid-cols-2 xl:grid-cols-[minmax(16rem,1fr)_12rem_12rem_12rem]">
                  <label className="block sm:col-span-2 xl:col-span-1">
                    <span className="mb-1.5 block text-[0.68rem] font-extrabold uppercase tracking-wide text-muted-foreground">
                      {dc("roomSearchPlaceholder")}
                    </span>
                    <span className="relative block">
                      <Search
                        size={18}
                        className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted-foreground"
                      />
                      <input
                        value={roomQuery}
                        onChange={(e) => setRoomQuery(e.target.value)}
                        placeholder={dc("roomSearchPlaceholder")}
                        className="min-h-12 w-full rounded-2xl border border-border bg-card ps-11 pe-4 text-sm font-semibold outline-none transition placeholder:font-medium placeholder:text-muted-foreground focus:border-copper/60 focus:ring-4 focus:ring-copper/15"
                      />
                    </span>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-[0.68rem] font-extrabold uppercase tracking-wide text-muted-foreground">
                      {bc("adm.inv.category")}
                    </span>
                    <span className="relative block">
                      <SlidersHorizontal
                        size={16}
                        className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                      />
                      <select
                        value={roomCategoryFilter}
                        onChange={(e) => setRoomCategoryFilter(e.target.value)}
                        className="min-h-12 w-full appearance-none rounded-2xl border border-border bg-card ps-9 pe-3 text-sm font-semibold outline-none focus:border-copper/60 focus:ring-4 focus:ring-copper/15"
                      >
                        <option value="all">{dc("roomAllCategories")}</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {importedText(c.name, lang) || dc("unnamedRoom")}
                          </option>
                        ))}
                        {showLegacyRooms &&
                          data.categories
                            .filter((c) => !canonicalCategoryIds.has(c.id))
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {importedText(c.name, lang) || dc("unnamedRoom")}
                              </option>
                            ))}
                      </select>
                    </span>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-[0.68rem] font-extrabold uppercase tracking-wide text-muted-foreground">
                      {bc("adm.pay.status")}
                    </span>
                    <select
                      value={roomStatusFilter}
                      onChange={(e) => setRoomStatusFilter(e.target.value)}
                      className="min-h-12 w-full rounded-2xl border border-border bg-card px-3 text-sm font-semibold outline-none focus:border-copper/60 focus:ring-4 focus:ring-copper/15"
                    >
                      <option value="all">{dc("roomAllStatuses")}</option>
                      <option value="in_service">{o("rs_in_service")}</option>
                      <option value="maintenance">{o("rs_maintenance")}</option>
                      <option value="out_of_service">{o("rs_out_of_service")}</option>
                      <option value="inactive">{dc("galleryCategoryInactive")}</option>
                      <option value="closed">{dc("closedNow")}</option>
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-[0.68rem] font-extrabold uppercase tracking-wide text-muted-foreground">
                      {dc("roomSort")}
                    </span>
                    <select
                      value={roomSort}
                      onChange={(e) => setRoomSort(e.target.value as typeof roomSort)}
                      className="min-h-12 w-full rounded-2xl border border-border bg-card px-3 text-sm font-semibold outline-none focus:border-copper/60 focus:ring-4 focus:ring-copper/15"
                    >
                      <option value="name">
                        {dc("roomSort")}: {dc("roomSortName")}
                      </option>
                      <option value="category">
                        {dc("roomSort")}: {dc("roomSortCategory")}
                      </option>
                      <option value="status">
                        {dc("roomSort")}: {dc("roomSortStatus")}
                      </option>
                    </select>
                  </label>
                </div>
                {data.rooms.length === 0 ? (
                  <EmptyState icon={DoorOpen} title={dc("noRoomsYet")} />
                ) : visibleRooms.length === 0 ? (
                  <EmptyState icon={Search} title={dc("noRoomsMatch")} />
                ) : (
                  <ul
                    className="grid gap-5 sm:grid-cols-2 2xl:grid-cols-3"
                    aria-label={bc("adm.inv.rooms")}
                  >
                    {visibleRooms.map((r) => {
                      const st = r.status ?? "in_service";
                      const closed = data.blocks.find(
                        (b) => closureCoversRoom(b, r) && b.start <= today && b.end > today,
                      );
                      const legacy = isLegacyRoom(r);
                      const meta = [
                        r.beds ? { icon: BedDouble, text: r.beds } : null,
                        r.sizeSqm
                          ? { icon: Ruler, text: `${formatNumber(lang, r.sizeSqm)} m²` }
                          : null,
                        r.floorLabel ? { icon: Building2, text: r.floorLabel } : null,
                        r.viewLabel ? { icon: Eye, text: r.viewLabel } : null,
                      ].filter(Boolean) as { icon: typeof BedDouble; text: string }[];
                      return (
                        <li key={r.id}>
                          <article
                            className={`group flex h-full flex-col overflow-hidden rounded-[1.75rem] border bg-card transition duration-300 ${legacy ? "border-dashed border-border opacity-80" : "border-border/80 hover:border-copper/50"}`}
                          >
                            <div className="relative aspect-[16/10] overflow-hidden bg-gradient-to-br from-copper/25 via-secondary to-background">
                              {(r.photos?.length ?? 0) > 0 ? (
                                <GalleryMediaPreview
                                  url={r.photos![0]!}
                                  type="image"
                                  alt={r.photoAlts?.[0] ?? ""}
                                  className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                                  placeholderClassName="h-full w-full"
                                />
                              ) : (
                                <div className="grid h-full place-items-center text-copper/70">
                                  <BedDouble size={54} strokeWidth={1.2} />
                                </div>
                              )}
                              <div className="absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 bg-gradient-to-b from-black/55 to-transparent p-3 pb-8">
                                <span className="rounded-full bg-black/55 px-3 py-1 text-xs font-bold text-white backdrop-blur">
                                  {roomCategoryName(r)}
                                </span>
                                <span className="inline-flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-xs font-bold text-white backdrop-blur">
                                  <Camera size={13} />
                                  {formatNumber(lang, r.photos?.length ?? 0)}
                                </span>
                              </div>
                              <div className="absolute inset-x-0 bottom-0 flex flex-wrap gap-1.5 bg-gradient-to-t from-black/60 to-transparent p-3 pt-8">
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
                                {legacy && <Badge tone="neutral">{dc("legacyRoom")}</Badge>}
                              </div>
                            </div>
                            <div className="flex flex-1 flex-col p-5">
                              <p className="text-[0.68rem] font-bold uppercase tracking-[0.18em] text-copper">
                                {bc("adm.inv.label")}
                              </p>
                              <h3 className="mt-1 break-words text-xl font-extrabold leading-tight text-foreground">
                                <bdi>{r.label || dc("unnamedRoom")}</bdi>
                              </h3>
                              {meta.length > 0 && (
                                <ul className="mt-4 flex flex-wrap gap-2">
                                  {meta.map(({ icon: Icon, text }) => (
                                    <li
                                      key={text}
                                      className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-secondary/40 px-2.5 text-xs font-bold text-foreground"
                                    >
                                      <Icon size={13} className="text-copper" />
                                      {text}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {r.description && importedText(r.description, lang) && (
                                <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted-foreground">
                                  {importedText(r.description, lang)}
                                </p>
                              )}
                              {(r.amenities?.length ?? 0) > 0 && (
                                <ul className="mt-3 flex flex-wrap gap-1.5">
                                  {(r.amenities ?? []).slice(0, 5).map((amenity) => (
                                    <li
                                      key={amenity}
                                      className="inline-flex min-h-7 items-center gap-1 rounded-full border border-border bg-secondary/40 px-2 text-[0.7rem] font-semibold text-foreground/85"
                                    >
                                      <Sparkles size={11} className="text-copper" aria-hidden />
                                      {ui(amenity)}
                                    </li>
                                  ))}
                                  {(r.amenities?.length ?? 0) > 5 && (
                                    <li className="inline-flex min-h-7 items-center rounded-full border border-copper/40 bg-copper/10 px-2 text-[0.7rem] font-extrabold text-copper">
                                      +{formatNumber(lang, (r.amenities?.length ?? 0) - 5)}
                                    </li>
                                  )}
                                </ul>
                              )}
                              {r.notes && (
                                <p className="mt-3 line-clamp-2 border-s-2 border-copper/50 ps-3 text-sm leading-6 text-muted-foreground">
                                  {r.notes}
                                </p>
                              )}
                              {canWrite && (
                                <div className="mt-auto flex flex-wrap items-center gap-2 pt-5">
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="min-h-11 flex-1 rounded-full border-copper/35 bg-card px-4 font-extrabold hover:border-copper hover:bg-copper/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card"
                                    aria-label={`${dc("editRoom")}: ${r.label}`}
                                    onClick={() => setEditRoom(r)}
                                  >
                                    <Pencil size={16} />
                                    {dc("editRoom")}
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className={`min-h-11 rounded-full border px-4 font-extrabold focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card ${r.active ? "border-emerald-600/35 bg-emerald-500/10 text-emerald-800 hover:bg-emerald-500/20 hover:text-emerald-900 dark:text-emerald-200 dark:hover:text-emerald-100" : "border-copper/40 bg-copper/10 text-copper hover:bg-copper/20 hover:text-copper"}`}
                                    title={`${dc(r.active ? "deactivate" : "activate")}: ${r.label}`}
                                    aria-label={`${dc(r.active ? "deactivate" : "activate")}: ${r.label}`}
                                    aria-pressed={r.active}
                                    disabled={busy}
                                    onClick={() => void saveRoom({ ...r, active: !r.active })}
                                  >
                                    {r.active ? (
                                      <CircleCheck size={16} aria-hidden />
                                    ) : (
                                      <Circle size={16} aria-hidden />
                                    )}
                                    {dc(r.active ? "deactivate" : "activate")}
                                  </Button>
                                </div>
                              )}
                            </div>
                          </article>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </Panel>
          </section>

          <section
            id="rooms-categories-archive"
            hidden={inventoryTab !== "archive"}
            className="scroll-mt-24"
            aria-label={dc("archiveRoomsCategories")}
          >
            <Panel title={dc("archiveRoomsCategories")} icon={Archive} bodyClassName="p-4 sm:p-5">
              <p className="text-sm font-semibold leading-6 text-foreground/90">
                {dc("archiveRoomsCategoriesHint")}
              </p>
              <div id="rooms-categories-archive-content" className="mt-5 space-y-6">
                {archiveCount === 0 ? (
                  <EmptyState icon={Archive} title={dc("archiveEmpty")} />
                ) : (
                  <>
                    {archiveNothingToRestore && (
                      <p className="rounded-3xl border border-border bg-secondary/40 px-4 py-3.5 text-sm font-bold leading-6 text-foreground">
                        {dc("archiveNothingToRestore")}
                      </p>
                    )}
                    <div>
                      <h3 className="text-base font-extrabold text-foreground">
                        {dc("archivedCategories")} ({formatNumber(lang, archivedCategories.length)})
                      </h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        {dc("archiveCategoryFixedHint")}
                      </p>
                      <ul className="mt-3 divide-y divide-border rounded-3xl border border-border bg-background/50">
                        {archivedCategories.map((category) => {
                          const name = importedText(category.name, lang) || dc("unnamedRoom");
                          const roomCount = data.rooms.filter(
                            (room) => room.categoryId === category.id,
                          ).length;
                          const restorePlan = archivedCategoryRestorePlan(
                            category,
                            data.categories,
                            data.rooms,
                          );
                          return (
                            <li
                              key={category.id}
                              className="flex flex-wrap items-center gap-3 px-4 py-3.5"
                            >
                              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-secondary text-copper">
                                <Layers size={18} aria-hidden />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="break-words font-extrabold text-foreground">
                                  <bdi>{name}</bdi>
                                </p>
                                <p className="text-sm text-muted-foreground">
                                  ≤ {formatNumber(lang, category.maxOccupancy)} ·{" "}
                                  {dashboardCount(lang, roomCount, "units")}
                                </p>
                                {!restorePlan && roomCount === 0 && (
                                  <p className="mt-1 max-w-xl text-sm font-semibold leading-6 text-foreground/85">
                                    {dc("archiveEmptyCategoryHint")}
                                  </p>
                                )}
                              </div>
                              <Badge tone="neutral">{dc("archivedCategories")}</Badge>
                              {canWrite && category.archived && roomCount === 0 && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="min-h-11 rounded-full border border-destructive/40 bg-card px-4 font-extrabold text-destructive hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-destructive"
                                  title={`${dc("deleteArchivedCategory")}: ${name}`}
                                  aria-label={`${dc("deleteArchivedCategory")}: ${name}`}
                                  disabled={busy}
                                  onClick={() => setPendingDeleteCategory(category)}
                                >
                                  <Trash2 size={16} aria-hidden />
                                  {dc("deleteArchivedCategory")}
                                </Button>
                              )}
                              {canWrite &&
                                (restorePlan ? (
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="min-h-11 rounded-full px-4 font-extrabold"
                                    disabled={busy}
                                    onClick={() => void restoreCategory(category)}
                                  >
                                    <ArchiveRestore size={16} aria-hidden />
                                    {restorePlan.mode === "category" ? (
                                      restorePlan.asKind ? (
                                        <>
                                          {dc("restoreCategoryAs")}{" "}
                                          <bdi>
                                            {
                                              CANONICAL_ROOM_CATEGORIES.find(
                                                (entry) => entry.kind === restorePlan.asKind,
                                              )?.label
                                            }
                                          </bdi>
                                        </>
                                      ) : (
                                        dc("restoreCategory")
                                      )
                                    ) : (
                                      <>
                                        {dc("restoreCategoryRoomsTo")}{" "}
                                        <bdi>
                                          {importedText(restorePlan.target.name, lang) ||
                                            restorePlan.target.name.en}
                                        </bdi>
                                      </>
                                    )}
                                  </Button>
                                ) : (
                                  <span className="inline-flex min-h-10 items-center rounded-full border border-border bg-secondary/50 px-3.5 text-xs font-extrabold text-foreground">
                                    {dc(
                                      roomCount === 0
                                        ? "archiveEmptyCategoryStatus"
                                        : "restoreUnavailable",
                                    )}
                                  </span>
                                ))}
                            </li>
                          );
                        })}
                      </ul>
                    </div>

                    <div>
                      <h3 className="text-base font-extrabold text-foreground">
                        {dc("archivedRooms")} ({formatNumber(lang, archivedRooms.length)})
                      </h3>
                      {archivedRooms.length === 0 ? (
                        <p className="mt-3 rounded-3xl border border-border bg-background/50 px-4 py-4 text-sm font-semibold leading-6 text-foreground">
                          {dc("archiveNoArchivedRooms")}
                        </p>
                      ) : (
                        <ul className="mt-3 divide-y divide-border rounded-3xl border border-border bg-background/50">
                          {archivedRooms.map((room) => {
                            const restorePlan = archivedRoomRestorePlan(room, data.categories);
                            const target = restorePlan?.target ?? null;
                            const targetName = restorePlan?.asKind
                              ? (CANONICAL_ROOM_CATEGORIES.find(
                                  (entry) => entry.kind === restorePlan.asKind,
                                )?.label ?? null)
                              : target
                                ? importedText(target.name, lang) || target.name.en
                                : null;
                            return (
                              <li
                                key={room.id}
                                className="flex flex-wrap items-center gap-3 px-4 py-3.5"
                              >
                                <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-secondary text-copper">
                                  <DoorOpen size={18} aria-hidden />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="break-words font-extrabold text-foreground">
                                    <bdi>{room.label || dc("unnamedRoom")}</bdi>
                                  </p>
                                  <p className="text-sm text-muted-foreground">
                                    <bdi>{roomCategoryName(room)}</bdi> ·{" "}
                                    {room.active
                                      ? o(`rs_${room.status ?? "in_service"}`)
                                      : dc("galleryCategoryInactive")}
                                  </p>
                                </div>
                                <Badge tone="neutral">
                                  {isLegacyRoom(room) ? dc("legacyRoom") : dc("archivedRooms")}
                                </Badge>
                                {canWrite &&
                                  (target && targetName ? (
                                    <Button
                                      type="button"
                                      size="sm"
                                      className="min-h-11 rounded-full px-4 font-extrabold"
                                      disabled={busy}
                                      onClick={() => void restoreRoom(room)}
                                    >
                                      <ArchiveRestore size={16} aria-hidden />
                                      {dc("restoreRoomTo")} <bdi>{targetName}</bdi>
                                    </Button>
                                  ) : (
                                    <span className="text-xs font-bold text-muted-foreground">
                                      {dc("restoreUnavailable")}
                                    </span>
                                  ))}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </>
                )}
              </div>
            </Panel>
          </section>
        </>
      )}

      {editCat && (
        <CategoryModal
          cat={editCat}
          onSave={(c) => saveCat(c, true)}
          onClose={() => setEditCat(null)}
          onDelete={
            canWrite && data.categories.some((x) => x.id === editCat.id)
              ? () => tryDeleteCategory(editCat)
              : undefined
          }
        />
      )}
      {editRoom && (
        <RoomModal
          room={editRoom}
          onSave={(r) => saveRoom(r, true)}
          onClose={() => setEditRoom(null)}
          onDelete={
            canWrite && data.rooms.some((x) => x.id === editRoom.id)
              ? () => setPendingDeleteRoom(editRoom)
              : undefined
          }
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
          <div className="space-y-5">
            <div className="flex items-start gap-3 rounded-3xl border border-destructive/40 bg-destructive/10 p-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-destructive/40 bg-card text-destructive">
                <TriangleAlert size={20} aria-hidden />
              </span>
              <p className="text-sm font-semibold leading-6 text-foreground">
                {dc("categoryDeleteBlocked")}
              </p>
            </div>
            <ul className="flex flex-wrap gap-2">
              {data.rooms
                .filter((room) => room.categoryId === blockedDeleteCategory.id)
                .map((room) => (
                  <li
                    key={room.id}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-border bg-secondary/40 px-3.5 text-sm font-extrabold text-foreground"
                  >
                    <BedDouble size={15} className="text-copper" aria-hidden />
                    <bdi>{room.label || dc("unnamedRoom")}</bdi>
                  </li>
                ))}
            </ul>
            <a
              href="#physical-rooms"
              className="inline-flex min-h-11 items-center rounded-full bg-primary px-5 py-2 text-sm font-extrabold text-primary-foreground focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2"
              onClick={() => {
                setBlockedDeleteCategory(null);
                setEditCat(null);
                selectInventoryTab("rooms");
              }}
            >
              {dc("goToPhysicalRooms")}
            </a>
          </div>
        </Modal>
      )}
      {pendingDeleteCategory && (
        <ConfirmDialog
          message={`${dc(
            pendingDeleteCategory.archived
              ? "deleteArchivedCategoryConfirm"
              : "deleteCategoryConfirm",
          )} ${importedText(pendingDeleteCategory.name, lang) || dc("unnamedRoom")}`}
          busy={busy}
          onCancel={() => setPendingDeleteCategory(null)}
          onConfirm={() => void deleteCategory(pendingDeleteCategory)}
        />
      )}
      <Toast message={msg} />
    </div>
  );
}

function FormSection({
  icon: Icon,
  title,
  hint,
  children,
}: {
  icon: typeof Layers;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-border bg-secondary/30 p-4 sm:p-5">
      <div className="mb-4 flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl border border-copper/30 bg-card text-copper">
          <Icon size={18} aria-hidden />
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-extrabold leading-snug text-foreground">{title}</h3>
          {hint && <p className="mt-0.5 text-sm leading-6 text-muted-foreground">{hint}</p>}
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function PremiumSaveBar({
  disabled,
  label,
  onClick,
}: {
  disabled: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <div className="sticky bottom-0 z-10 -mb-1 flex flex-wrap items-center justify-end gap-3 rounded-3xl border border-border bg-card p-3">
      <Button
        variant="ghost"
        className={`${btnPrimary} min-w-44`}
        disabled={disabled}
        onClick={onClick}
      >
        {label}
      </Button>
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

function DangerZone({
  label,
  buttonLabel,
  disabled,
  onDelete,
}: {
  label: string;
  buttonLabel: string;
  disabled: boolean;
  onDelete: () => void;
}) {
  const dc = useDashboardCopy();
  return (
    <section
      aria-label={dc("dangerZone")}
      className="rounded-3xl border border-destructive/40 bg-destructive/5 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-destructive">
            <TriangleAlert size={18} aria-hidden />
            {dc("dangerZone")}
          </h3>
          <p className="mt-1 break-words text-sm font-semibold text-muted-foreground">
            <bdi>{label}</bdi>
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          className={btnDanger}
          title={`${buttonLabel}: ${label}`}
          aria-label={`${buttonLabel}: ${label}`}
          disabled={disabled}
          onClick={onDelete}
        >
          <Trash2 size={16} aria-hidden />
          {buttonLabel}
        </Button>
      </div>
    </section>
  );
}

function CategoryModal({
  cat,
  onSave,
  onClose,
  onDelete,
}: {
  cat: RoomCategory;
  onSave: (c: RoomCategory) => Promise<SaveResult | null>;
  onClose: () => void;
  onDelete?: (() => void) | undefined;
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
    if (!canonicalRoomKind(c)) {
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
        photos: [],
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
      <div className="space-y-5">
        <div className="overflow-hidden rounded-3xl border border-copper/30 bg-secondary/40">
          <div
            aria-hidden
            className="h-1.5 bg-gradient-to-r from-copper via-amber-400 to-primary"
          />
          <div className="flex flex-wrap items-center gap-4 p-5">
            <span className="grid size-14 shrink-0 place-items-center rounded-[1.15rem] border border-copper/30 bg-card text-copper">
              {canonicalRoomKind(c) === "single" ? (
                <UserRound size={27} strokeWidth={1.7} aria-hidden />
              ) : canonicalRoomKind(c) === "triple" ? (
                <UsersRound size={27} strokeWidth={1.7} aria-hidden />
              ) : (
                <Users size={27} strokeWidth={1.7} aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.68rem] font-extrabold uppercase tracking-[0.18em] text-copper">
                <bdi>{canonicalRoomKind(c) ?? bc("adm.inv.category")}</bdi>
              </p>
              <p className="mt-0.5 break-words text-2xl font-extrabold leading-tight text-foreground">
                <bdi>{importedText(c.name, lang) || c.name.en}</bdi>
              </p>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">
                {dc("fixedCategoriesHint")}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <Badge tone={c.active ? "success" : "neutral"} dot>
                {c.active ? bc("adm.inv.active") : dc("galleryCategoryInactive")}
              </Badge>
              {c.isTest && <Badge tone="copper">{dc("testDataBadge")}</Badge>}
              <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-extrabold tabular-nums text-foreground">
                <Users size={14} className="text-copper" aria-hidden />≤{" "}
                {formatNumber(lang, c.maxOccupancy)}
              </span>
            </div>
          </div>
        </div>
        <FormSection icon={Layers} title={bc("adm.inv.category")}>
          <LocalizedField
            maxLength={300}
            label="Description"
            value={c.description}
            error={descriptionError.message}
            errorLang={descriptionError.lang as never}
            onChange={(v) => setC({ ...c, description: v })}
            multiline
          />
          <label className="block text-sm font-bold text-foreground">
            {bc("adm.inv.beds")}
            <input
              autoComplete="off"
              maxLength={200}
              className={inputCls + " mt-1.5"}
              value={c.beds}
              aria-invalid={errors["beds"] ? true : undefined}
              aria-describedby={errors["beds"] ? "category-beds-error" : undefined}
              onChange={(e) => setC({ ...c, beds: e.target.value })}
            />
            <FieldError id="category-beds-error" message={errors["beds"]} />
          </label>
        </FormSection>
        <FormSection icon={Percent} title={dc("discountPercent")} hint={dc("discountHint")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-sm font-bold text-foreground">
              {dc("discountPercent")}
              <input
                type="number"
                min={0}
                max={100}
                step="0.01"
                inputMode="decimal"
                dir="ltr"
                className={inputCls + " mt-1.5"}
                value={c.discountPercent ?? 0}
                aria-invalid={errors["discountPercent"] ? true : undefined}
                aria-describedby={errors["discountPercent"] ? "category-discount-error" : undefined}
                onChange={(e) => setC({ ...c, discountPercent: Number(e.target.value) })}
              />
            </label>
            <label className="block text-sm font-bold text-foreground">
              {dc("discountStart")}
              <input
                type="date"
                lang="ar-EG"
                className={inputCls + " mt-1.5"}
                value={c.discountStartDate ?? ""}
                onChange={(e) => setC({ ...c, discountStartDate: e.target.value || null })}
              />
            </label>
            <label className="block text-sm font-bold text-foreground">
              {dc("discountEnd")}
              <input
                type="date"
                lang="ar-EG"
                className={inputCls + " mt-1.5"}
                value={c.discountEndDate ?? ""}
                onChange={(e) => setC({ ...c, discountEndDate: e.target.value || null })}
              />
            </label>
          </div>
          <FieldError id="category-discount-error" message={errors["discountPercent"]} />
        </FormSection>
        <label className="block text-sm font-bold text-foreground">
          {bc("adm.inv.amenities")}
          <input
            className={inputCls + " mt-1.5"}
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
        <label
          className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-3xl border px-4 py-3.5 text-sm font-bold transition-colors ${c.isTest ? "border-copper bg-copper/10" : "border-border bg-secondary/30 hover:border-copper/50"}`}
        >
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-current"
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
        {onDelete && (
          <DangerZone
            label={importedText(cat.name, lang) || dc("unnamedRoom")}
            buttonLabel={dc("deleteCategory")}
            disabled={saving}
            onDelete={onDelete}
          />
        )}
        <PremiumSaveBar
          disabled={saving || !dirty}
          label={o("save")}
          onClick={() => void submit()}
        />
      </div>
    </Modal>
  );
}

function RoomModal({
  room,
  onSave,
  onClose,
  onDelete,
}: {
  room: PhysicalRoom;
  onSave: (r: PhysicalRoom) => Promise<SaveResult | null>;
  onClose: () => void;
  onDelete?: (() => void) | undefined;
}) {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useBooking();
  const o = useOpsCopy();
  const dc = useDashboardCopy();
  const categories = canonicalRoomCategories(data.categories);
  const [r, setR] = useState<PhysicalRoom>({
    ...room,
    categoryId: categories.some((c) => c.id === room.categoryId)
      ? room.categoryId
      : (categories[0]?.id ?? ""),
    description: room.description ?? emptyL(),
    amenities: room.amenities ?? [],
    photos: room.photos ?? [],
    photoAlts: (room.photos ?? []).map((_, i) => room.photoAlts?.[i] ?? ""),
    beds: room.beds ?? "",
    sizeSqm: room.sizeSqm ?? null,
    floorLabel: room.floorLabel ?? "",
    viewLabel: room.viewLabel ?? "",
  });
  const dirty = !formValuesEqual(r, room);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  type PendingPhoto = {
    id: string;
    name: string;
    preview: string;
    progress: number;
    error?: string;
  };
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [draggingFiles, setDraggingFiles] = useState(false);
  const [dragPhotoIndex, setDragPhotoIndex] = useState<number | null>(null);
  const uploading = pendingPhotos.some((photo) => !photo.error);
  useEffect(
    () => () => {
      pendingPhotos.forEach((photo) => URL.revokeObjectURL(photo.preview));
    },
    // Preview URLs are revoked as each upload finishes; this only covers unmount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const setPhotos = (photos: string[], photoAlts: string[]) =>
    setR((current) => ({ ...current, photos, photoAlts }));
  const movePhoto = (from: number, to: number) => {
    const photos = [...(r.photos ?? [])];
    const photoAlts = photos.map((_, i) => r.photoAlts?.[i] ?? "");
    if (from < 0 || to < 0 || from >= photos.length || to >= photos.length || from === to) return;
    const [photo] = photos.splice(from, 1);
    const [alt] = photoAlts.splice(from, 1);
    photos.splice(to, 0, photo!);
    photoAlts.splice(to, 0, alt ?? "");
    setPhotos(photos, photoAlts);
  };
  const uploadPhotos = async (files: FileList | File[] | null) => {
    const chosen = files ? [...files] : [];
    if (!chosen.length) return;
    setErrors((prev) => ({ ...prev, photos: "" }));
    const pending = chosen.map((file) => ({
      id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2)}`,
      name: file.name,
      preview: URL.createObjectURL(file),
      progress: 0,
    }));
    setPendingPhotos((current) => [...current, ...pending]);
    for (const [index, file] of chosen.entries()) {
      const item = pending[index]!;
      try {
        const ref = await uploadSiteMedia(file, (progress) =>
          setPendingPhotos((current) =>
            current.map((photo) => (photo.id === item.id ? { ...photo, progress } : photo)),
          ),
        );
        setR((current) => ({
          ...current,
          photos: [...(current.photos ?? []), ref],
          photoAlts: [
            ...(current.photos ?? []).map((_, i) => current.photoAlts?.[i] ?? ""),
            file.name
              .replace(/\.[^.]+$/, "")
              .replace(/[-_]+/g, " ")
              .trim(),
          ],
        }));
        URL.revokeObjectURL(item.preview);
        setPendingPhotos((current) => current.filter((photo) => photo.id !== item.id));
      } catch (error) {
        const info = showSaveErrorToast(error, lang, {
          context: "room-photo-upload",
          fieldPath: "photos",
        });
        const message = info.fieldErrors["photos"] ?? info.message;
        setErrors((prev) => ({ ...prev, photos: message }));
        setPendingPhotos((current) =>
          current.map((photo) => (photo.id === item.id ? { ...photo, error: message } : photo)),
        );
      }
    }
  };
  const submit = async () => {
    if (saving || uploading) return;
    if (!r.label.trim()) {
      setErrors({
        label: clientSaveError(lang, "invalid_body", "label").fieldErrors["label"]!,
      });
      document.getElementById("inventory-room-label")?.focus();
      return;
    }
    if (!categories.some((c) => c.id === r.categoryId)) {
      setErrors({
        categoryId: clientSaveError(lang, "invalid_body", "categoryId").fieldErrors["categoryId"]!,
      });
      return;
    }
    if (r.sizeSqm !== null && r.sizeSqm !== undefined && !(r.sizeSqm > 0 && r.sizeSqm <= 1000)) {
      setErrors({
        sizeSqm: clientSaveError(lang, "invalid_body", "sizeSqm").fieldErrors["sizeSqm"]!,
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
      <div className="space-y-5">
        <div className="overflow-hidden rounded-3xl border border-border bg-secondary/40">
          <div
            aria-hidden
            className="h-1.5 bg-gradient-to-r from-copper via-amber-400 to-primary"
          />
          <div className="flex flex-wrap items-center gap-4 p-5">
            <span className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-[1.15rem] border border-copper/30 bg-card text-copper">
              {(r.photos?.length ?? 0) > 0 ? (
                <GalleryMediaPreview
                  url={r.photos![0]!}
                  type="image"
                  alt={r.photoAlts?.[0] ?? ""}
                  className="h-full w-full object-cover"
                  placeholderClassName="h-full w-full"
                />
              ) : (
                <BedDouble size={27} strokeWidth={1.7} aria-hidden />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.68rem] font-extrabold uppercase tracking-[0.18em] text-copper">
                {bc("adm.inv.label")}
              </p>
              <p className="mt-0.5 break-words text-2xl font-extrabold leading-tight text-foreground">
                <bdi>{r.label || dc("unnamedRoom")}</bdi>
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {importedText(
                  categories.find((c) => c.id === r.categoryId)?.name ?? { en: "" },
                  lang,
                ) || dc("unnamedRoom")}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <Badge
                tone={
                  !r.active
                    ? "neutral"
                    : (r.status ?? "in_service") === "in_service"
                      ? "primary"
                      : "danger"
                }
                dot
              >
                {r.active ? o(`rs_${r.status ?? "in_service"}`) : dc("galleryCategoryInactive")}
              </Badge>
              <span className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-extrabold tabular-nums text-foreground">
                <Camera size={14} className="text-copper" aria-hidden />
                {formatNumber(lang, r.photos?.length ?? 0)}
              </span>
            </div>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-bold text-foreground">
            {bc("adm.inv.label")}
            <input
              id="inventory-room-label"
              autoComplete="off"
              maxLength={120}
              className={inputCls + " mt-1.5"}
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
          <label className="block text-sm font-bold text-foreground">
            {bc("adm.inv.category")}
            <select
              className={inputCls + " mt-1.5"}
              value={r.categoryId}
              aria-invalid={errors["categoryId"] ? true : undefined}
              aria-describedby={errors["categoryId"] ? "inventory-room-category-error" : undefined}
              onChange={(e) => setR({ ...r, categoryId: e.target.value })}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {importedText(c.name, lang) || dc("unnamedRoom")}
                </option>
              ))}
            </select>
            <FieldError id="inventory-room-category-error" message={errors["categoryId"]} />
          </label>
        </div>

        <fieldset className="space-y-4 rounded-3xl border border-border bg-secondary/30 p-4 sm:p-5">
          <legend className="rounded-full border border-copper/30 bg-card px-3 py-1 text-sm font-extrabold text-foreground">
            {dc("physicalRoomDetails")}
          </legend>
          <div className="space-y-2">
            <p className="flex items-center gap-2 text-sm font-extrabold text-foreground">
              <Camera size={16} className="text-copper" aria-hidden />
              {dc("roomPhotos")}
              <span className="inline-flex min-h-7 items-center rounded-full border border-border bg-card px-2 text-xs font-extrabold tabular-nums">
                {formatNumber(lang, r.photos?.length ?? 0)}
              </span>
            </p>
            <label
              className={`flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-3xl border-2 border-dashed px-4 py-8 text-center transition-colors ${draggingFiles ? "border-copper bg-copper/10" : "border-copper/40 bg-card hover:border-copper hover:bg-copper/5"}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDraggingFiles(true);
              }}
              onDragLeave={() => setDraggingFiles(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDraggingFiles(false);
                void uploadPhotos(e.dataTransfer.files);
              }}
            >
              <span className="grid size-14 place-items-center rounded-[1.15rem] border border-copper/30 bg-secondary/50 text-copper">
                <ImagePlus className="size-7" aria-hidden />
              </span>
              <span className="text-base font-extrabold text-foreground">
                {dc("dropRoomPhotos")}
              </span>
              <span className="inline-flex min-h-10 items-center rounded-full bg-primary px-4 text-sm font-extrabold text-primary-foreground">
                {dc("chooseRoomPhotos")}
              </span>
              <span className="text-xs text-muted-foreground">
                {dc("roomPhotosHint")} {dc("uploadHint")}
              </span>
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/avif"
                className="sr-only"
                onChange={(e) => {
                  void uploadPhotos(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            <p className="text-xs text-muted-foreground">{dc("photoOrderHint")}</p>
            <FieldError id="inventory-room-photos-error" message={errors["photos"]} />
            {(pendingPhotos.length > 0 || (r.photos?.length ?? 0) > 0) && (
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {(r.photos ?? []).map((photo, index) => (
                  <li
                    key={`${photo}-${index}`}
                    draggable
                    onDragStart={() => setDragPhotoIndex(index)}
                    onDragEnd={() => setDragPhotoIndex(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragPhotoIndex !== null) movePhoto(dragPhotoIndex, index);
                      setDragPhotoIndex(null);
                    }}
                    className={`space-y-2.5 rounded-3xl border bg-card p-2.5 transition-colors ${index === 0 ? "border-copper/60" : "border-border"} ${dragPhotoIndex === index ? "opacity-60" : ""}`}
                  >
                    <div className="relative">
                      <GalleryMediaPreview
                        url={photo}
                        type="image"
                        alt={r.photoAlts?.[index] || r.label}
                        className="aspect-[4/3] w-full rounded-md object-cover"
                        placeholderClassName="aspect-[4/3] w-full"
                      />
                      <span className="absolute start-1 top-1 inline-flex items-center gap-1 rounded-full bg-ink/80 px-2 py-0.5 text-xs font-bold text-ink-foreground">
                        <GripVertical size={12} aria-hidden />
                        {formatNumber(lang, index + 1)}
                        {index === 0 ? ` · ${dc("coverPhoto")}` : ""}
                      </span>
                    </div>
                    <label className="block text-xs">
                      {dc("photoPosition")}
                      <select
                        className={inputCls + " mt-1"}
                        value={index}
                        onChange={(e) => movePhoto(index, Number(e.target.value))}
                      >
                        {(r.photos ?? []).map((_, position) => (
                          <option key={position} value={position}>
                            {formatNumber(lang, position + 1)}
                            {position === 0 ? ` · ${dc("coverPhoto")}` : ""}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-xs">
                      {dc("photoAlt")}
                      <input
                        autoComplete="off"
                        className={inputCls + " mt-1"}
                        maxLength={300}
                        value={r.photoAlts?.[index] ?? ""}
                        onChange={(e) => {
                          const photoAlts = (r.photos ?? []).map((_, i) => r.photoAlts?.[i] ?? "");
                          photoAlts[index] = e.target.value;
                          setR({ ...r, photoAlts });
                        }}
                      />
                    </label>
                    <div className="grid grid-cols-4 gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={index === 0}
                        aria-label={dc("movePhotoEarlier")}
                        title={dc("movePhotoEarlier")}
                        onClick={() => movePhoto(index, index - 1)}
                      >
                        <ArrowUp size={14} />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={index === (r.photos?.length ?? 0) - 1}
                        aria-label={dc("movePhotoLater")}
                        title={dc("movePhotoLater")}
                        onClick={() => movePhoto(index, index + 1)}
                      >
                        <ArrowDown size={14} />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={index === 0}
                        aria-label={dc("makeCover")}
                        title={dc("makeCover")}
                        onClick={() => movePhoto(index, 0)}
                      >
                        <Star size={14} />
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={dc("removePhoto")}
                        title={dc("removePhoto")}
                        onClick={() =>
                          setPhotos(
                            (r.photos ?? []).filter((_, i) => i !== index),
                            (r.photos ?? [])
                              .map((_, i) => r.photoAlts?.[i] ?? "")
                              .filter((_, i) => i !== index),
                          )
                        }
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                  </li>
                ))}
                {pendingPhotos.map((photo) => (
                  <li
                    key={photo.id}
                    className="space-y-2.5 rounded-3xl border border-border bg-card p-2.5"
                  >
                    <img
                      src={photo.preview}
                      alt={photo.name}
                      className="aspect-[4/3] w-full rounded-md object-cover"
                    />
                    <p className="truncate text-xs" title={photo.name}>
                      {photo.name}
                    </p>
                    {photo.error ? (
                      <>
                        <p role="alert" className="text-xs text-destructive">
                          {photo.error}
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="w-full"
                          onClick={() => {
                            URL.revokeObjectURL(photo.preview);
                            setPendingPhotos((current) =>
                              current.filter((item) => item.id !== photo.id),
                            );
                          }}
                        >
                          <Trash2 size={14} /> {dc("removePhoto")}
                        </Button>
                      </>
                    ) : (
                      <div>
                        <div
                          role="progressbar"
                          aria-label={`${dc("uploadingPhoto")}: ${photo.name}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={photo.progress}
                          className="h-2 overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            className="h-full bg-primary transition-[width]"
                            style={{ width: `${photo.progress}%` }}
                          />
                        </div>
                        <p role="status" className="mt-1 text-xs text-muted-foreground">
                          {dc("uploadingPhoto")} {formatNumber(lang, photo.progress)}%
                        </p>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <details className="rounded-3xl border border-border bg-card p-4">
              <summary className="cursor-pointer text-sm font-extrabold text-foreground">
                {dc("roomPhotoUrls")}
              </summary>
              <textarea
                className={inputCls + " mt-2"}
                rows={2}
                maxLength={10000}
                autoComplete="off"
                dir="ltr"
                value={(r.photos ?? []).join("\n")}
                onChange={(e) => {
                  const photos = e.target.value
                    .split(/\r?\n/)
                    .map((x) => x.trim())
                    .filter(Boolean);
                  setPhotos(
                    photos,
                    photos.map((_, i) => r.photoAlts?.[i] ?? ""),
                  );
                }}
              />
            </details>
          </div>
          <LocalizedField
            maxLength={1000}
            label={dc("roomDescription")}
            value={r.description ?? emptyL()}
            onChange={(v) => setR({ ...r, description: v })}
            multiline
          />
          <label className="block text-sm font-bold text-foreground">
            {dc("roomAmenities")}
            <input
              className={inputCls + " mt-1.5"}
              maxLength={1000}
              value={(r.amenities ?? []).map(ui).join(", ")}
              onChange={(e) =>
                setR({
                  ...r,
                  amenities: e.target.value
                    .split(",")
                    .map((x) => x.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm font-bold text-foreground">
              {dc("roomBeds")}
              <input
                className={inputCls + " mt-1.5"}
                maxLength={200}
                value={r.beds ?? ""}
                onChange={(e) => setR({ ...r, beds: e.target.value })}
              />
            </label>
            <label className="block text-sm font-bold text-foreground">
              {dc("roomSizeSqm")}
              <input
                type="number"
                min={0}
                max={1000}
                step="0.01"
                inputMode="decimal"
                dir="ltr"
                className={inputCls + " mt-1.5"}
                value={r.sizeSqm ?? ""}
                aria-invalid={errors["sizeSqm"] ? true : undefined}
                onChange={(e) =>
                  setR({ ...r, sizeSqm: e.target.value === "" ? null : Number(e.target.value) })
                }
              />
              <FieldError id="inventory-room-size-error" message={errors["sizeSqm"]} />
            </label>
            <label className="block text-sm font-bold text-foreground">
              {dc("roomFloor")}
              <input
                className={inputCls + " mt-1.5"}
                maxLength={80}
                value={r.floorLabel ?? ""}
                onChange={(e) => setR({ ...r, floorLabel: e.target.value })}
              />
            </label>
            <label className="block text-sm font-bold text-foreground">
              {dc("roomView")}
              <input
                className={inputCls + " mt-1.5"}
                maxLength={120}
                value={r.viewLabel ?? ""}
                onChange={(e) => setR({ ...r, viewLabel: e.target.value })}
              />
            </label>
          </div>
        </fieldset>

        <FormSection icon={Power} title={o("roomStatus")}>
          <label className="block text-sm font-bold text-foreground">
            {o("roomStatus")}
            <select
              className={inputCls + " mt-1.5"}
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
          <label
            className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-3xl border px-4 py-3 text-sm font-bold transition-colors ${r.active ? "border-emerald-600/40 bg-emerald-500/10" : "border-border bg-card hover:border-copper/50"}`}
          >
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-current"
              checked={r.active}
              onChange={(e) => setR({ ...r, active: e.target.checked })}
            />
            {bc("adm.inv.active")}
          </label>
          <label className="block text-sm font-bold text-foreground">
            {dc("roomInternalNotes")}
            <textarea
              className={inputCls + " mt-1.5"}
              rows={2}
              maxLength={500}
              value={r.notes ?? ""}
              aria-invalid={errors["notes"] ? true : undefined}
              aria-describedby={errors["notes"] ? "inventory-room-notes-error" : undefined}
              onChange={(e) => setR({ ...r, notes: e.target.value })}
            />
            <FieldError id="inventory-room-notes-error" message={errors["notes"]} />
          </label>
        </FormSection>
        {onDelete && (
          <DangerZone
            label={room.label || dc("unnamedRoom")}
            buttonLabel={dc("deleteRoom")}
            disabled={saving || uploading}
            onDelete={onDelete}
          />
        )}
        <PremiumSaveBar
          disabled={saving || uploading || !dirty}
          label={o("save")}
          onClick={() => void submit()}
        />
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
  const [roomSearch, setRoomSearch] = useState("");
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
  const bookedRoomIds = new Set(
    activeReservations
      .filter(
        (x) =>
          !b.start || !b.end || b.end <= b.start || (x.checkIn < b.end && b.start < x.checkOut),
      )
      .flatMap((x) => x.roomIds ?? (x.roomId ? [x.roomId] : [])),
  );
  const checkboxRow = (
    id: string,
    label: string,
    checked: boolean,
    onChange: (checked: boolean) => void,
    booked = false,
  ) => (
    <label
      key={id}
      aria-disabled={booked || undefined}
      className={`flex min-h-12 items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-sm transition-colors ${booked ? "cursor-not-allowed border-red-600 bg-red-100 font-extrabold text-red-950" : checked ? "cursor-pointer border-copper bg-copper/10 font-extrabold text-foreground" : "cursor-pointer border-border bg-card font-semibold text-foreground/85 hover:border-copper/50"}`}
    >
      <input
        type="checkbox"
        className="size-5 shrink-0 accent-current"
        checked={booked ? false : checked}
        disabled={booked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="min-w-0 flex-1 break-words">{label}</span>
      {booked ? (
        <span className="shrink-0 rounded-full bg-red-600 px-2.5 py-1 text-xs font-extrabold text-white">
          {lang === "ar" ? "محجوزة" : "Booked"}
        </span>
      ) : (
        checked && <CircleCheck size={17} className="shrink-0 text-copper" aria-hidden />
      )}
    </label>
  );
  const categories = canonicalRoomCategories(data.categories);
  // Match the calendar droplist: every physical room is selectable here,
  // including legacy or archived category rooms.
  const rooms = data.rooms;
  const roomGroups = groupAllRoomsForClosure(data.categories, rooms, roomSearch, (category) =>
    [importedText(category.name, lang), ...Object.values(category.name)].join(" "),
  );
  const selectableCount = categories.length + rooms.length;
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
      setRoomIds(new Set(rooms.filter((r) => !bookedRoomIds.has(r.id)).map((r) => r.id)));
      setCategoryIds(new Set(categories.map((c) => c.id)));
    }
  };
  return (
    <Modal title={isNew ? dc("closeRooms") : dc("editBlock")} onClose={onClose}>
      <div className="space-y-5">
        <div className="overflow-hidden rounded-3xl border border-copper/30 bg-secondary/40">
          <div
            aria-hidden
            className="h-1.5 bg-gradient-to-r from-copper via-amber-400 to-primary"
          />
          <div className="flex flex-wrap items-center gap-4 p-5">
            <span className="grid size-14 shrink-0 place-items-center rounded-[1.15rem] border border-copper/30 bg-card text-copper">
              <CalendarOff size={27} strokeWidth={1.7} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[0.68rem] font-extrabold uppercase tracking-[0.18em] text-copper">
                {dc("closureScope")}
              </p>
              <p className="mt-0.5 break-words text-xl font-extrabold leading-tight text-foreground">
                {isNew
                  ? `${formatNumber(lang, targets.length)} ${dc("closureSelectedCount")}`
                  : dc("editBlock")}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                {formatNumber(lang, affectedRoomIds.size)} {dc("closureAffectedRooms")}
                {b.start && b.end
                  ? ` · ${formatDate(b.start, lang)} → ${formatDate(b.end, lang)}`
                  : ""}
              </p>
            </div>
            {conflictRows.length > 0 && (
              <Badge tone="danger" dot>
                {dc("closureBookingConflict")}
              </Badge>
            )}
          </div>
        </div>
        {isNew ? (
          <>
            <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-secondary/40 px-3 py-2.5">
              <SelectAllToggle
                checked={allSelected}
                indeterminate={partiallySelected}
                selectLabel={dc("closureSelectAll")}
                clearLabel={dc("closureClearSelection")}
                onToggle={toggleSelectAll}
              />
              <span
                className="ms-auto inline-flex min-h-9 items-center rounded-full border border-border bg-card px-3 text-sm font-bold tabular-nums text-foreground"
                aria-live="polite"
              >
                {formatNumber(lang, targets.length)} {dc("closureSelectedCount")} ·{" "}
                {formatNumber(lang, affectedRoomIds.size)} {dc("closureAffectedRooms")}
              </span>
            </div>
            {checkboxRow("all", dc("closureAll"), allRooms, (checked) => {
              setAllRooms(checked);
              setSkipConflicting(false);
            })}
            <fieldset className="space-y-3 rounded-3xl border border-border bg-secondary/30 p-4">
              <legend className="rounded-full border border-copper/30 bg-card px-3 py-1 text-sm font-extrabold text-foreground">
                {dc("closureSelectTypes")}
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {categories.map((c) =>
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
            <fieldset className="space-y-3 rounded-3xl border border-border bg-secondary/30 p-4">
              <legend className="rounded-full border border-copper/30 bg-card px-3 py-1 text-sm font-extrabold text-foreground">
                {dc("closureSelectRooms")}
              </legend>
              <label className="relative block">
                <span className="sr-only">{dc("roomSearchPlaceholder")}</span>
                <Search
                  aria-hidden
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  value={roomSearch}
                  onChange={(event) => setRoomSearch(event.target.value)}
                  placeholder={dc("roomSearchPlaceholder")}
                  className="min-h-11 w-full rounded-full border border-border bg-card py-2 pe-4 ps-10 text-sm font-semibold outline-none transition placeholder:text-muted-foreground focus:border-copper/60 focus:ring-2 focus:ring-copper/25"
                />
              </label>
              <div
                className="max-h-80 space-y-3 overflow-y-auto overscroll-contain pe-1"
                data-testid="closure-all-rooms-list"
              >
                {roomGroups.length ? (
                  roomGroups.map((group) => {
                    const groupName = group.category
                      ? importedText(group.category.name, lang) || dc("unnamedRoom")
                      : dc("unnamedRoom");
                    return (
                      <section
                        key={group.category?.id ?? "missing-category"}
                        aria-label={groupName}
                      >
                        <div className="sticky top-0 z-10 flex items-center gap-2 bg-background px-1 py-2 text-xs font-extrabold uppercase tracking-wide text-muted-foreground backdrop-blur">
                          <span className="min-w-0 flex-1 truncate">{groupName}</span>
                          {group.legacy && (
                            <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 normal-case tracking-normal text-amber-700 dark:text-amber-300">
                              {dc("legacyRoom")}
                            </span>
                          )}
                          <span className="tabular-nums">
                            {formatNumber(lang, group.rooms.length)}
                          </span>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {group.rooms.map((r) =>
                            checkboxRow(
                              r.id,
                              r.label || dc("unnamedRoom"),
                              roomIds.has(r.id),
                              (checked) => {
                                setRoomIds((prev) => toggle(prev, r.id, checked));
                                setSkipConflicting(false);
                              },
                              bookedRoomIds.has(r.id),
                            ),
                          )}
                        </div>
                      </section>
                    );
                  })
                ) : (
                  <p className="px-3 py-6 text-center text-sm font-semibold text-muted-foreground">
                    {dc("noRoomsMatch")}
                  </p>
                )}
              </div>
            </fieldset>
            <FieldError id="block-room-error" message={errors["roomId"]} />
          </>
        ) : (
          <>
            <label className="block text-sm font-bold text-foreground">
              {dc("closureScope")}
              <select
                className={inputCls + " mt-1.5"}
                value={scope}
                onChange={(e) => {
                  const next = e.target.value as NonNullable<InventoryBlock["scope"]>;
                  setB({
                    ...b,
                    scope: next,
                    roomId: next === "room" ? (b.roomId ?? data.rooms[0]?.id ?? null) : null,
                    categoryId:
                      next === "category" ? (b.categoryId ?? categories[0]?.id ?? null) : null,
                  });
                }}
              >
                <option value="room" disabled={data.rooms.length === 0}>
                  {dc("closureRoom")}
                </option>
                <option value="category" disabled={categories.length === 0}>
                  {dc("closureCategory")}
                </option>
                <option value="all">{dc("closureAll")}</option>
              </select>
            </label>
            {scope === "room" && (
              <label className="block text-sm font-bold text-foreground">
                {bc("adm.res.room")}
                <select
                  className={inputCls + " mt-1.5"}
                  value={b.roomId ?? ""}
                  onChange={(e) => setB({ ...b, roomId: e.target.value })}
                >
                  {groupAllRoomsForClosure(data.categories, rooms).map((group) => (
                    <optgroup
                      key={group.category?.id ?? "missing-category"}
                      label={
                        group.category
                          ? importedText(group.category.name, lang) || dc("unnamedRoom")
                          : dc("unnamedRoom")
                      }
                    >
                      {group.rooms.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label || dc("unnamedRoom")}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <FieldError id="block-room-error" message={errors["roomId"]} />
              </label>
            )}
            {scope === "category" && (
              <label className="block text-sm font-bold text-foreground">
                {bc("adm.inv.category")}
                <select
                  className={inputCls + " mt-1.5"}
                  value={b.categoryId ?? ""}
                  onChange={(e) => setB({ ...b, categoryId: e.target.value })}
                >
                  {categories.map((c) => (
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
        <FormSection icon={CalendarRange} title={dc("roomClosures")} hint={dc("roomClosuresHint")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-sm font-bold text-foreground">
              {dc("closedFrom")}
              <input
                type="date"
                lang="ar-EG"
                className={inputCls + " mt-1.5"}
                value={b.start}
                onChange={(e) => {
                  setB({ ...b, start: e.target.value });
                  setSkipConflicting(false);
                }}
              />
              <FieldError id="block-start-error" message={errors["startDate"]} />
            </label>
            <label className="block text-sm font-bold text-foreground">
              {dc("reopenDate")}
              <input
                type="date"
                lang="ar-EG"
                className={inputCls + " mt-1.5"}
                value={b.end}
                onChange={(e) => {
                  setB({ ...b, end: e.target.value });
                  setSkipConflicting(false);
                }}
              />
              <FieldError id="block-end-error" message={errors["endDate"]} />
            </label>
          </div>
          <label className="block text-sm font-bold text-foreground">
            {bc("adm.inv.reason")}
            <input
              autoComplete="off"
              maxLength={300}
              className={inputCls + " mt-1.5"}
              value={b.reason}
              onChange={(e) => setB({ ...b, reason: e.target.value })}
            />
            <FieldError id="block-reason-error" message={errors["reason"]} />
          </label>
        </FormSection>
        {isNew && conflictRows.length > 0 && (
          <div
            role="alert"
            className="space-y-3 rounded-3xl border border-destructive/50 bg-destructive/10 p-4 text-sm"
          >
            <p className="flex items-center gap-2 font-extrabold text-foreground">
              <TriangleAlert size={18} className="shrink-0 text-destructive" aria-hidden />
              {dc("closureBookingConflict")}
            </p>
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
        <PremiumSaveBar
          disabled={saving || !dirty}
          label={o("save")}
          onClick={() => void submit()}
        />
      </div>
    </Modal>
  );
}
