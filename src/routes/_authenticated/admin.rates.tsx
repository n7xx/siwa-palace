import { brandImageMetadata } from "@/lib/social-metadata";
import { useOpsCopy } from "@/lib/ops-copy";
import { formatDate } from "@/lib/currency";
import { formatNumber } from "@/lib/locales";
import type { SeasonalRate } from "@/lib/booking/types";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { usePriceDisplay } from "@/lib/use-price-display";
import {
  Archive,
  ArchiveRestore,
  Pencil,
  CircleCheck,
  Circle,
  MoreHorizontal,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { formValuesEqual, useSyncedForm } from "@/lib/admin-form-sync";
import { useI18n, pick, pickAdminName } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { effectiveDepositPercent, makeId } from "@/lib/booking/engine";
import { useBc } from "@/lib/booking/copy";
import type { RatePlan } from "@/lib/booking/types";
import {
  ConfirmDialog,
  FieldError,
  Modal,
  LocalizedField,
  emptyL,
  inputCls,
  btnPrimary,
  btnOutline,
  useToast,
  Toast,
} from "@/components/admin/AdminUI";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { clientSaveError, showSaveErrorToast, type SaveResult } from "@/lib/save-errors";
import { validateRatePriceInput, validateSeasonalDates } from "@/lib/rate-price-validation";
import { ratePlanWithUndoneState, resolveRatePlanForUndo } from "@/lib/rate-plan-undo";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { ratesSheets } from "@/lib/admin-export-sheets";
import { canonicalRoomCategories } from "@/lib/room-categories";

export const Route = createFileRoute("/_authenticated/admin/rates")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Rates & policies — Siwa Palace owner workspace" },
      {
        name: "description",
        content: "Manage rates & policies in the local Siwa Palace demonstration workspace.",
      },
      { property: "og:title", content: "Rates & policies — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Manage rates & policies in the local Siwa Palace demonstration workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),

  component: RatesPage,
});

function RatesPage() {
  const ui = useInterfaceCopy();
  const { price } = usePriceDisplay();
  const bc = useBc();
  const { lang } = useI18n();
  const { data, update, refresh } = useBooking();
  const categories = canonicalRoomCategories(data.categories);
  const [edit, setEdit] = useState<RatePlan | null>(null);
  const [s, setS, settingsDirty, markClean] = useSyncedForm(data.settings);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const { msg, show, actionLabel, runAction } = useToast();
  const dc = useDashboardCopy();
  const [settingsErrors, setSettingsErrors] = useState<Record<string, string>>({});
  const [pendingDeactivate, setPendingDeactivate] = useState<RatePlan | null>(null);
  const [pendingArchive, setPendingArchive] = useState<RatePlan | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showTest, setShowTest] = useState(false);
  const [query, setQuery] = useState("");

  const o = useOpsCopy();
  const savePlan = async (
    p: RatePlan,
    modal = false,
    options: { existingOnly?: boolean; verifiedExisting?: boolean; successMessage?: string } = {},
  ): Promise<SaveResult | null> => {
    if (busyRef.current) return null;
    if (
      options.existingOnly &&
      !options.verifiedExisting &&
      !data.ratePlans.some((x) => x.id === p.id)
    ) {
      const error = clientSaveError(lang, "not_found", "id", "rate-plan");
      showSaveErrorToast(error, lang, { context: "rate-plan" });
      return { ok: false, reason: error.code, error };
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await update((d) => ({
        ...d,
        ratePlans: d.ratePlans.some((x) => x.id === p.id)
          ? d.ratePlans.map((x) => (x.id === p.id ? p : x))
          : options.existingOnly
            ? d.ratePlans
            : [...d.ratePlans, p],
      }));
      if (r.ok) {
        show(options.successMessage ?? o("saved"));
        setEdit(null);
      } else if (!modal || Object.keys(r.error.fieldErrors).length === 0) {
        showSaveErrorToast(r.error, lang, { context: "rate-plan" });
      }
      return r;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const planName = (p: RatePlan) => pickAdminName(p.name, lang) || dc("unnamedRoom");
  const roomsInCategory = (categoryId: string) =>
    data.rooms.filter((r) => r.categoryId === categoryId).length;
  const undoPlanState = async (original: RatePlan) => {
    // The toast can be clicked after realtime refreshes or after a new
    // plan's client id was remapped by the server. Refresh first and
    // restore only active/archived on the current row; never resend the
    // stale plan object or recreate a row that no longer exists.
    const refreshed = await refresh();
    const current = resolveRatePlanForUndo(refreshed?.ratePlans ?? data.ratePlans, original);
    if (!current) {
      const error = clientSaveError(lang, "not_found", "id", "rate-plan");
      showSaveErrorToast(error, lang, { context: "rate-plan" });
      return;
    }
    await savePlan(ratePlanWithUndoneState(current, original), false, {
      existingOnly: true,
      verifiedExisting: true,
      successMessage: dc(
        original.archived
          ? "ratePlanArchived"
          : original.active
            ? "ratePlanActivated"
            : "ratePlanDeactivated",
      ),
    });
  };
  const togglePlanActive = async (p: RatePlan) => {
    const next = { ...p, active: !p.active };
    const r = await savePlan(next, false, { existingOnly: true });
    if (r?.ok) {
      show(dc(next.active ? "ratePlanActivated" : "ratePlanDeactivated"), {
        label: dc("undo"),
        run: () => void undoPlanState(p),
      });
    }
  };
  const archivePlan = async (p: RatePlan, archived: boolean) => {
    const r = await savePlan({ ...p, archived, active: archived ? false : p.active }, false, {
      existingOnly: true,
    });
    if (r?.ok) {
      show(dc(archived ? "ratePlanArchived" : "ratePlanRestored"), {
        label: dc("undo"),
        run: () => void undoPlanState(p),
      });
    }
  };

  const saveRoomDeposit = async (categoryId: string, depositPercent: number) => {
    if (busyRef.current) return;
    if (!Number.isFinite(depositPercent) || depositPercent < 0 || depositPercent > 100) {
      showSaveErrorToast(
        clientSaveError(lang, "invalid_body", "depositPercent", "room-category"),
        lang,
        { context: "room-category" },
      );
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const r = await update((d) => ({
        ...d,
        categories: d.categories.map((c) => (c.id === categoryId ? { ...c, depositPercent } : c)),
        // Keep legacy plan values aligned so older clients cannot quote a
        // different deposit for the same room.
        ratePlans: d.ratePlans.map((plan) =>
          plan.categoryId === categoryId && plan.payment === "deposit" && depositPercent > 0
            ? { ...plan, depositPercent }
            : plan,
        ),
      }));
      if (r.ok) show(o("saved"));
      else showSaveErrorToast(r.error, lang, { context: "room-category" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const saveSettings = async () => {
    if (busyRef.current) return;
    const local: Record<string, string> = {};
    const fieldError = (path: string) =>
      clientSaveError(lang, "invalid_body", path, "booking-settings").fieldErrors[path]!;
    if (!Number.isFinite(s.taxPercent) || s.taxPercent < 0 || s.taxPercent > 100) {
      local["taxPercent"] = fieldError("taxPercent");
    }
    if (!Number.isFinite(s.serviceFeeMinor) || s.serviceFeeMinor < 0) {
      local["serviceFeeMinor"] = fieldError("serviceFeeMinor");
    }
    if (!Number.isInteger(s.holdMinutes) || s.holdMinutes < 1 || s.holdMinutes > 1440) {
      local["holdMinutes"] = fieldError("holdMinutes");
    }
    if (
      !Number.isInteger(s.offlinePendingHoldHours) ||
      s.offlinePendingHoldHours < 1 ||
      s.offlinePendingHoldHours > 168
    ) {
      local["offlinePendingHoldHours"] = fieldError("offlinePendingHoldHours");
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.checkInTime)) {
      local["checkInTime"] = fieldError("checkInTime");
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.checkOutTime)) {
      local["checkOutTime"] = fieldError("checkOutTime");
    }
    if (s.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.contactEmail.trim())) {
      local["contactEmail"] = fieldError("contactEmail");
    }
    if (Object.keys(local).length) {
      setSettingsErrors(local);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setSettingsErrors({});
    try {
      const r = await update((d) => ({ ...d, settings: { ...s } }));
      if (r.ok) {
        markClean();
        show(bc("adm.rates.saved"));
      } else if (Object.keys(r.error.fieldErrors).length) {
        setSettingsErrors(r.error.fieldErrors);
      } else {
        showSaveErrorToast(r.error, lang, { context: "booking-settings" });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matchesQuery = (...values: string[]) =>
    !normalizedQuery || values.some((v) => v.toLocaleLowerCase().includes(normalizedQuery));
  const visibleCategories = categories.filter(
    (c) => (showTest || !c.isTest) && matchesQuery(pickAdminName(c.name, lang)),
  );
  const visiblePlans = data.ratePlans.filter((plan) => {
    const category = data.categories.find((c) => c.id === plan.categoryId);
    return (
      categories.some((c) => c.id === plan.categoryId) &&
      (showArchived || !plan.archived) &&
      (showTest || (!plan.isTest && !category?.isTest)) &&
      matchesQuery(planName(plan), category ? pickAdminName(category.name, lang) : "")
    );
  });

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">{bc("adm.rates.title")}</h1>
        <div className="flex flex-wrap gap-2">
          <AdminExportButtons
            section="rates"
            title={bc("adm.rates.title")}
            filename="siwa-palace-rates-policies"
            dateRange={false}
            sheets={() => ratesSheets(data, lang)}
          />
          <Button
            variant="ghost"
            className={btnPrimary}
            disabled={data.categories.length === 0}
            onClick={() =>
              setEdit({
                id: makeId("rate"),
                categoryId: data.categories[0]?.id ?? "",
                name: emptyL(),
                nightlyRateMinor: 0,
                cancellation: "flexible",
                payment: "pay_at_property",
                depositPercent: 0,
                active: true,
                isTest: false,
                minNights: 1,
                maxNights: 60,
                seasonalRates: [],
              })
            }
          >
            {bc("adm.rates.add")}
          </Button>
        </div>
      </div>

      <div className="admin-card flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1">
          <Search
            size={16}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={dc("searchRatePlans")}
            aria-label={dc("searchRatePlans")}
            className={inputCls + " ps-9"}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showTest}
            onChange={(e) => setShowTest(e.target.checked)}
          />
          {dc("showTestData")}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showArchived}
            onChange={(e) => setShowArchived(e.target.checked)}
          />
          {dc("archivedRatePlans")}
        </label>
      </div>

      <section className="admin-card p-4 sm:p-5" aria-labelledby="room-deposit-title">
        <h2 id="room-deposit-title" className="font-display text-xl">
          {bc("bk.rate.roomDeposit")}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{bc("adm.rates.roomDepositHint")}</p>
        <div className="mt-3 divide-y divide-border">
          {visibleCategories.map((c) => {
            const examplePlan = data.ratePlans
              .filter((p) => p.categoryId === c.id && p.active && !p.archived)
              .sort((a, b) => a.nightlyRateMinor - b.nightlyRateMinor)[0];
            const pct = c.depositPercent ?? 0;
            return (
              <label
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
              >
                <span className="font-medium">
                  {pickAdminName(c.name, lang) || dc("unnamedRoom")} · {bc("bk.rate.roomDeposit")} %
                  {c.isTest && (
                    <span className="ms-2 inline-flex rounded-full bg-copper/15 px-2 py-0.5 text-xs font-semibold text-copper">
                      {dc("testDataBadge")}
                    </span>
                  )}
                </span>
                <span className="flex w-32 items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    inputMode="decimal"
                    dir="ltr"
                    disabled={busy}
                    className={inputCls + " text-left tabular-nums"}
                    defaultValue={c.depositPercent ?? 0}
                    key={`${c.id}-${c.depositPercent ?? 0}`}
                    aria-label={`${bc("bk.rate.roomDeposit")}: ${pickAdminName(c.name, lang)}`}
                    onBlur={(e) => {
                      const value = Number(e.target.value);
                      if (value !== (c.depositPercent ?? 0)) void saveRoomDeposit(c.id, value);
                    }}
                  />
                  <span aria-hidden>%</span>
                </span>
                <span className="basis-full text-xs text-muted-foreground sm:basis-auto">
                  {dc("depositExample")
                    .replace("{percent}", formatNumber(lang, pct))
                    .replace("{price}", price(examplePlan?.nightlyRateMinor ?? 10000))
                    .replace(
                      "{amount}",
                      price(Math.round(((examplePlan?.nightlyRateMinor ?? 10000) * pct) / 100)),
                    )}
                </span>
              </label>
            );
          })}
        </div>
      </section>

      <section className="admin-card p-4 sm:p-5">
        <ul className="divide-y divide-border">
          {visiblePlans.map((p) => {
            const c = data.categories.find((x) => x.id === p.categoryId);
            return (
              <li key={p.id} className="min-w-0 py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 font-medium leading-6">
                    <bdi className="block truncate">{pickAdminName(p.name, lang)}</bdi>
                    {p.isTest && (
                      <span className="mt-1 inline-flex rounded-full bg-copper/15 px-2 py-0.5 text-xs font-semibold text-copper">
                        {dc("testDataBadge")}
                      </span>
                    )}
                  </p>
                  <details className="relative shrink-0">
                    <summary
                      aria-label={`${dc("actions")}: ${planName(p)}`}
                      className="flex cursor-pointer list-none items-center rounded-lg border border-border p-2 [&::-webkit-details-marker]:hidden"
                    >
                      <MoreHorizontal size={18} />
                    </summary>
                    <div className="absolute end-0 z-20 mt-1 flex min-w-48 flex-col gap-1 rounded-xl border border-border bg-popover p-1.5 shadow-lg">
                      <Button
                        variant="ghost"
                        aria-label={`${dc("editRatePlan")}: ${pickAdminName(p.name, lang)}`}
                        title={`${dc("editRatePlan")}: ${pickAdminName(p.name, lang)}`}
                        className={btnOutline}
                        onClick={() => setEdit(p)}
                      >
                        <Pencil size={16} /> {dc("editRatePlan")}
                      </Button>
                      <Button
                        variant="ghost"
                        title={`${dc(p.active ? "deactivate" : "activate")}: ${pickAdminName(p.name, lang)}`}
                        aria-label={`${dc(p.active ? "deactivate" : "activate")}: ${pickAdminName(p.name, lang)}`}
                        aria-pressed={p.active}
                        className={btnOutline}
                        disabled={busy}
                        onClick={() =>
                          p.active ? setPendingDeactivate(p) : void togglePlanActive(p)
                        }
                      >
                        {p.active ? <CircleCheck size={16} /> : <Circle size={16} />}{" "}
                        {dc(p.active ? "deactivate" : "activate")}
                      </Button>
                      <Button
                        variant="ghost"
                        title={`${dc(p.archived ? "restoreRatePlan" : "archiveRatePlan")}: ${planName(p)}`}
                        aria-label={`${dc(p.archived ? "restoreRatePlan" : "archiveRatePlan")}: ${planName(p)}`}
                        className={btnOutline}
                        disabled={busy}
                        onClick={() =>
                          p.archived ? void archivePlan(p, false) : setPendingArchive(p)
                        }
                      >
                        {p.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}{" "}
                        {dc(p.archived ? "restoreRatePlan" : "archiveRatePlan")}
                      </Button>
                    </div>
                  </details>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px] leading-5 text-muted-foreground">
                  <span className="rounded-full bg-secondary px-2.5 py-1 text-secondary-foreground">
                    <bdi>{c ? pickAdminName(c.name, lang) : "—"}</bdi>
                  </span>
                  <span className="rounded-full bg-secondary px-2.5 py-1 text-secondary-foreground">
                    {dc(p.active ? "activeNow" : "galleryCategoryInactive")}
                  </span>
                  <span className="font-medium text-foreground">
                    <bdi className="tabular-nums">{price(p.nightlyRateMinor)}</bdi>{" "}
                    <span className="font-normal text-muted-foreground">
                      / {bc("bk.results.perNight")}
                    </span>
                  </span>
                  <span aria-hidden>·</span>
                  <span>
                    {bc(
                      p.cancellation === "flexible" ? "bk.rate.flexible" : "bk.rate.nonRefundable",
                    )}
                  </span>
                  <span aria-hidden>·</span>
                  <span>
                    {bc(
                      p.payment === "pay_at_property"
                        ? "bk.rate.payAtProperty"
                        : p.payment === "deposit"
                          ? "bk.rate.deposit"
                          : "bk.rate.fullPrepay",
                    )}
                    {p.payment === "deposit" ? (
                      <>
                        {" "}
                        <bdi className="tabular-nums">
                          {formatNumber(lang, c ? effectiveDepositPercent(c, p) : p.depositPercent)}
                          %
                        </bdi>
                      </>
                    ) : null}
                  </span>
                  <span aria-hidden>·</span>
                  <span>
                    {o("minNights")}{" "}
                    <bdi className="tabular-nums">{formatNumber(lang, p.minNights ?? 1)}</bdi>
                  </span>
                  <span aria-hidden>·</span>
                  <span>
                    {o("maxNights")}{" "}
                    <bdi className="tabular-nums">{formatNumber(lang, p.maxNights ?? 60)}</bdi>
                  </span>
                </div>
                {(p.seasonalRates ?? []).length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                    {(p.seasonalRates ?? []).map((x) => (
                      <li key={x.start} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{o("seasons")}:</span>
                        <bdi className="tabular-nums">{formatDate(x.start, lang)}</bdi>
                        <span aria-hidden className="inline-block rtl:rotate-180">
                          →
                        </span>
                        <bdi className="tabular-nums">{formatDate(x.end, lang)}</bdi>
                        <span aria-hidden>·</span>
                        <bdi className="tabular-nums">{price(x.nightlyRateMinor)}</bdi>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
        {visiblePlans.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">{dc("noRatePlansMatch")}</p>
        )}
      </section>
      <p className="text-xs leading-5 text-muted-foreground">
        {bc("bk.review.devNote")} {ui("Existing reservations keep their original price snapshot.")}
      </p>

      <details className="admin-card p-4 sm:p-5">
        <summary className="cursor-pointer font-display text-xl">
          {bc("adm.rates.settings")}
        </summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block space-y-1.5 text-sm">
            {bc("adm.rates.tax")}
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              inputMode="decimal"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.taxPercent}
              onChange={(e) => setS({ ...s, taxPercent: Number(e.target.value) })}
              aria-invalid={settingsErrors["taxPercent"] ? true : undefined}
              aria-describedby={settingsErrors["taxPercent"] ? "rates-tax-error" : undefined}
            />
            <FieldError id="rates-tax-error" message={settingsErrors["taxPercent"]} />
          </label>
          <label className="block space-y-1.5 text-sm">
            {bc("adm.rates.fee")}
            <input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.serviceFeeMinor / 100}
              onChange={(e) =>
                setS({ ...s, serviceFeeMinor: Math.round(Number(e.target.value) * 100) })
              }
              aria-invalid={settingsErrors["serviceFeeMinor"] ? true : undefined}
              aria-describedby={settingsErrors["serviceFeeMinor"] ? "rates-fee-error" : undefined}
            />
            <FieldError id="rates-fee-error" message={settingsErrors["serviceFeeMinor"]} />
          </label>
          <label className="block space-y-1.5 text-sm">
            {ui("Check-in")}
            <input
              type="time"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.checkInTime}
              onChange={(e) => setS({ ...s, checkInTime: e.target.value })}
              aria-invalid={settingsErrors["checkInTime"] ? true : undefined}
              aria-describedby={settingsErrors["checkInTime"] ? "rates-checkin-error" : undefined}
            />
            <FieldError id="rates-checkin-error" message={settingsErrors["checkInTime"]} />
          </label>
          <label className="block space-y-1.5 text-sm">
            {ui("Check-out")}
            <input
              type="time"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.checkOutTime}
              onChange={(e) => setS({ ...s, checkOutTime: e.target.value })}
              aria-invalid={settingsErrors["checkOutTime"] ? true : undefined}
              aria-describedby={settingsErrors["checkOutTime"] ? "rates-checkout-error" : undefined}
            />
            <FieldError id="rates-checkout-error" message={settingsErrors["checkOutTime"]} />
          </label>
          <label className="block space-y-1.5 text-sm">
            {bc("adm.rates.hold")}
            <input
              type="number"
              min={1}
              max={1440}
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.holdMinutes}
              onChange={(e) => setS({ ...s, holdMinutes: Number(e.target.value) })}
              aria-invalid={settingsErrors["holdMinutes"] ? true : undefined}
              aria-describedby={settingsErrors["holdMinutes"] ? "rates-hold-error" : undefined}
            />
            <FieldError id="rates-hold-error" message={settingsErrors["holdMinutes"]} />
          </label>
          <label className="block space-y-1.5 text-sm">
            {bc("adm.rates.offlineHold")}
            <input
              type="number"
              min={1}
              max={168}
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.offlinePendingHoldHours}
              onChange={(e) => setS({ ...s, offlinePendingHoldHours: Number(e.target.value) })}
              aria-invalid={settingsErrors["offlinePendingHoldHours"] ? true : undefined}
              aria-describedby={
                settingsErrors["offlinePendingHoldHours"] ? "rates-offline-hold-error" : undefined
              }
            />
            <FieldError
              id="rates-offline-hold-error"
              message={settingsErrors["offlinePendingHoldHours"]}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            {ui("Phone")}
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              maxLength={40}
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.contactPhone}
              onChange={(e) => setS({ ...s, contactPhone: e.target.value })}
              aria-invalid={settingsErrors["contactPhone"] ? true : undefined}
              aria-describedby={settingsErrors["contactPhone"] ? "rates-phone-error" : undefined}
            />
            <FieldError id="rates-phone-error" message={settingsErrors["contactPhone"]} />
          </label>
          <label className="block space-y-1.5 text-sm">
            {ui("Email")}
            <input
              type="email"
              autoComplete="off"
              maxLength={254}
              dir="ltr"
              className={inputCls + " text-left"}
              value={s.contactEmail}
              onChange={(e) => setS({ ...s, contactEmail: e.target.value })}
              aria-invalid={settingsErrors["contactEmail"] ? true : undefined}
              aria-describedby={settingsErrors["contactEmail"] ? "rates-email-error" : undefined}
            />
            <FieldError id="rates-email-error" message={settingsErrors["contactEmail"]} />
          </label>
        </div>
        <Button
          variant="ghost"
          className={btnPrimary + " mt-4"}
          disabled={busy || !settingsDirty}
          onClick={() => void saveSettings()}
        >
          {ui("Save")}
        </Button>
      </details>

      {pendingDeactivate && (
        <ConfirmDialog
          message={dc(
            data.ratePlans.some(
              (x) =>
                x.id !== pendingDeactivate.id &&
                x.categoryId === pendingDeactivate.categoryId &&
                x.active &&
                !x.archived,
            )
              ? "deactivateRatePlanConfirm"
              : "deactivateRatePlanLastConfirm",
          )
            .replace("{name}", planName(pendingDeactivate))
            .replace("{rooms}", formatNumber(lang, roomsInCategory(pendingDeactivate.categoryId)))}
          confirmLabel={dc("deactivate")}
          busy={busy}
          onCancel={() => setPendingDeactivate(null)}
          onConfirm={() => {
            const p = pendingDeactivate;
            setPendingDeactivate(null);
            void togglePlanActive(p);
          }}
        />
      )}
      {pendingArchive && (
        <ConfirmDialog
          message={`${dc("archiveRatePlanConfirm").replace("{name}", planName(pendingArchive))}${
            pendingArchive.active &&
            !data.ratePlans.some(
              (x) =>
                x.id !== pendingArchive.id &&
                x.categoryId === pendingArchive.categoryId &&
                x.active &&
                !x.archived,
            )
              ? ` ${dc("deactivateRatePlanLastConfirm")
                  .replace("{name}", planName(pendingArchive))
                  .replace(
                    "{rooms}",
                    formatNumber(lang, roomsInCategory(pendingArchive.categoryId)),
                  )}`
              : ""
          }`}
          confirmLabel={dc("archiveRatePlan")}
          busy={busy}
          onCancel={() => setPendingArchive(null)}
          onConfirm={() => {
            const p = pendingArchive;
            setPendingArchive(null);
            void archivePlan(p, true);
          }}
        />
      )}

      {edit && (
        <PlanModal
          key={edit.id}
          plan={edit}
          existing={data.ratePlans.some((p) => p.id === edit.id)}
          onSave={(p) => savePlan(p, true)}
          onClose={() => setEdit(null)}
        />
      )}
      <Toast message={msg} actionLabel={actionLabel} onAction={runAction} />
    </div>
  );
}

function PlanModal({
  plan,
  existing,
  onSave,
  onClose,
}: {
  plan: RatePlan;
  existing: boolean;
  onSave: (p: RatePlan) => Promise<SaveResult | null>;
  onClose: () => void;
}) {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useBooking();
  const o = useOpsCopy();
  const dc = useDashboardCopy();
  const [p, setP] = useState(plan);
  const [confirmHighRate, setConfirmHighRate] = useState(false);
  const initialUsd = existing || plan.nightlyRateMinor ? String(plan.nightlyRateMinor / 100) : "";
  const [usd, setUsd] = useState(initialUsd);
  const [seasons, setSeasons] = useState<{ start: string; end: string; usd: string }[]>(
    (plan.seasonalRates ?? []).map((x) => ({
      start: x.start,
      end: x.end,
      usd: String(x.nightlyRateMinor / 100),
    })),
  );
  const { price } = usePriceDisplay();
  // Inline price validation: a field starts reporting as soon as it has
  // been touched (blurred) or a save was attempted, then keeps
  // re-validating on every change so the message clears the moment the
  // price becomes valid. Seasonal prices and dates report per row.
  const [priceTouched, setPriceTouched] = useState(false);
  const [seasonPriceTouched, setSeasonPriceTouched] = useState<ReadonlySet<number>>(new Set());
  const [seasonDatesTouched, setSeasonDatesTouched] = useState<ReadonlySet<number>>(new Set());
  const priceResult = validateRatePriceInput(usd);
  const base = priceResult.ok ? priceResult.value : Number(usd);
  const min = p.minNights ?? 1,
    max = p.maxNights ?? 60;
  const seasonPriceResults = seasons.map((x) => validateRatePriceInput(x.usd));
  const parsedSeasons: SeasonalRate[] = seasons.map((x, i) => {
    const result = seasonPriceResults[i];
    return {
      start: x.start,
      end: x.end,
      nightlyRateMinor: result?.ok ? result.minor : Math.round(Number(x.usd) * 100),
    };
  });
  const seasonDateErrors = seasons.map((_, i) => validateSeasonalDates(seasons, i));
  const seasonsOk =
    seasonPriceResults.every((result) => result.ok) &&
    seasonDateErrors.every((error) => error === null);
  const priceErrorMessage = (result: typeof priceResult, seasonal: boolean): string | undefined =>
    result.ok
      ? undefined
      : dc(
          result.error === "required"
            ? seasonal
              ? "seasonalRatePriceRequired"
              : "ratePriceRequired"
            : result.error === "tooHigh"
              ? "ratePriceTooHigh"
              : seasonal
                ? "seasonalRatePriceInvalid"
                : "ratePriceInvalid",
        );
  const otherRates = data.ratePlans
    .filter((x) => x.id !== plan.id && !x.archived && x.nightlyRateMinor > 0)
    .map((x) => x.nightlyRateMinor);
  const averageRateMinor = otherRates.length
    ? otherRates.reduce((a, b) => a + b, 0) / otherRates.length
    : 0;
  const highestCandidateMinor = Math.max(
    Number.isFinite(base) ? base * 100 : 0,
    ...parsedSeasons.map((x) => x.nightlyRateMinor).filter(Number.isFinite),
  );
  const isUnusuallyHigh = averageRateMinor > 0 && highestCandidateMinor > averageRateMinor * 10;
  const dirty = !formValuesEqual(
    { p, usd, seasons },
    {
      p: plan,
      usd: initialUsd,
      seasons: (plan.seasonalRates ?? []).map((x) => ({
        start: x.start,
        end: x.end,
        usd: String(x.nightlyRateMinor / 100),
      })),
    },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const displayedPriceError = priceTouched
    ? priceErrorMessage(priceResult, false)
    : errors["nightlyRateMinor"];
  const [saving, setSaving] = useState(false);
  const nameErrorPath = Object.keys(errors).find((key) => key.startsWith("name"));
  const submit = async () => {
    if (saving) return;
    const local: Record<string, string> = {};
    const fieldError = (path: string, code = "invalid_body") =>
      clientSaveError(lang, code, path, "rate-plan").fieldErrors[path]!;
    if (!p.name.en.trim()) local["name.en"] = fieldError("name.en");
    if (!p.categoryId) local["categoryId"] = fieldError("categoryId");
    // Saving touches every price/date field so each invalid one shows
    // its own inline message, not only a summary at the bottom.
    setPriceTouched(true);
    setSeasonPriceTouched(new Set(seasons.map((_, i) => i)));
    setSeasonDatesTouched(new Set(seasons.map((_, i) => i)));
    if (!priceResult.ok && !(!p.active && base === 0)) {
      local["nightlyRateMinor"] = priceErrorMessage(priceResult, false)!;
    }
    if (!Number.isInteger(min) || min < 1 || min > 60) {
      local["minNights"] = dc("saveErrorMinNights");
    }
    if (!Number.isInteger(max) || max < 1 || max > 60 || max < min) {
      local["maxNights"] = dc("saveErrorMaxNights");
    }
    const roomDeposit = data.categories.find((c) => c.id === p.categoryId)?.depositPercent ?? 0;
    if (p.payment === "deposit" && roomDeposit <= 0) {
      local["depositPercent"] = fieldError("depositPercent", "deposit_required");
    }
    if (!seasonsOk) {
      // The per-row inline messages carry the detail; this entry only
      // stops the save (and stays empty so no duplicate summary shows).
      local["seasonalRates"] = "";
    }
    if (Object.keys(local).length) {
      setErrors(local);
      return;
    }
    if (isUnusuallyHigh && !confirmHighRate) {
      setConfirmHighRate(true);
      return;
    }
    setSaving(true);
    setErrors({});
    try {
      const result = await onSave({
        ...p,
        // One deposit source: the room category percent, mirrored here.
        depositPercent: p.payment === "deposit" ? roomDeposit : p.depositPercent,
        minNights: min,
        maxNights: max,
        nightlyRateMinor: Math.round(base * 100),
        seasonalRates: [...parsedSeasons].sort((a, b) => a.start.localeCompare(b.start)),
      });
      if (result && !result.ok) setErrors(result.error.fieldErrors);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal title={existing ? dc("editRatePlan") : bc("adm.rates.add")} onClose={onClose}>
      <div className="space-y-4">
        <LocalizedField
          maxLength={60}
          label={bc("adm.rates.name")}
          value={p.name}
          error={nameErrorPath ? errors[nameErrorPath] : undefined}
          errorLang={nameErrorPath?.split(".")[1] as never}
          onChange={(v) => setP({ ...p, name: v })}
        />
        <label className="block text-sm">
          {bc("adm.inv.category")}
          <select
            className={inputCls}
            value={p.categoryId}
            aria-invalid={errors["categoryId"] ? true : undefined}
            aria-describedby={errors["categoryId"] ? "plan-category-error" : undefined}
            onChange={(e) => setP({ ...p, categoryId: e.target.value })}
          >
            {canonicalRoomCategories(data.categories).map((c) => (
              <option key={c.id} value={c.id}>
                {pickAdminName(c.name, lang)}
              </option>
            ))}
          </select>
          <FieldError id="plan-category-error" message={errors["categoryId"]} />
        </label>
        <label className="block text-sm">
          {bc("adm.rates.nightly")}
          <input
            type="number"
            min={0.01}
            max={100000}
            step="0.01"
            inputMode="decimal"
            required
            dir="ltr"
            className={inputCls + " text-left tabular-nums"}
            value={usd}
            onChange={(e) => {
              setUsd(e.target.value);
              setConfirmHighRate(false);
            }}
            onBlur={() => setPriceTouched(true)}
            aria-invalid={displayedPriceError ? true : undefined}
            aria-describedby={displayedPriceError ? "plan-nightly-error" : undefined}
          />
          <FieldError id="plan-nightly-error" message={displayedPriceError} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5 text-sm">
            {o("minNights")}
            <input
              type="number"
              min={1}
              max={60}
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={min}
              onChange={(e) => setP({ ...p, minNights: Number(e.target.value) })}
              aria-invalid={errors["minNights"] ? true : undefined}
              aria-describedby={errors["minNights"] ? "plan-min-error" : undefined}
            />
            <FieldError id="plan-min-error" message={errors["minNights"]} />
          </label>
          <label className="block space-y-1.5 text-sm">
            {o("maxNights")}
            <input
              type="number"
              min={1}
              max={60}
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={max}
              onChange={(e) => setP({ ...p, maxNights: Number(e.target.value) })}
              aria-invalid={errors["maxNights"] ? true : undefined}
              aria-describedby={errors["maxNights"] ? "plan-max-error" : undefined}
            />
            <FieldError id="plan-max-error" message={errors["maxNights"]} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5 text-sm">
            {bc("adm.rates.cancellation")}
            <select
              className={inputCls}
              value={p.cancellation}
              onChange={(e) =>
                setP({ ...p, cancellation: e.target.value as RatePlan["cancellation"] })
              }
            >
              <option value="flexible">{bc("bk.rate.flexible")}</option>
              <option value="non_refundable">{bc("bk.rate.nonRefundable")}</option>
            </select>
          </label>
          <label className="block space-y-1.5 text-sm">
            {bc("adm.rates.payment")}
            <select
              className={inputCls}
              value={p.payment}
              onChange={(e) => setP({ ...p, payment: e.target.value as RatePlan["payment"] })}
            >
              <option value="pay_at_property">{bc("bk.rate.payAtProperty")}</option>
              <option value="deposit">{bc("bk.rate.deposit")}</option>
              <option value="full_prepay">{bc("bk.rate.fullPrepay")}</option>
            </select>
          </label>
        </div>
        {p.payment === "deposit" && (
          <label className="block text-sm">
            {bc("adm.rates.depositPct")}
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              inputMode="decimal"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={data.categories.find((c) => c.id === p.categoryId)?.depositPercent ?? 0}
              disabled
              readOnly
              aria-invalid={errors["depositPercent"] ? true : undefined}
              aria-describedby={errors["depositPercent"] ? "plan-deposit-error" : undefined}
            />
            <span className="mt-1 block text-xs text-muted-foreground">
              {dc("depositSetInRoomDeposit")}
            </span>
            <FieldError id="plan-deposit-error" message={errors["depositPercent"]} />
          </label>
        )}
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-card/40 px-3 py-2 text-sm font-medium sm:px-4">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-primary"
            checked={p.active}
            onChange={(e) => setP({ ...p, active: e.target.checked })}
          />
          <span>{dc(p.active ? "activeNow" : "galleryCategoryInactive")}</span>
        </label>
        <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-border bg-card/40 px-3 py-2 text-sm font-medium sm:px-4">
          <input
            type="checkbox"
            className="mt-0.5 size-4 shrink-0 accent-primary"
            checked={p.isTest ?? false}
            onChange={(e) => setP({ ...p, isTest: e.target.checked })}
          />
          <span>
            {dc("testDataToggle")}
            <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
              {dc("testDataHint")}
            </span>
          </span>
        </label>
        <fieldset className="rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-medium">{o("seasons")}</legend>
          <p className="text-xs text-muted-foreground">{o("seasonsHint")}</p>
          {seasons.map((x, i) => {
            const seasonPriceError = seasonPriceTouched.has(i)
              ? priceErrorMessage(seasonPriceResults[i]!, true)
              : undefined;
            const seasonDatesError = seasonDatesTouched.has(i)
              ? seasonDateErrors[i] === "overlap"
                ? dc("seasonalDatesOverlap")
                : seasonDateErrors[i] === "invalid"
                  ? dc("seasonalDatesInvalid")
                  : undefined
              : undefined;
            return (
              <div
                key={i}
                className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_auto] xl:items-end"
              >
                <label className="text-xs">
                  {o("from")}
                  <input
                    type="date"
                    dir="ltr"
                    className={inputCls + " text-left tabular-nums"}
                    value={x.start}
                    onChange={(e) =>
                      setSeasons(
                        seasons.map((y, j) => (j === i ? { ...y, start: e.target.value } : y)),
                      )
                    }
                    onBlur={() => setSeasonDatesTouched(new Set(seasonDatesTouched).add(i))}
                    aria-invalid={seasonDatesError ? true : undefined}
                    aria-describedby={seasonDatesError ? `plan-season-${i}-dates-error` : undefined}
                  />
                </label>
                <label className="text-xs">
                  {o("until")}
                  <input
                    type="date"
                    dir="ltr"
                    className={inputCls + " text-left tabular-nums"}
                    value={x.end}
                    min={x.start}
                    onChange={(e) =>
                      setSeasons(
                        seasons.map((y, j) => (j === i ? { ...y, end: e.target.value } : y)),
                      )
                    }
                    onBlur={() => setSeasonDatesTouched(new Set(seasonDatesTouched).add(i))}
                    aria-invalid={seasonDatesError ? true : undefined}
                    aria-describedby={seasonDatesError ? `plan-season-${i}-dates-error` : undefined}
                  />
                </label>
                <label className="text-xs">
                  {o("pricePerNight")}
                  <input
                    type="number"
                    min={0.01}
                    max={100000}
                    step="0.01"
                    inputMode="decimal"
                    dir="ltr"
                    className={inputCls + " text-left tabular-nums"}
                    value={x.usd}
                    onChange={(e) => {
                      setConfirmHighRate(false);
                      setSeasons(
                        seasons.map((y, j) => (j === i ? { ...y, usd: e.target.value } : y)),
                      );
                    }}
                    onBlur={() => setSeasonPriceTouched(new Set(seasonPriceTouched).add(i))}
                    aria-invalid={seasonPriceError ? true : undefined}
                    aria-describedby={seasonPriceError ? `plan-season-${i}-price-error` : undefined}
                  />
                  <FieldError id={`plan-season-${i}-price-error`} message={seasonPriceError} />
                </label>
                <Button
                  variant="ghost"
                  className={btnOutline}
                  aria-label={o("remove")}
                  onClick={() => {
                    setConfirmHighRate(false);
                    setSeasons(seasons.filter((_, j) => j !== i));
                  }}
                >
                  {o("remove")}
                </Button>
                {seasonDatesError && (
                  <div className="sm:col-span-2 xl:col-span-4">
                    <FieldError id={`plan-season-${i}-dates-error`} message={seasonDatesError} />
                  </div>
                )}
              </div>
            );
          })}
          <FieldError id="plan-seasons-error" message={errors["seasonalRates"]} />
          <Button
            variant="ghost"
            className={btnOutline + " mt-3"}
            disabled={seasons.length >= 50}
            onClick={() => {
              setConfirmHighRate(false);
              setSeasons([...seasons, { start: "", end: "", usd: "" }]);
            }}
          >
            {o("addSeason")}
          </Button>
        </fieldset>
        {confirmHighRate && isUnusuallyHigh && (
          <p role="alert" className="rounded-lg bg-copper/15 px-3 py-2 text-sm text-foreground">
            {dc("rateTooHighConfirm")
              .replace("{price}", price(Math.round(highestCandidateMinor)))
              .replace("{average}", price(Math.round(averageRateMinor)))}
          </p>
        )}
        <Button
          variant="ghost"
          className={btnPrimary}
          disabled={saving || !dirty}
          onClick={() => void submit()}
        >
          {ui("Save")}
        </Button>
      </div>
    </Modal>
  );
}
