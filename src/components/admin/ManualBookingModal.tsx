import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Modal, inputCls, btnOutline, btnPrimary } from "@/components/admin/AdminUI";
import { useBc } from "@/lib/booking/copy";
import { CheckCircle2 } from "lucide-react";
import { useBooking } from "@/lib/booking/db";
import { availableRooms, isSellableRoom, quote } from "@/lib/booking/engine";
import { useOpsCopy } from "@/lib/ops-copy";
import { useReservationCopy } from "@/lib/booking/reservation-copy";
import { useI18n, pick, pickAdminName } from "@/lib/i18n";
import { usePriceDisplay } from "@/lib/use-price-display";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { independentApiEnabled } from "@/lib/api/config";
import { apiCreateStaffReservation } from "@/lib/api/contracts";
import { ApiError, apiJson } from "@/lib/api/client";
import { mapReservationError } from "@/lib/booking/reservation-rules";
import {
  canConfirmWithBalance,
  confirmBlockedByBalance,
  confirmationDueMinor,
} from "@/lib/booking/payment-state";
import { formatDateTime, formatNumber } from "@/lib/locales";
import { CountryPicker } from "@/components/CountryPicker";
import { canonicalRoomCategories } from "@/lib/room-categories";
import { normalizePhone } from "@/lib/phone";
import { CALENDAR_COLORS, DEFAULT_CALENDAR_COLOR } from "@/lib/calendar-colors";
import { localizedSaveError, saveErrorInfo } from "@/lib/save-errors";

const SOURCES = [
  "whatsapp",
  "instagram",
  "messenger",
  "walk_in",
  "booking_com",
  "expedia",
  "phone",
  "email",
  "other",
] as const;
const PAYMENT_METHODS = ["cash", "card_terminal", "bank_transfer", "other"] as const;

/**
 * Easy offline booking for Messenger, WhatsApp, walk-in and OTA guests.
 * It writes the same exact-room reservation and payment ledger as the
 * website; pricing and availability are checked again on the server.
 */
export function ManualBookingModal({
  onClose,
  onCreated,
  initial,
}: {
  onClose: () => void;
  onCreated: (id: string) => void;
  initial?: { checkIn: string; checkOut: string; roomId: string; categoryId: string } | undefined;
}) {
  const o = useOpsCopy();
  const bc = useBc();
  const rc = useReservationCopy();
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const { price } = usePriceDisplay();
  const { data, refresh } = useBooking();
  const categories = canonicalRoomCategories(data.categories).filter((c) => c.active);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [created, setCreated] = useState<{
    id: string;
    reference: string;
    status: "pending" | "confirmed";
    paidMinor: number;
    balanceMinor: number;
    paymentDueAt: string | null;
  } | null>(null);
  const [f, setF] = useState({
    categoryId: initial?.categoryId ?? categories[0]?.id ?? "",
    ratePlanId: "",
    roomId: initial?.roomId ?? "",
    checkIn: initial?.checkIn ?? "",
    checkOut: initial?.checkOut ?? "",
    rooms: 1,
    adults: 2,
    children: 0,
    status: "pending" as "pending" | "confirmed",
    source: "whatsapp" as (typeof SOURCES)[number],
    externalReference: "",
    commission: "",
    manualPrice: "",
    calendarColor: DEFAULT_CALENDAR_COLOR,
    commissionPercent: "",
    collectionMethod: "property" as "property" | "platform" | "virtual_card" | "bank_transfer",
    paymentState: "unpaid" as "unpaid" | "deposit" | "full" | "custom",
    amountReceived: "",
    paymentMethod: "cash" as (typeof PAYMENT_METHODS)[number],
    notes: "",
    name: "",
    email: "",
    phone: "",
    country: "",
    nationality: "",
    arrivalTime: "",
    requests: "",
  });
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<"checkIn" | "checkOut" | "name" | "email", boolean>>
  >({});
  const [busy, setBusy] = useState(false);
  const [colorLabels, setColorLabels] = useState<{ color: string; label: string }[]>([]);
  const [colorOpen, setColorOpen] = useState(false);
  const [addingColor, setAddingColor] = useState(false);
  const [newColorLabel, setNewColorLabel] = useState("");
  const [newColor, setNewColor] = useState<string>(CALENDAR_COLORS[1]);
  useEffect(() => {
    apiJson<{ labels: { color: string; label: string }[] }>("/admin/calendar-colors")
      .then((r) => setColorLabels(r.labels))
      .catch(() => undefined);
  }, []);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    setError("");
    setFieldErrors((prev) => ({ ...prev, [k]: undefined }));
  };
  const failFields = (
    invalid: Partial<Record<"checkIn" | "checkOut" | "name" | "email", boolean>>,
    message: string,
  ) => {
    setFieldErrors(invalid);
    setError(message);
    const first = (["checkIn", "checkOut", "name", "email"] as const).find(
      (field) => invalid[field],
    );
    if (first) document.getElementById(`manual-booking-${first}`)?.focus();
  };

  const plans = data.ratePlans.filter((p) => p.categoryId === f.categoryId && p.active);
  const planId = plans.some((p) => p.id === f.ratePlanId) ? f.ratePlanId : (plans[0]?.id ?? "");
  const cat = data.categories.find((c) => c.id === f.categoryId);
  const plan = data.ratePlans.find((p) => p.id === planId);
  const freeRooms = useMemo(
    () =>
      f.checkIn && f.checkOut && f.checkOut > f.checkIn
        ? data.rooms.filter((r) =>
            availableRooms(data, f.categoryId, f.checkIn, f.checkOut).includes(r.id),
          )
        : data.rooms.filter((r) => r.categoryId === f.categoryId && isSellableRoom(r)),
    [data, f.categoryId, f.checkIn, f.checkOut],
  );
  const q =
    cat && plan && f.checkIn && f.checkOut
      ? quote({
          category: cat,
          ratePlan: plan,
          checkIn: f.checkIn,
          checkOut: f.checkOut,
          rooms: f.rooms,
          adults: f.adults,
          children: 0,
          taxPercent: data.settings.taxPercent,
          serviceFeeMinor: data.settings.serviceFeeMinor,
        })
      : null;

  const manualTotalMinor = f.manualPrice === "" ? null : Math.round(Number(f.manualPrice) * 100);
  const totalMinor =
    manualTotalMinor && manualTotalMinor > 0 ? manualTotalMinor : q?.ok ? q.price.totalMinor : 0;
  const depositMinor =
    manualTotalMinor && manualTotalMinor > 0 && q?.ok && q.price.totalMinor > 0
      ? Math.round((manualTotalMinor * q.price.depositMinor) / q.price.totalMinor)
      : q?.ok
        ? q.price.depositMinor
        : 0;
  const customAmountMinor = Math.round(Number(f.amountReceived) * 100);
  const paidMinor =
    f.paymentState === "deposit"
      ? depositMinor
      : f.paymentState === "full"
        ? totalMinor
        : f.paymentState === "custom" && Number.isSafeInteger(customAmountMinor)
          ? customAmountMinor
          : 0;
  const commissionPercent = f.commissionPercent === "" ? null : Number(f.commissionPercent);
  const commissionMinor =
    commissionPercent !== null && Number.isFinite(commissionPercent)
      ? Math.round((totalMinor * commissionPercent) / 100)
      : Math.round(Number(f.commission || 0) * 100);
  const otaSource = f.source === "booking_com" || f.source === "expedia";
  const balanceMinor = Math.max(0, totalMinor - paidMinor);
  // Mirror the server snapshot policy: a partial payment becomes a
  // deposit policy, full payment becomes full-prepay, and an unpaid
  // deposit plan stays deposit. A booking may start confirmed with a
  // balance once its policy target is settled: the deposit for deposit
  // bookings, or nothing up front for offline pay-at-property.
  const effectivePaymentPolicy =
    paidMinor > 0 && paidMinor < totalMinor
      ? "deposit"
      : totalMinor > 0 && paidMinor === totalMinor
        ? "full_prepay"
        : depositMinor > 0 && depositMinor < totalMinor
          ? "deposit"
          : plan?.payment;
  const confirmWithBalance = canConfirmWithBalance(
    "staff",
    effectivePaymentPolicy,
    paidMinor,
    depositMinor,
  );
  const confirmUnavailable =
    totalMinor > 0 &&
    confirmBlockedByBalance({
      source: "staff",
      payment: effectivePaymentPolicy,
      balanceMinor,
      totalMinor,
      depositMinor,
      paidMinor,
    });
  const confirmBlocked = f.status === "confirmed" && confirmUnavailable;
  const confirmBlockedMessage = o("confirmBlockedBalance").replace(
    "{amount}",
    price(
      confirmationDueMinor({
        source: "staff",
        payment: effectivePaymentPolicy,
        totalMinor,
        depositMinor,
        paidMinor,
      }),
    ),
  );
  const confirmPayAtPropertyMessage = o("confirmPayAtPropertyBalance").replace(
    "{amount}",
    price(balanceMinor),
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!cat || !plan) {
      setError(rc("unavailable"));
      return;
    }
    if (confirmBlocked) {
      setError(confirmBlockedMessage);
      return;
    }
    const invalidGuest = {
      ...(!f.name.trim() ? { name: true } : {}),
      ...(f.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())
        ? { email: true }
        : {}),
    };
    if (Object.keys(invalidGuest).length > 0) {
      const first = invalidGuest.name ? "guestName" : "guestEmail";
      failFields(
        invalidGuest,
        saveErrorInfo(
          { code: "invalid_guest_details", fields: [{ path: first, code: "invalid" }] },
          lang,
        ).message,
      );
      return;
    }
    if (!f.email.trim() && !f.phone.trim() && !f.externalReference.trim()) {
      setError(o("contactHint"));
      return;
    }
    if (otaSource && !f.externalReference.trim()) {
      setError(o("externalReferenceHint"));
      document.getElementById("manual-booking-external-reference")?.focus();
      return;
    }
    if (
      !Number.isSafeInteger(commissionMinor) ||
      commissionMinor < 0 ||
      (q?.ok && commissionMinor > totalMinor) ||
      paidMinor < 0 ||
      (q?.ok && paidMinor > totalMinor) ||
      (f.paymentState === "custom" && paidMinor <= 0) ||
      (f.paymentState === "deposit" && (depositMinor <= 0 || depositMinor >= totalMinor))
    ) {
      setError(rc("invalid_dates"));
      return;
    }
    if (q && !q.ok) {
      const message = rc(
        q.error === "stay_length"
          ? "stay_length"
          : q.error === "occupancy"
            ? "occupancy"
            : "invalid_dates",
      );
      if (q.error === "occupancy") {
        setFieldErrors({});
        setError(message);
      } else {
        failFields({ checkIn: true, checkOut: true }, message);
      }
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      const guest = {
        name: f.name,
        email: f.email,
        // Staff paste numbers as guests send them: international, 00...,
        // or local. Send E.164 when it can be read; the server repeats
        // this normalization and remains the authority.
        phone: normalizePhone(f.phone, f.country || "EG") ?? f.phone.trim(),
        country: f.country,
        nationality: f.nationality,
        arrivalTime: f.arrivalTime,
        requests: f.requests,
      };
      const stay = {
        categoryId: cat.id,
        ratePlanId: plan.id,
        checkIn: f.checkIn,
        checkOut: f.checkOut,
        rooms: f.roomId ? 1 : f.rooms,
        adults: f.adults,
        children: 0,
        ...(paidMinor > 0 && paidMinor < totalMinor
          ? { paymentChoice: "deposit" as const }
          : f.paymentState === "full" || (totalMinor > 0 && paidMinor === totalMinor)
            ? { paymentChoice: "full" as const }
            : depositMinor > 0 && depositMinor < totalMinor
              ? { paymentChoice: "deposit" as const }
              : {}),
      };
      const r = independentApiEnabled()
        ? await apiCreateStaffReservation({
            clientRequestId: requestId,
            stay,
            guest,
            ...(f.roomId ? { roomId: f.roomId } : {}),
            status: f.status,
            sourceChannel: f.source,
            externalReference: f.externalReference.trim(),
            commissionMinor,
            commissionPercent,
            manualTotalMinor,
            calendarColor: f.calendarColor,
            collectionMethod: f.collectionMethod,
            initialPayment:
              paidMinor > 0 ? { amountMinor: paidMinor, method: f.paymentMethod, note: "" } : null,
            notes: f.notes,
          }).then(
            (value) => ({ ok: true as const, value }),
            (error: unknown) => ({
              ok: false as const,
              error:
                error instanceof ApiError && (error.status === 401 || error.status === 403)
                  ? ("forbidden" as const)
                  : mapReservationError(error instanceof ApiError ? (error.code ?? "") : ""),
              raw: error,
            }),
          )
        : {
            ok: false as const,
            error: "server" as const,
            raw: new Error("independent_api_disabled"),
          };
      if (!r.ok) {
        const info = saveErrorInfo(r.raw, lang, { context: "manual-booking" });
        const mapped = r.error === "forbidden" ? dc("accessDenied") : rc(r.error);
        // Reservation copy explains sold-out/stay rules; structured
        // field/permission/network refusals use the exact save error.
        setError(
          info.fields.length ||
            info.status === 401 ||
            info.status === 403 ||
            info.code === "network_error" ||
            info.code === "independent_api_disabled"
            ? info.message
            : mapped,
        );
        if (info.fields.length) {
          const invalid: typeof fieldErrors = {};
          for (const field of info.fields) {
            if (field.path === "checkIn" || field.path === "checkOut") invalid[field.path] = true;
            if (field.path === "guestName" || field.path === "name") invalid.name = true;
            if (field.path === "guestEmail" || field.path === "email") invalid.email = true;
          }
          setFieldErrors(invalid);
        }
        return;
      }
      await refresh();
      // Stay in the modal with a success step: staff choose to open the
      // reservation, enter another offline booking, or finish here.
      setCreated({
        id: r.value.id,
        reference: r.value.reference,
        status: r.value.status === "confirmed" ? "confirmed" : "pending",
        paidMinor: r.value.paidMinor,
        balanceMinor: r.value.balanceMinor,
        paymentDueAt: r.value.paymentDueAt,
      });
    } catch (error) {
      setError(localizedSaveError(error, lang, { context: "manual-booking" }));
    } finally {
      setBusy(false);
    }
  };

  const num = (k: "rooms" | "adults" | "children", min: number, max: number) => (
    <label className="text-sm">
      {o(k)}
      <input
        type="number"
        min={min}
        max={max}
        value={f[k]}
        disabled={k === "rooms" && !!f.roomId}
        onChange={(e) => set(k, Math.max(min, Math.min(max, Number(e.target.value) || min)))}
        className={inputCls + " mt-1"}
      />
    </label>
  );

  const createAnother = () => {
    setCreated(null);
    setRequestId(crypto.randomUUID());
    setError("");
    setFieldErrors({});
    setF((prev) => ({
      ...prev,
      status: "pending",
      externalReference: "",
      commission: "",
      manualPrice: "",
      commissionPercent: "",
      collectionMethod: "property" as "property" | "platform" | "virtual_card" | "bank_transfer",
      paymentState: "unpaid",
      amountReceived: "",
      notes: "",
      name: "",
      email: "",
      phone: "",
      country: "",
      arrivalTime: "",
      requests: "",
    }));
  };

  if (created) {
    return (
      <Modal title={o("created")} onClose={onClose}>
        <div role="status" className="grid gap-3">
          <p className="flex items-center gap-2 text-base font-semibold">
            <CheckCircle2 aria-hidden className="text-emerald-600 dark:text-emerald-400" />
            {o("created")} ·{" "}
            <bdi dir="ltr" className="font-mono tabular-nums">
              {created.reference}
            </bdi>
          </p>
          <dl className="grid gap-2 rounded-xl border border-border bg-muted/40 p-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-muted-foreground">{o("status")}</dt>
              <dd className="mt-1 font-semibold">{bc(`bk.status.${created.status}`)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{o("paidAfter")}</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                <bdi>{price(created.paidMinor)}</bdi>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">{o("balanceAfter")}</dt>
              <dd className="mt-1 font-semibold tabular-nums">
                <bdi>{price(created.balanceMinor)}</bdi>
              </dd>
            </div>
          </dl>
          {created.balanceMinor > 0 && confirmUnavailable && (
            <p className="rounded-xl border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
              {o("confirmBlockedBalance").replace("{amount}", price(created.balanceMinor))}
            </p>
          )}
          {created.status === "pending" && created.paymentDueAt && (
            <p
              role="status"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium leading-6 text-amber-800 dark:text-amber-200"
            >
              {o("offlineHoldUntil").replace("{time}", formatDateTime(lang, created.paymentDueAt))}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="ghost"
              className={btnPrimary + " min-h-11"}
              onClick={() => onCreated(created.id)}
            >
              {o("viewReservation")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className={btnOutline + " min-h-11"}
              onClick={createAnother}
            >
              {o("createAnother")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className={btnOutline + " min-h-11"}
              onClick={onClose}
            >
              {o("done")}
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={o("newBooking")} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} noValidate className="grid gap-3 sm:grid-cols-2">
        <p className="rounded-xl border border-border bg-muted/40 p-3 text-sm sm:col-span-2">
          {o("offlineBookingHint")}
        </p>
        <label className="text-sm">
          {o("source")}
          <select
            value={f.source}
            onChange={(e) => set("source", e.target.value as typeof f.source)}
            className={inputCls + " mt-1"}
          >
            {SOURCES.map((source) => (
              <option key={source} value={source}>
                {o(`src_${source}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {o("externalReference")}
          <input
            id="manual-booking-external-reference"
            autoComplete="off"
            maxLength={120}
            required={otaSource}
            value={f.externalReference}
            onChange={(e) => set("externalReference", e.target.value)}
            className={inputCls + " mt-1"}
          />
          {otaSource && error !== o("externalReferenceHint") && (
            <span className="mt-1 block text-xs text-muted-foreground">
              {o("externalReferenceHint")}
            </span>
          )}
        </label>
        <label className="text-sm">
          {o("roomType")}
          <select
            value={f.categoryId}
            onChange={(e) => {
              set("categoryId", e.target.value);
              set("roomId", "");
            }}
            className={inputCls + " mt-1"}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {pickAdminName(c.name, lang)}
                {c.isTest ? ` · ${dc("testDataBadge")}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {o("rate")}
          <select
            value={planId}
            onChange={(e) => set("ratePlanId", e.target.value)}
            className={inputCls + " mt-1"}
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {pickAdminName(p.name, lang)}
                {p.isTest ? ` · ${dc("testDataBadge")}` : ""}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {o("checkIn")}
          <input
            id="manual-booking-checkIn"
            type="date"
            lang="ar-EG"
            required
            value={f.checkIn}
            onChange={(e) => set("checkIn", e.target.value)}
            className={
              inputCls +
              " mt-1 rounded-2xl border-copper/40 bg-[linear-gradient(160deg,var(--card),color-mix(in_oklch,var(--sand)_30%,var(--card)))] px-4 py-3 font-bold shadow-sm"
            }
            aria-invalid={!!fieldErrors.checkIn}
            aria-describedby={fieldErrors.checkIn ? "manual-booking-error" : undefined}
          />
        </label>
        <label className="text-sm">
          {o("checkOut")}
          <input
            id="manual-booking-checkOut"
            type="date"
            lang="ar-EG"
            required
            min={f.checkIn}
            value={f.checkOut}
            onChange={(e) => set("checkOut", e.target.value)}
            className={
              inputCls +
              " mt-1 rounded-2xl border-copper/40 bg-[linear-gradient(160deg,var(--card),color-mix(in_oklch,var(--sand)_30%,var(--card)))] px-4 py-3 font-bold shadow-sm"
            }
            aria-invalid={!!fieldErrors.checkOut}
            aria-describedby={fieldErrors.checkOut ? "manual-booking-error" : undefined}
          />
        </label>
        <label className="text-sm sm:col-span-2">
          {o("specificRoom")}
          <select
            value={f.roomId}
            onChange={(e) => set("roomId", e.target.value)}
            className={inputCls + " mt-1"}
          >
            <option value="">{o("anyRoom")}</option>
            {freeRooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        {f.checkIn && f.checkOut && f.checkOut > f.checkIn && (
          <p
            className={`text-sm sm:col-span-2 ${freeRooms.length >= f.rooms ? "text-muted-foreground" : "font-medium text-destructive"}`}
            role={freeRooms.length >= f.rooms ? undefined : "alert"}
          >
            {o("availabilityRooms")}: {freeRooms.length}
            {freeRooms.length < f.rooms ? ` · ${o("soldOutHint")}` : ""}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 sm:col-span-2">
          {num("rooms", 1, 10)}
          <label className="text-sm">
            {lang === "ar" ? "عدد الأفراد" : "Guests"}
            <input
              type="number"
              min={1}
              max={30}
              value={f.adults}
              onChange={(e) =>
                set("adults", Math.max(1, Math.min(30, Number(e.target.value) || 1)))
              }
              className={inputCls + " mt-1"}
            />
          </label>
        </div>
        <label className="text-sm sm:col-span-2">
          {lang === "ar"
            ? "السعر اليدوي الإجمالي بالدولار (اختياري)"
            : "Manual total price USD (optional)"}
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={f.manualPrice}
            onChange={(e) => set("manualPrice", e.target.value)}
            placeholder={q?.ok ? String(q.price.totalMinor / 100) : ""}
            className={inputCls + " mt-1"}
          />
        </label>
        <div className="relative text-sm sm:col-span-2">
          <span className="font-bold">
            {lang === "ar" ? "لون الحجز في الكاليندر" : "Calendar colour"}
          </span>
          <button
            type="button"
            onClick={() => setColorOpen((v) => !v)}
            className={inputCls + " mt-1 flex w-full items-center gap-2 text-start"}
            aria-expanded={colorOpen}
          >
            <span
              aria-hidden
              className="size-6 shrink-0 rounded-full border border-black/20"
              style={{ backgroundColor: f.calendarColor }}
            />
            <span className="flex-1 font-bold">
              {f.calendarColor === DEFAULT_CALENDAR_COLOR
                ? "Normal"
                : (colorLabels.find((l) => l.color === f.calendarColor)?.label ?? "Normal")}
            </span>
            <span aria-hidden>▾</span>
          </button>
          {colorOpen && (
            <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
              <button
                type="button"
                className="flex w-full items-center gap-3 px-4 py-3 text-start font-bold hover:bg-secondary"
                onClick={() => {
                  set("calendarColor", DEFAULT_CALENDAR_COLOR);
                  setColorOpen(false);
                }}
              >
                <span
                  className="size-7 rounded-full border border-black/20"
                  style={{ backgroundColor: DEFAULT_CALENDAR_COLOR }}
                />
                Normal
              </button>
              {colorLabels.map((l) => (
                <button
                  key={l.color}
                  type="button"
                  className="flex w-full items-center gap-3 px-4 py-3 text-start font-bold hover:bg-secondary"
                  onClick={() => {
                    set("calendarColor", l.color);
                    setColorOpen(false);
                  }}
                >
                  <span
                    className="size-7 rounded-full border border-black/20"
                    style={{ backgroundColor: l.color }}
                  />
                  {l.label}
                </button>
              ))}
              <button
                type="button"
                className="flex w-full items-center gap-3 border-t border-border px-4 py-3 text-start font-extrabold text-copper hover:bg-secondary"
                onClick={() => {
                  setAddingColor(true);
                  setColorOpen(false);
                }}
              >
                + {lang === "ar" ? "إضافة لون ومعنى جديد" : "Add colour and meaning"}
              </button>
            </div>
          )}
          {addingColor && (
            <div className="mt-2 rounded-2xl border border-copper/40 bg-secondary/40 p-3">
              <input
                value={newColorLabel}
                onChange={(e) => setNewColorLabel(e.target.value)}
                placeholder={lang === "ar" ? "اكتب المعنى، مثلا شركات" : "Meaning, e.g. Companies"}
                className={inputCls + " w-full"}
                maxLength={60}
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {CALENDAR_COLORS.slice(1).map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    onClick={() => setNewColor(c)}
                    className={
                      "size-9 rounded-full border-2 " +
                      (newColor === c
                        ? "scale-110 border-foreground ring-2 ring-copper"
                        : "border-white/50")
                    }
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <Button
                  type="button"
                  disabled={!newColorLabel.trim()}
                  onClick={async () => {
                    await apiJson("/admin/calendar-colors", {
                      json: { color: newColor, label: newColorLabel.trim() },
                    }).catch(() => undefined);
                    setColorLabels((prev) => [
                      ...prev.filter((l) => l.color !== newColor),
                      { color: newColor, label: newColorLabel.trim() },
                    ]);
                    set("calendarColor", newColor);
                    setAddingColor(false);
                    setNewColorLabel("");
                  }}
                >
                  {lang === "ar" ? "حفظ واختيار" : "Save and select"}
                </Button>
                <Button type="button" variant="outline" onClick={() => setAddingColor(false)}>
                  {lang === "ar" ? "إلغاء" : "Cancel"}
                </Button>
              </div>
            </div>
          )}
        </div>
        <label className="text-sm">
          {o("guestName")}
          <input
            id="manual-booking-name"
            autoComplete="off"
            required
            maxLength={120}
            value={f.name}
            onChange={(e) => set("name", e.target.value)}
            className={inputCls + " mt-1"}
            aria-invalid={!!fieldErrors.name}
            aria-describedby={fieldErrors.name ? "manual-booking-error" : undefined}
          />
        </label>
        <label className="text-sm">
          {o("guestEmail")}
          <input
            id="manual-booking-email"
            type="email"
            autoComplete="off"
            maxLength={254}
            value={f.email}
            onChange={(e) => set("email", e.target.value)}
            className={inputCls + " mt-1"}
            aria-invalid={!!fieldErrors.email}
            aria-describedby={fieldErrors.email ? "manual-booking-error" : undefined}
          />
        </label>
        <label className="text-sm">
          {o("guestPhone")}
          <input
            type="tel"
            inputMode="tel"
            autoComplete="off"
            maxLength={30}
            value={f.phone}
            onChange={(e) => set("phone", e.target.value)}
            className={inputCls + " mt-1"}
          />
        </label>
        {error !== o("contactHint") && (
          <p className="text-xs text-muted-foreground sm:col-span-2">{o("contactHint")}</p>
        )}
        <div className="text-sm">
          <label htmlFor="manual-booking-country" className="mb-1 block">
            {o("guestCountry")}
          </label>
          <CountryPicker
            id="manual-booking-country"
            value={f.country}
            onChange={(country) => set("country", country)}
          />
        </div>
        <label className="text-sm">
          {o("arrivalTime")}
          <input
            type="time"
            lang="ar-EG"
            autoComplete="off"
            value={f.arrivalTime}
            onChange={(e) => set("arrivalTime", e.target.value)}
            className={inputCls + " mt-1"}
          />
        </label>
        <label className="text-sm">
          {o("initialStatus")}
          <select
            value={f.status}
            onChange={(e) => set("status", e.target.value as typeof f.status)}
            className={inputCls + " mt-1"}
          >
            <option value="pending">{o("kind_request_received")}</option>
            <option value="confirmed" disabled={confirmUnavailable}>
              {o("kind_confirmed")}
              {confirmUnavailable ? (
                <>
                  {" "}
                  · <bdi className="tabular-nums">{price(balanceMinor)}</bdi>
                </>
              ) : (
                ""
              )}
            </option>
          </select>
        </label>
        <label className="text-sm">
          {o("paymentState")}
          <select
            value={f.paymentState}
            onChange={(e) => set("paymentState", e.target.value as typeof f.paymentState)}
            className={inputCls + " mt-1"}
          >
            <option value="unpaid">{o("payUnpaid")}</option>
            <option value="deposit" disabled={depositMinor <= 0 || depositMinor >= totalMinor}>
              {o("payDeposit")}
              {depositMinor > 0 && depositMinor < totalMinor ? (
                <>
                  {" "}
                  · <bdi className="tabular-nums">{price(depositMinor)}</bdi>
                </>
              ) : (
                ""
              )}
            </option>
            <option value="full">
              {o("payFull")}
              {totalMinor > 0 ? (
                <>
                  {" "}
                  · <bdi className="tabular-nums">{price(totalMinor)}</bdi>
                </>
              ) : (
                ""
              )}
            </option>
            <option value="custom">{o("payCustom")}</option>
          </select>
        </label>
        <label className="text-sm">
          {o("paymentMethod")}
          <select
            value={f.paymentMethod}
            disabled={f.paymentState === "unpaid"}
            onChange={(e) => set("paymentMethod", e.target.value as typeof f.paymentMethod)}
            className={inputCls + " mt-1"}
          >
            {PAYMENT_METHODS.map((method) => (
              <option key={method} value={method}>
                {dc(method)}
              </option>
            ))}
          </select>
        </label>
        {f.paymentState === "custom" && (
          <label className="text-sm">
            {o("amountReceived")}
            <input
              type="number"
              min="0.01"
              step="0.01"
              inputMode="decimal"
              value={f.amountReceived}
              onChange={(e) => set("amountReceived", e.target.value)}
              className={inputCls + " mt-1"}
            />
          </label>
        )}
        <label className="text-sm">
          {lang === "ar" ? "نسبة العمولة %" : "Commission %"}
          <input
            type="number"
            min="0"
            max="100"
            step="0.01"
            inputMode="decimal"
            value={f.commissionPercent}
            onChange={(e) => set("commissionPercent", e.target.value)}
            className={inputCls + " mt-1"}
          />
        </label>
        <label className="text-sm">
          {lang === "ar" ? "طريقة التحصيل" : "Collection method"}
          <select
            value={f.collectionMethod}
            onChange={(e) => set("collectionMethod", e.target.value as typeof f.collectionMethod)}
            className={inputCls + " mt-1"}
          >
            <option value="property">
              {lang === "ar" ? "يتحصل في الفندق" : "Collect at property"}
            </option>
            <option value="platform">
              {lang === "ar" ? "المنصة تحصل وتبعت" : "Platform collects and pays out"}
            </option>
            <option value="virtual_card">{lang === "ar" ? "كارت افتراضي" : "Virtual card"}</option>
            <option value="bank_transfer">{lang === "ar" ? "تحويل بنكي" : "Bank transfer"}</option>
          </select>
        </label>
        <label className="text-sm">
          {o("commission")}
          <input
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={f.commission}
            onChange={(e) => set("commission", e.target.value)}
            className={inputCls + " mt-1"}
          />
        </label>
        <label className="text-sm sm:col-span-2">
          {o("guestRequests")}
          <textarea
            rows={2}
            maxLength={1000}
            autoComplete="off"
            value={f.requests}
            onChange={(e) => set("requests", e.target.value)}
            className={inputCls + " mt-1"}
          />
        </label>
        <label className="text-sm sm:col-span-2">
          {dc("internalNotes")}
          <textarea
            rows={2}
            maxLength={2000}
            value={f.notes}
            onChange={(e) => set("notes", e.target.value)}
            className={inputCls + " mt-1"}
          />
        </label>
        {q?.ok && (
          <div className="grid gap-1 rounded-xl border border-border bg-muted/40 p-3 text-sm sm:col-span-2 sm:grid-cols-3">
            <span>
              {o("total")}:{" "}
              <strong>
                <bdi className="tabular-nums">{price(totalMinor)}</bdi>
              </strong>
            </span>
            <span>
              {o("paidAfter")}:{" "}
              <strong>
                <bdi className="tabular-nums">{price(Math.min(paidMinor, totalMinor))}</bdi>
              </strong>
            </span>
            <span>
              {o("balanceAfter")}:{" "}
              <strong>
                <bdi className="tabular-nums">{price(Math.max(0, totalMinor - paidMinor))}</bdi>
              </strong>
            </span>
          </div>
        )}
        {confirmUnavailable && error !== confirmBlockedMessage && (
          <p
            role={confirmBlocked ? "alert" : "status"}
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm font-medium leading-6 text-amber-800 dark:text-amber-200 sm:col-span-2"
          >
            {confirmBlockedMessage}
          </p>
        )}
        {confirmWithBalance && totalMinor > 0 && balanceMinor > 0 && (
          <p
            role="status"
            className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-medium leading-6 text-emerald-800 dark:text-emerald-200 sm:col-span-2"
          >
            {confirmPayAtPropertyMessage}
          </p>
        )}
        {f.status === "pending" && (
          <p
            role="status"
            className="rounded-xl border border-border bg-muted/40 px-3 py-2 text-sm leading-6 text-muted-foreground sm:col-span-2"
          >
            {o("offlineHoldHint").replace(
              "{hours}",
              formatNumber(lang, data.settings.offlinePendingHoldHours),
            )}
          </p>
        )}
        {error && (
          <p
            id="manual-booking-error"
            role="alert"
            className="text-sm text-destructive sm:col-span-2"
          >
            {error}
          </p>
        )}
        <div className="sticky bottom-0 z-10 -mx-4 border-t border-border bg-card/95 px-4 py-3 backdrop-blur sm:col-span-2 sm:-mx-6 sm:px-6">
          <Button
            type="submit"
            variant="ghost"
            disabled={
              busy || confirmBlocked || !f.checkIn || !f.checkOut || freeRooms.length < f.rooms
            }
            className={btnPrimary}
          >
            {o("create")}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
