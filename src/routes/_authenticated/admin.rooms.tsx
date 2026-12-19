import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { formValuesEqual } from "@/lib/admin-form-sync";
import { useI18n, pickAdminName } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";
import { useBooking } from "@/lib/booking/db";
import { categoryAvailability } from "@/lib/booking/engine";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { usePriceDisplay } from "@/lib/use-price-display";
import { classifyPersistedMedia } from "@/lib/legacy-media";
import type { Room, RoomCategory } from "@/lib/types";
import { importedText } from "@/lib/booking-listing-copy";
import {
  FieldError,
  Modal,
  ConfirmDialog,
  LocalizedField,
  Toast,
  useToast,
  emptyL,
  inputCls,
  btnPrimary,
  btnOutline,
  btnDanger,
} from "@/components/admin/AdminUI";
import { BookingVisibilityNote } from "@/components/admin/BookingVisibilityNote";
import { clientSaveError, showSaveErrorToast, type SaveResult } from "@/lib/save-errors";

export const Route = createFileRoute("/_authenticated/admin/rooms")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Website rooms — Siwa Palace owner workspace" },
      { name: "description", content: "Manage website rooms for Siwa Palace." },
      { property: "og:title", content: "Website rooms — Siwa Palace owner workspace" },
      { property: "og:description", content: "Manage website rooms for Siwa Palace." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),

  component: AdminRooms,
});

function newRoom(): Room {
  return {
    id: "room-" + Math.random().toString(36).slice(2, 7),
    name: emptyL(),
    description: emptyL(),
    category: "double",
    capacity: 2,
    inventory: 1,
    baseRateUSD: 0,
    depositPercent: 0,
    discountPercent: 0,
    discountStartDate: null,
    discountEndDate: null,
    amenities: [],
    images: [],
    active: true,
    isTest: false,
  };
}

function AdminRooms() {
  const ui = useInterfaceCopy();
  const { price, currency } = usePriceDisplay();
  const { t, lang } = useI18n();
  const { data, update } = useStore();
  const toast = useToast();
  const { data: booking } = useBooking();
  const dc = useDashboardCopy();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<RoomCategory | "all">("all");
  const [editing, setEditing] = useState<Room | null>(null);
  const [editingInitial, setEditingInitial] = useState<Room | null>(null);
  const openEditor = (room: Room, isNewRoom: boolean) => {
    setEditing(structuredClone(room));
    setEditingInitial(structuredClone(room));
    setIsNew(isNewRoom);
    setFieldErrors({});
    setError("");
  };
  const [isNew, setIsNew] = useState(false);
  const [toDelete, setToDelete] = useState<Room | null>(null);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [availIn, setAvailIn] = useState("");
  const [availOut, setAvailOut] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const guarded = async (
    fn: () => Promise<SaveResult>,
    onOk?: () => void,
    context = "website-room",
  ) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const result = await fn();
      if (result.ok) onOk?.();
      else showSaveErrorToast(result.error, lang, { context });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const roomName = (r: Room) => {
    const name = importedText(r.name, lang) || pickAdminName(r.name, lang, "");
    // A hex/uuid-looking name is an identifier, not a name: show a
    // human fallback with the room type instead.
    if (!name || /^[0-9a-f]{8}-[0-9a-f-]{20,}$/i.test(name) || /^[0-9a-f]{24,}$/i.test(name)) {
      return `${dc("unnamedRoom")} · ${t(`rooms.${r.category}`)}`;
    }
    return name;
  };
  const rooms = data.rooms.filter(
    (r) =>
      (cat === "all" || r.category === cat) &&
      (q === "" ||
        r.id.toLowerCase().includes(q.toLowerCase()) ||
        roomName(r).toLowerCase().includes(q.toLowerCase())),
  );

  // Save failures render in an alert above the dialog footer, away
  // from the Save button, so focus moves to the alert itself.
  const fail = (text: string) => {
    setError(text);
    requestAnimationFrame(() => document.getElementById("room-error")?.focus());
  };

  const save = async () => {
    if (!editing || busyRef.current) return;
    const local: Record<string, string> = {};
    const fieldError = (path: string, code = "invalid_body") =>
      clientSaveError(lang, code, path, "website-room").fieldErrors[path]!;
    if (!editing.name.en.trim()) local["name.en"] = fieldError("name.en");
    // Duplicate room-type names are refused per language, under the
    // exact language tab that clashes.
    for (const [locale, value] of Object.entries(editing.name)) {
      const normalized = value.trim().toLowerCase();
      if (!normalized || local[`name.${locale}`]) continue;
      const clash = booking.categories.some(
        (x) =>
          x.id !== editing.id &&
          (x.name as Record<string, string>)[locale]?.trim().toLowerCase() === normalized,
      );
      if (clash) local[`name.${locale}`] = fieldError(`name.${locale}`, "duplicate_category_name");
    }
    if (!Number.isInteger(editing.capacity) || editing.capacity < 1 || editing.capacity > 20) {
      local["capacity"] = fieldError("capacity");
    }
    if (!Number.isInteger(editing.inventory) || editing.inventory < 0) {
      local["inventory"] = fieldError("inventory");
    }
    if (!Number.isFinite(editing.baseRateUSD) || editing.baseRateUSD < 0) {
      local["baseRateUSD"] = fieldError("baseRateUSD");
    } else if (editing.baseRateUSD > 100_000) {
      local["baseRateUSD"] = dc("saveErrorRateTooHigh");
    }
    if (
      !Number.isFinite(editing.depositPercent ?? 0) ||
      (editing.depositPercent ?? 0) < 0 ||
      (editing.depositPercent ?? 0) > 100
    ) {
      local["depositPercent"] = fieldError("depositPercent");
    }
    const discountPercent = editing.discountPercent ?? 0;
    if (
      !Number.isFinite(discountPercent) ||
      discountPercent < 0 ||
      discountPercent > 100 ||
      (discountPercent > 0 &&
        (!editing.discountStartDate ||
          !editing.discountEndDate ||
          editing.discountEndDate < editing.discountStartDate))
    ) {
      local["discountPercent"] = fieldError("discountPercent");
    }
    if (Object.keys(local).length) {
      setFieldErrors(local);
      setError("");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFieldErrors({});
    setError("");
    try {
      const normalized: Room = {
        ...editing,
        discountPercent,
        discountStartDate: discountPercent > 0 ? editing.discountStartDate : null,
        discountEndDate: discountPercent > 0 ? editing.discountEndDate : null,
      };
      const result = await update((d) => ({
        ...d,
        rooms: isNew
          ? [...d.rooms, normalized]
          : d.rooms.map((r) => (r.id === editing.id ? normalized : r)),
      }));
      if (!result.ok) {
        if (Object.keys(result.error.fieldErrors).length) {
          setFieldErrors(result.error.fieldErrors);
        } else {
          fail(result.error.message);
        }
        return;
      }
      toast.show(t("admin.settingsSaved"));
      setEditing(null);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const tryDelete = (r: Room) => {
    if (booking.rooms.some((room) => room.categoryId === r.id)) {
      toast.show(dc("saveErrorCategoryHasRooms"));
      return;
    }
    if (
      data.bookings.some((b) => b.roomId === r.id) ||
      booking.reservations.some((b) => b.categoryId === r.id)
    ) {
      toast.show(dc("saveErrorCategoryHasBookings"));
      return;
    }
    setToDelete(r);
  };

  const moveImg = (i: number, dir: -1 | 1) => {
    if (!editing) return;
    const imgs = [...editing.images];
    const j = i + dir;
    if (j < 0 || j >= imgs.length) return;
    const a = imgs[i],
      b = imgs[j];
    if (!a || !b) return;
    imgs[i] = b;
    imgs[j] = a;
    setEditing({ ...editing, images: imgs });
  };

  const hasRange = availIn && availOut && availOut > availIn;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">{t("admin.rooms")}</h1>
        <Button variant="ghost" className={btnPrimary} onClick={() => openEditor(newRoom(), true)}>
          + {t("admin.newRoom")}
        </Button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <input
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          className={`${inputCls} max-w-xs`}
          placeholder={ui("Search…")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label={ui("Search rooms")}
        />
        <select
          className={`${inputCls} w-auto`}
          value={cat}
          onChange={(e) => setCat(e.target.value as RoomCategory | "all")}
          aria-label={t("admin.category")}
        >
          <option value="all">{t("common.all")}</option>
          <option value="single">{t("rooms.single")}</option>
          <option value="double">{t("rooms.double")}</option>
          <option value="triple">{t("rooms.triple")}</option>
        </select>
        <label className="text-xs">
          {t("common.checkIn")}
          <input
            type="date"
            className={inputCls}
            value={availIn}
            onChange={(e) => setAvailIn(e.target.value)}
          />
        </label>
        <label className="text-xs">
          {t("common.checkOut")}
          <input
            type="date"
            className={inputCls}
            value={availOut}
            onChange={(e) => setAvailOut(e.target.value)}
          />
        </label>
      </div>

      {rooms.length === 0 ? (
        <div className="mt-6 rounded-xl border border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          {t("rooms.empty")}
        </div>
      ) : (
        <>
          {/* Cards below xl: the old 720px table squeezed the Arabic status
              notes into one word per line and let the UUID eat the row. */}
          <ul className="mt-6 grid gap-4 md:grid-cols-2 xl:hidden">
            {rooms.map((r) => (
              <li
                key={r.id}
                className={`rounded-xl border border-border bg-card p-4 shadow-sm ${r.active ? "" : "opacity-80"}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words font-semibold leading-6">{roomName(r)}</p>
                    {r.isTest && (
                      <span className="mt-1 inline-flex rounded-full bg-copper/15 px-2 py-0.5 text-xs font-semibold text-copper">
                        {dc("testDataBadge")}
                      </span>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    aria-pressed={r.active}
                    aria-label={`${dc(r.active ? "deactivate" : "activate")}: ${roomName(r)}`}
                    className={`min-h-9 shrink-0 rounded-full px-3 py-1 text-xs font-medium ${r.active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}
                    disabled={busy}
                    onClick={() =>
                      void guarded(() =>
                        update((d) => ({
                          ...d,
                          rooms: d.rooms.map((x) =>
                            x.id === r.id ? { ...x, active: !x.active } : x,
                          ),
                        })),
                      )
                    }
                  >
                    {r.active ? t("admin.active") : dc("galleryCategoryInactive")}
                  </Button>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg bg-secondary/50 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{t("admin.category")}</dt>
                    <dd className="mt-0.5 font-medium">{t(`rooms.${r.category}`)}</dd>
                  </div>
                  <div className="rounded-lg bg-secondary/50 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{currency}</dt>
                    <dd dir="ltr" className="mt-0.5 text-start font-medium tabular-nums">
                      <bdi className="tabular-nums">{price(r.baseRateUSD * 100)}</bdi>
                    </dd>
                  </div>
                  <div className="rounded-lg bg-secondary/50 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{t("admin.depositPercent")}</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">{r.depositPercent ?? 0}%</dd>
                  </div>
                  <div className="rounded-lg bg-secondary/50 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{t("admin.capacity")}</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">{r.capacity}</dd>
                  </div>
                  <div className="rounded-lg bg-secondary/50 px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{t("admin.inventory")}</dt>
                    <dd className="mt-0.5 font-medium tabular-nums">{r.inventory}</dd>
                  </div>
                  {hasRange && (
                    <div className="col-span-2 rounded-lg bg-secondary/50 px-3 py-2">
                      <dt className="text-xs text-muted-foreground">{t("rooms.available")}</dt>
                      <dd className="mt-0.5 font-medium tabular-nums">
                        {categoryAvailability(booking, r.id, availIn, availOut)} / {r.inventory}
                      </dd>
                    </div>
                  )}
                </dl>

                <div className="mt-3 rounded-lg border border-border/70 bg-background/40 px-3 py-2">
                  <BookingVisibilityNote categoryId={r.id} />
                </div>

                <div className="mt-4 flex gap-2">
                  <Button
                    variant="ghost"
                    className={`${btnOutline} flex-1`}
                    aria-label={`${dc("editRoom")}: ${roomName(r)}`}
                    onClick={() => openEditor(r, false)}
                  >
                    {t("common.edit")}
                  </Button>
                  <Button
                    variant="ghost"
                    className={`${btnDanger} flex-1`}
                    aria-label={`${t("common.delete")}: ${roomName(r)}`}
                    onClick={() => tryDelete(r)}
                  >
                    {t("common.delete")}
                  </Button>
                </div>
              </li>
            ))}
          </ul>

          <div className="mt-6 hidden overflow-x-auto rounded-xl border border-border bg-card xl:block">
            <table className="w-full min-w-[1040px] table-fixed text-sm">
              <colgroup>
                <col className="w-[25%]" />
                <col className="w-[12%]" />
                <col className="w-[9%]" />
                <col className="w-[11%]" />
                <col className="w-[12%]" />
                {hasRange && <col className="w-[11%]" />}
                <col className="w-[24%]" />
                <col className="w-[16%]" />
              </colgroup>
              <thead className="bg-secondary text-start text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-3 text-start">
                    {t("admin.roomName")}
                  </th>
                  <th scope="col" className="px-3 py-3 text-start">
                    {t("admin.category")}
                  </th>
                  <th scope="col" className="px-3 py-3 text-center">
                    {t("admin.capacity")}
                  </th>
                  <th scope="col" className="px-3 py-3 text-center">
                    {t("admin.inventory")}
                  </th>
                  <th scope="col" className="px-3 py-3 text-start">
                    {currency}
                  </th>
                  {hasRange && (
                    <th scope="col" className="px-3 py-3 text-center">
                      {t("rooms.available")}
                    </th>
                  )}
                  <th scope="col" className="px-3 py-3 text-start">
                    {t("common.status")}
                  </th>
                  <th scope="col" className="px-4 py-3 text-end">
                    {t("common.actions")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rooms.map((r) => (
                  <tr
                    key={r.id}
                    className={`border-t border-border align-top transition-colors hover:bg-secondary/30 ${r.active ? "" : "opacity-75"}`}
                  >
                    <td className="px-4 py-3">
                      <p className="break-words font-medium leading-6">{roomName(r)}</p>
                      {r.isTest && (
                        <span className="mt-1 inline-flex rounded-full bg-copper/15 px-2 py-0.5 text-xs font-semibold text-copper">
                          {dc("testDataBadge")}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex rounded-full bg-secondary px-2.5 py-1 text-xs font-medium">
                        {t(`rooms.${r.category}`)}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-center tabular-nums">{r.capacity}</td>
                    <td className="px-3 py-3 text-center tabular-nums">{r.inventory}</td>
                    <td dir="ltr" className="px-3 py-3 text-start tabular-nums">
                      <bdi className="tabular-nums">{price(r.baseRateUSD * 100)}</bdi>
                      {(r.depositPercent ?? 0) > 0 && (
                        <span className="mt-1 block text-xs font-medium text-copper">
                          {t("booking.deposit")}: {r.depositPercent}%
                        </span>
                      )}
                      {(r.discountPercent ?? 0) > 0 && r.discountStartDate && r.discountEndDate && (
                        <span className="mt-1 inline-block rounded-full bg-copper px-2 py-0.5 text-xs font-bold text-copper-foreground">
                          {r.discountPercent}% · {r.discountStartDate} → {r.discountEndDate}
                        </span>
                      )}
                    </td>
                    {hasRange && (
                      <td className="px-3 py-3 text-center tabular-nums">
                        {categoryAvailability(booking, r.id, availIn, availOut)} / {r.inventory}
                      </td>
                    )}
                    <td className="min-w-64 px-3 py-3">
                      <Button
                        variant="ghost"
                        aria-pressed={r.active}
                        aria-label={`${dc(r.active ? "deactivate" : "activate")}: ${roomName(r)}`}
                        className={`min-h-9 rounded-full px-3 py-1 text-xs font-medium ${r.active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"}`}
                        disabled={busy}
                        onClick={() =>
                          void guarded(() =>
                            update((d) => ({
                              ...d,
                              rooms: d.rooms.map((x) =>
                                x.id === r.id ? { ...x, active: !x.active } : x,
                              ),
                            })),
                          )
                        }
                      >
                        {r.active ? t("admin.active") : dc("galleryCategoryInactive")}
                      </Button>
                      <BookingVisibilityNote categoryId={r.id} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2 whitespace-nowrap">
                        <Button
                          variant="ghost"
                          className={btnOutline}
                          aria-label={`${dc("editRoom")}: ${roomName(r)}`}
                          onClick={() => openEditor(r, false)}
                        >
                          {t("common.edit")}
                        </Button>
                        <Button
                          variant="ghost"
                          className={btnDanger}
                          aria-label={`${t("common.delete")}: ${roomName(r)}`}
                          onClick={() => tryDelete(r)}
                        >
                          {t("common.delete")}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editing && (
        <Modal
          title={isNew ? t("admin.newRoom") : `${t("common.edit")} ${roomName(editing)}`}
          onClose={() => setEditing(null)}
        >
          <div className="space-y-5">
            <LocalizedField
              maxLength={60}
              label={t("admin.roomName")}
              error={
                fieldErrors[Object.keys(fieldErrors).find((key) => key.startsWith("name")) ?? ""]
              }
              errorLang={
                Object.keys(fieldErrors)
                  .find((key) => key.startsWith("name"))
                  ?.split(".")[1] as never
              }
              value={editing.name}
              onChange={(v) => setEditing({ ...editing, name: v })}
            />
            <LocalizedField
              maxLength={300}
              label={ui("Description")}
              multiline
              error={
                fieldErrors[
                  Object.keys(fieldErrors).find((key) => key.startsWith("description")) ?? ""
                ]
              }
              errorLang={
                Object.keys(fieldErrors)
                  .find((key) => key.startsWith("description"))
                  ?.split(".")[1] as never
              }
              value={editing.description}
              onChange={(v) => setEditing({ ...editing, description: v })}
            />
            <div
              data-testid="edit-room-numeric-fields"
              className="grid grid-cols-1 items-stretch gap-3 rounded-2xl border border-border bg-card/40 p-3 min-[480px]:grid-cols-2 sm:gap-4 sm:p-4 lg:grid-cols-5"
            >
              <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                <span className="flex min-h-10 items-end leading-snug">{t("admin.category")}</span>
                <select
                  className={`${inputCls} mt-auto h-11`}
                  value={editing.category}
                  onChange={(e) =>
                    setEditing({ ...editing, category: e.target.value as RoomCategory })
                  }
                >
                  <option value="single">{t("rooms.single")}</option>
                  <option value="double">{t("rooms.double")}</option>
                  <option value="triple">{t("rooms.triple")}</option>
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                <span className="flex min-h-10 items-end leading-snug">{t("admin.capacity")}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  dir="ltr"
                  min={1}
                  className={`${inputCls} mt-auto h-11 text-left tabular-nums`}
                  value={editing.capacity}
                  onChange={(e) => setEditing({ ...editing, capacity: Number(e.target.value) })}
                  aria-invalid={fieldErrors["capacity"] ? true : undefined}
                  aria-describedby={fieldErrors["capacity"] ? "room-capacity-error" : undefined}
                />
                <FieldError id="room-capacity-error" message={fieldErrors["capacity"]} />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                <span className="flex min-h-10 items-end leading-snug">{t("admin.inventory")}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  dir="ltr"
                  min={0}
                  className={`${inputCls} mt-auto h-11 text-left tabular-nums`}
                  value={editing.inventory}
                  onChange={(e) => setEditing({ ...editing, inventory: Number(e.target.value) })}
                  aria-invalid={fieldErrors["inventory"] ? true : undefined}
                  aria-describedby={fieldErrors["inventory"] ? "room-inventory-error" : undefined}
                />
                <FieldError id="room-inventory-error" message={fieldErrors["inventory"]} />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                <span className="flex min-h-10 items-end leading-snug">{t("admin.baseRate")}</span>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  step="0.01"
                  inputMode="decimal"
                  dir="ltr"
                  className={`${inputCls} mt-auto h-11 text-left tabular-nums`}
                  value={editing.baseRateUSD}
                  onChange={(e) => setEditing({ ...editing, baseRateUSD: Number(e.target.value) })}
                  aria-invalid={fieldErrors["baseRateUSD"] ? true : undefined}
                  aria-describedby={fieldErrors["baseRateUSD"] ? "room-rate-error" : undefined}
                />
                <FieldError id="room-rate-error" message={fieldErrors["baseRateUSD"]} />
              </label>
              <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                <span className="flex min-h-10 items-end leading-snug">
                  {t("admin.depositPercent")}
                </span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  inputMode="decimal"
                  dir="ltr"
                  className={`${inputCls} mt-auto h-11 text-left tabular-nums`}
                  value={editing.depositPercent ?? 0}
                  onChange={(e) =>
                    setEditing({ ...editing, depositPercent: Number(e.target.value) })
                  }
                  aria-invalid={fieldErrors["depositPercent"] ? true : undefined}
                  aria-describedby={
                    fieldErrors["depositPercent"] ? "room-deposit-error" : undefined
                  }
                />
                <FieldError id="room-deposit-error" message={fieldErrors["depositPercent"]} />
              </label>
            </div>
            <div className="rounded-xl border border-border bg-card/40 p-3 sm:p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                  {dc("discountPercent")}
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    inputMode="decimal"
                    dir="ltr"
                    className={`${inputCls} h-11 text-left tabular-nums`}
                    value={editing.discountPercent ?? 0}
                    onChange={(e) =>
                      setEditing({ ...editing, discountPercent: Number(e.target.value) })
                    }
                    aria-invalid={fieldErrors["discountPercent"] ? true : undefined}
                    aria-describedby={
                      fieldErrors["discountPercent"] ? "room-discount-error" : undefined
                    }
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                  {dc("discountStart")}
                  <input
                    type="date"
                    className={`${inputCls} h-11`}
                    value={editing.discountStartDate ?? ""}
                    onChange={(e) =>
                      setEditing({ ...editing, discountStartDate: e.target.value || null })
                    }
                  />
                </label>
                <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
                  {dc("discountEnd")}
                  <input
                    type="date"
                    className={`${inputCls} h-11`}
                    value={editing.discountEndDate ?? ""}
                    onChange={(e) =>
                      setEditing({ ...editing, discountEndDate: e.target.value || null })
                    }
                  />
                </label>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{dc("discountHint")}</p>
              <FieldError id="room-discount-error" message={fieldErrors["discountPercent"]} />
            </div>
            <label className="block rounded-xl border border-border bg-card/40 p-3 text-sm font-medium sm:p-4">
              {t("room.amenities")} ({ui("comma separated")})
              <input
                className={`${inputCls} mt-2`}
                maxLength={1000}
                value={editing.amenities.join(", ")}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    amenities: e.target.value
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                aria-invalid={fieldErrors["amenities"] ? true : undefined}
                aria-describedby={fieldErrors["amenities"] ? "room-amenities-error" : undefined}
              />
              <FieldError id="room-amenities-error" message={fieldErrors["amenities"]} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border bg-card/40 px-3 py-2 text-sm font-medium sm:px-4">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                />
                {t("admin.active")}
              </label>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-card/40 px-3 py-2 text-sm font-medium sm:px-4">
                <input
                  type="checkbox"
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                  checked={editing.isTest ?? false}
                  onChange={(e) => setEditing({ ...editing, isTest: e.target.checked })}
                />
                <span>
                  {dc("testDataToggle")}
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    {dc("testDataHint")}
                  </span>
                </span>
              </label>
            </div>

            <div className="rounded-xl border border-border bg-card/40 p-3 sm:p-4">
              <p className="text-sm font-semibold">{ui("Images")}</p>
              <div className="mt-3 space-y-3">
                {editing.images.map((im, i) => (
                  <div key={im.id} className="flex flex-wrap items-center gap-2">
                    <input
                      type="url"
                      inputMode="url"
                      autoComplete="off"
                      spellCheck={false}
                      maxLength={2048}
                      className={`${inputCls} min-w-0 flex-1 basis-56`}
                      aria-label={`${t("admin.imageUrl")} ${i + 1}`}
                      placeholder={t("admin.imageUrl")}
                      value={im.url}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          images: editing.images.map((x) => {
                            if (x.id !== im.id) return x;
                            const media = classifyPersistedMedia(e.target.value, !e.target.value);
                            return { ...x, url: media.url, isPlaceholder: media.isPlaceholder };
                          }),
                        })
                      }
                    />
                    {im.isPlaceholder && (
                      <span className="shrink-0 rounded-md bg-secondary px-2 py-1 text-[11px] text-muted-foreground">
                        {t("common.placeholderPhoto")}
                      </span>
                    )}
                    <Button
                      variant="ghost"
                      type="button"
                      className={btnOutline}
                      onClick={() => moveImg(i, -1)}
                      aria-label={ui("Move up")}
                    >
                      ↑ {ui("Move up")}
                    </Button>
                    <Button
                      variant="ghost"
                      type="button"
                      className={btnOutline}
                      onClick={() => moveImg(i, 1)}
                      aria-label={ui("Move down")}
                    >
                      ↓ {ui("Move down")}
                    </Button>
                    <Button
                      variant="ghost"
                      type="button"
                      className={btnDanger}
                      onClick={() =>
                        setEditing({
                          ...editing,
                          images: editing.images.filter((x) => x.id !== im.id),
                        })
                      }
                      aria-label={ui("Remove")}
                    >
                      ✕ {ui("Remove")}
                    </Button>
                  </div>
                ))}
                <Button
                  variant="ghost"
                  type="button"
                  className={btnOutline}
                  onClick={() =>
                    setEditing({
                      ...editing,
                      images: [
                        ...editing.images,
                        {
                          id: crypto.randomUUID(),
                          url: "",
                          alt: editing.name.en,
                          isPlaceholder: true,
                        },
                      ],
                    })
                  }
                >
                  + {ui("Image")}
                </Button>
              </div>
            </div>

            {error && (
              <p
                id="room-error"
                tabIndex={-1}
                className="text-sm text-destructive outline-none"
                role="alert"
              >
                {error}
              </p>
            )}
            <div className="sticky -bottom-4 z-10 -mx-4 flex flex-wrap justify-end gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:-bottom-6 sm:-mx-6 sm:px-6">
              <Button variant="ghost" className={btnOutline} onClick={() => setEditing(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="ghost"
                className={btnPrimary}
                disabled={busy || formValuesEqual(editing, editingInitial)}
                onClick={save}
              >
                {t("common.save")}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {toDelete && (
        <ConfirmDialog
          message={`${t("admin.deleteConfirm")} ${roomName(toDelete)}`}
          confirmLabel={t("common.delete")}
          busy={busy}
          onCancel={() => setToDelete(null)}
          onConfirm={() =>
            void guarded(
              () => update((d) => ({ ...d, rooms: d.rooms.filter((r) => r.id !== toDelete.id) })),
              () => setToDelete(null),
              "website-room-delete",
            )
          }
        />
      )}
      <Toast message={toast.msg} />
    </div>
  );
}
