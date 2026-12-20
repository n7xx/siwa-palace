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
  BadgePercent,
  CalendarRange,
  ChevronDown,
  CircleDollarSign,
  Plus,
  SearchX,
  Settings2,
  ShieldCheck,
  Sparkles,
  WalletCards,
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

const premiumPanel =
  "overflow-hidden rounded-[1.75rem] border border-border/80 bg-card shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)]";
const premiumPrimary =
  "min-h-11 rounded-full bg-primary px-5 py-2.5 text-sm font-extrabold text-primary-foreground shadow-[0_14px_30px_-16px_rgba(0,0,0,0.65)] transition hover:-translate-y-0.5 hover:bg-primary/90 hover:text-primary-foreground focus-visible:ring-4 focus-visible:ring-copper/25 disabled:translate-y-0 disabled:opacity-50";
const premiumOutline =
  "min-h-11 justify-start rounded-full border border-border bg-background/70 px-4 py-2 text-sm font-bold text-foreground shadow-sm transition hover:border-copper/60 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/20";
const premiumInput =
  "min-h-12 w-full rounded-2xl border border-border bg-card px-4 py-2.5 text-sm font-semibold text-foreground shadow-inner outline-none transition placeholder:font-medium placeholder:text-muted-foreground focus:border-copper/60 focus:ring-4 focus:ring-copper/15";
const premiumChip =
  "inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background/70 px-3 py-1.5 text-xs font-bold text-foreground/90 shadow-sm";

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
    <div className="mx-auto w-full max-w-6xl space-y-5 pb-4">
      <header className={`${premiumPanel} relative p-5 sm:p-7`}>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-copper/20 via-transparent to-secondary/60"
        />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.18em] text-copper">
              <Sparkles size={15} />
              Siwa Palace
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold leading-tight sm:text-4xl">
              {bc("adm.rates.title")}
            </h1>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className={premiumChip}>
                <CircleDollarSign size={14} className="text-copper" />
                <bdi className="tabular-nums">{formatNumber(lang, visiblePlans.length)}</bdi>
              </span>
              <span className={premiumChip}>
                <WalletCards size={14} className="text-copper" />
                <bdi className="tabular-nums">{formatNumber(lang, visibleCategories.length)}</bdi>
              </span>
              <span className={premiumChip}>
                <ShieldCheck size={14} className="text-emerald-600" />
                USD
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <AdminExportButtons
              section="rates"
              title={bc("adm.rates.title")}
              filename="siwa-palace-rates-policies"
              dateRange={false}
              sheets={() => ratesSheets(data, lang)}
            />
            <Button
              variant="ghost"
              className={premiumPrimary}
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
              <Plus size={17} />
              {bc("adm.rates.add")}
            </Button>
          </div>
        </div>
      </header>

      <div className={`${premiumPanel} flex flex-col gap-3 p-3 sm:p-4 lg:flex-row lg:items-center`}>
        <label className="relative min-w-0 flex-1">
          <Search
            size={18}
            className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-copper"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={dc("searchRatePlans")}
            aria-label={dc("searchRatePlans")}
            className={premiumInput + " ps-11"}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background/70 px-4 text-sm font-bold shadow-sm transition hover:border-copper/60 has-[:checked]:border-copper/70 has-[:checked]:bg-copper/15">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={showTest}
              onChange={(e) => setShowTest(e.target.checked)}
            />
            {dc("showTestData")}
          </label>
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background/70 px-4 text-sm font-bold shadow-sm transition hover:border-copper/60 has-[:checked]:border-copper/70 has-[:checked]:bg-copper/15">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            {dc("archivedRatePlans")}
          </label>
        </div>
      </div>

      <section className={`${premiumPanel} p-5 sm:p-6`} aria-labelledby="room-deposit-title">
        <div className="flex items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-copper/15 text-copper shadow-inner">
            <BadgePercent size={21} />
          </span>
          <div className="min-w-0">
            <h2
              id="room-deposit-title"
              className="font-display text-xl font-semibold leading-tight"
            >
              {bc("bk.rate.roomDeposit")}
            </h2>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
              {bc("adm.rates.roomDepositHint")}
            </p>
          </div>
        </div>
        <div className="mt-5 grid gap-3">
          {visibleCategories.map((c) => {
            const examplePlan = data.ratePlans
              .filter((p) => p.categoryId === c.id && p.active && !p.archived)
              .sort((a, b) => a.nightlyRateMinor - b.nightlyRateMinor)[0];
            const pct = c.depositPercent ?? 0;
            return (
              <label
                key={c.id}
                className="grid items-center gap-3 rounded-3xl border border-border/80 bg-background/55 p-3.5 shadow-sm transition hover:border-copper/50 hover:shadow-[0_18px_42px_-30px_rgba(0,0,0,0.65)] sm:grid-cols-[minmax(12rem,1fr)_9.5rem_minmax(15rem,1.2fr)] sm:p-4"
              >
                <span className="min-w-0">
                  {/* prettier-ignore */}
                  <span className="block truncate text-[0.95rem] font-extrabold text-foreground">
                    {pickAdminName(c.name, lang) || dc("unnamedRoom")} · {bc("bk.rate.roomDeposit")} %
                  </span>
                  {c.isTest && (
                    <span className="mt-1.5 inline-flex rounded-full bg-copper/15 px-2.5 py-1 text-xs font-extrabold text-copper">
                      {dc("testDataBadge")}
                    </span>
                  )}
                </span>
                <span className="relative block">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    inputMode="decimal"
                    dir="ltr"
                    disabled={busy}
                    className={
                      premiumInput + " pe-10 text-left text-base font-extrabold tabular-nums"
                    }
                    defaultValue={c.depositPercent ?? 0}
                    key={`${c.id}-${c.depositPercent ?? 0}`}
                    aria-label={`${bc("bk.rate.roomDeposit")}: ${pickAdminName(c.name, lang)}`}
                    onBlur={(e) => {
                      const value = Number(e.target.value);
                      if (value !== (c.depositPercent ?? 0)) void saveRoomDeposit(c.id, value);
                    }}
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute end-4 top-1/2 -translate-y-1/2 font-extrabold text-copper"
                  >
                    %
                  </span>
                </span>
                <span className="rounded-2xl bg-secondary/70 px-3.5 py-2.5 text-xs font-semibold leading-5 text-muted-foreground">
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
          {visibleCategories.length === 0 && (
            <div className="grid place-items-center rounded-3xl border border-dashed border-border bg-background/45 px-5 py-9 text-center">
              <SearchX size={28} className="text-copper" />
              <p className="mt-3 text-sm font-bold text-muted-foreground">
                {dc("noRatePlansMatch")}
              </p>
            </div>
          )}
        </div>
      </section>

      <section className={`${premiumPanel} p-4 sm:p-5`}>
        <ul className="grid gap-3">
          {visiblePlans.map((p) => {
            const c = data.categories.find((x) => x.id === p.categoryId);
            return (
              <li
                key={p.id}
                className="min-w-0 rounded-3xl border border-border/80 bg-background/55 p-4 shadow-sm transition hover:-translate-y-0.5 hover:border-copper/50 hover:shadow-[0_22px_48px_-34px_rgba(0,0,0,0.7)] sm:p-5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 leading-6">
                    <bdi className="block truncate text-lg font-extrabold text-foreground">
                      {pickAdminName(p.name, lang)}
                    </bdi>
                    {p.isTest && (
                      <span className="mt-1 inline-flex rounded-full bg-copper/15 px-2 py-0.5 text-xs font-semibold text-copper">
                        {dc("testDataBadge")}
                      </span>
                    )}
                  </p>
                  <details className="relative shrink-0">
                    <summary
                      aria-label={`${dc("actions")}: ${planName(p)}`}
                      className="flex size-11 cursor-pointer list-none items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm transition hover:border-copper/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-copper/20 [&::-webkit-details-marker]:hidden"
                    >
                      <MoreHorizontal size={18} />
                    </summary>
                    <div className="absolute end-0 z-20 mt-2 flex min-w-52 flex-col gap-1.5 rounded-3xl border border-border bg-popover p-2 shadow-[0_24px_55px_-28px_rgba(0,0,0,0.75)]">
                      <Button
                        variant="ghost"
                        aria-label={`${dc("editRatePlan")}: ${pickAdminName(p.name, lang)}`}
                        title={`${dc("editRatePlan")}: ${pickAdminName(p.name, lang)}`}
                        className={premiumOutline}
                        onClick={() => setEdit(p)}
                      >
                        <Pencil size={16} /> {dc("editRatePlan")}
                      </Button>
                      <Button
                        variant="ghost"
                        title={`${dc(p.active ? "deactivate" : "activate")}: ${pickAdminName(p.name, lang)}`}
                        aria-label={`${dc(p.active ? "deactivate" : "activate")}: ${pickAdminName(p.name, lang)}`}
                        aria-pressed={p.active}
                        className={premiumOutline}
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
                        className={premiumOutline}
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
                <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px] leading-5 text-muted-foreground">
                  <span className={premiumChip}>
                    <bdi>{c ? pickAdminName(c.name, lang) : "—"}</bdi>
                  </span>
                  <span
                    className={
                      premiumChip +
                      (p.active
                        ? " border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "")
                    }
                  >
                    <span
                      aria-hidden
                      className={`size-2 rounded-full ${p.active ? "bg-emerald-500" : "bg-muted-foreground"}`}
                    />
                    {dc(p.active ? "activeNow" : "galleryCategoryInactive")}
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-copper/15 px-3 py-1.5 font-extrabold text-foreground">
                    <bdi className="tabular-nums">{price(p.nightlyRateMinor)}</bdi>{" "}
                    <span className="font-normal text-muted-foreground">
                      / {bc("bk.results.perNight")}
                    </span>
                  </span>
                  <span className={premiumChip}>
                    <ShieldCheck size={13} className="text-copper" />
                    {bc(
                      p.cancellation === "flexible" ? "bk.rate.flexible" : "bk.rate.nonRefundable",
                    )}
                  </span>
                  <span className={premiumChip}>
                    <WalletCards size={13} className="text-copper" />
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
                  <span className={premiumChip}>
                    <CalendarRange size={13} className="text-copper" />
                    {o("minNights")}{" "}
                    <bdi className="tabular-nums">{formatNumber(lang, p.minNights ?? 1)}</bdi>
                  </span>
                  <span className={premiumChip}>
                    {o("maxNights")}{" "}
                    <bdi className="tabular-nums">{formatNumber(lang, p.maxNights ?? 60)}</bdi>
                  </span>
                </div>
                {(p.seasonalRates ?? []).length > 0 && (
                  <ul className="mt-3 grid gap-2 text-xs font-semibold text-muted-foreground sm:grid-cols-2">
                    {(p.seasonalRates ?? []).map((x) => (
                      <li
                        key={x.start}
                        className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border border-border/70 bg-card/70 px-3 py-2"
                      >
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
          <div className="grid place-items-center rounded-[1.75rem] border border-dashed border-border bg-background/45 px-5 py-12 text-center">
            <span className="grid size-14 place-items-center rounded-full bg-copper/15 text-copper shadow-inner">
              <SearchX size={27} />
            </span>
            <p className="mt-4 max-w-md text-base font-extrabold text-foreground">
              {dc("noRatePlansMatch")}
            </p>
            <Button
              variant="ghost"
              className={premiumPrimary + " mt-5"}
              disabled={data.categories.length === 0}
              onClick={() =>
                setEdit({
                  id: makeId("rate"),
                  categoryId: categories[0]?.id ?? data.categories[0]?.id ?? "",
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
              <Plus size={17} />
              {bc("adm.rates.add")}
            </Button>
          </div>
        )}
      </section>
      <p className="flex items-start gap-2 px-2 text-xs font-medium leading-5 text-muted-foreground">
        <ShieldCheck size={15} className="mt-0.5 shrink-0 text-copper" />
        <span>
          {bc("bk.review.devNote")}{" "}
          {ui("Existing reservations keep their original price snapshot.")}
        </span>
      </p>

      <details className={`${premiumPanel} group p-5 sm:p-6`}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-full px-1 font-display text-xl font-semibold outline-none transition hover:text-copper focus-visible:ring-4 focus-visible:ring-copper/20 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-3">
            <span className="grid size-11 place-items-center rounded-2xl bg-copper/15 text-copper shadow-inner">
              <Settings2 size={21} />
            </span>
            {bc("adm.rates.settings")}
          </span>
          <ChevronDown
            size={20}
            className="shrink-0 text-copper transition duration-300 group-open:rotate-180"
          />
        </summary>
        <div className="mt-5 grid gap-4 rounded-3xl border border-border/70 bg-background/45 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
          <label className="block space-y-2 text-sm font-bold text-foreground">
            {bc("adm.rates.tax")}
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              inputMode="decimal"
              dir="ltr"
              className={premiumInput + " text-left tabular-nums"}
              value={s.taxPercent}
              onChange={(e) => setS({ ...s, taxPercent: Number(e.target.value) })}
              aria-invalid={settingsErrors["taxPercent"] ? true : undefined}
              aria-describedby={settingsErrors["taxPercent"] ? "rates-tax-error" : undefined}
            />
            <FieldError id="rates-tax-error" message={settingsErrors["taxPercent"]} />
          </label>
          <label className="block space-y-2 text-sm font-bold text-foreground">
            {bc("adm.rates.fee")}
            <input
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              dir="ltr"
              className={premiumInput + " text-left tabular-nums"}
              value={s.serviceFeeMinor / 100}
              onChange={(e) =>
                setS({ ...s, serviceFeeMinor: Math.round(Number(e.target.value) * 100) })
              }
              aria-invalid={settingsErrors["serviceFeeMinor"] ? true : undefined}
              aria-describedby={settingsErrors["serviceFeeMinor"] ? "rates-fee-error" : undefined}
            />
            <FieldError id="rates-fee-error" message={settingsErrors["serviceFeeMinor"]} />
          </label>
          <label className="block space-y-2 text-sm font-bold text-foreground">
            {ui("Check-in")}
            <input
              type="time"
              dir="ltr"
              className={premiumInput + " text-left tabular-nums"}
              value={s.checkInTime}
              onChange={(e) => setS({ ...s, checkInTime: e.target.value })}
              aria-invalid={settingsErrors["checkInTime"] ? true : undefined}
              aria-describedby={settingsErrors["checkInTime"] ? "rates-checkin-error" : undefined}
            />
            <FieldError id="rates-checkin-error" message={settingsErrors["checkInTime"]} />
          </label>
          <label className="block space-y-2 text-sm font-bold text-foreground">
            {ui("Check-out")}
            <input
              type="time"
              dir="ltr"
              className={premiumInput + " text-left tabular-nums"}
              value={s.checkOutTime}
              onChange={(e) => setS({ ...s, checkOutTime: e.target.value })}
              aria-invalid={settingsErrors["checkOutTime"] ? true : undefined}
              aria-describedby={settingsErrors["checkOutTime"] ? "rates-checkout-error" : undefined}
            />
            <FieldError id="rates-checkout-error" message={settingsErrors["checkOutTime"]} />
          </label>
          <label className="block space-y-2 text-sm font-bold text-foreground">
            {bc("adm.rates.hold")}
            <input
              type="number"
              min={1}
              max={1440}
              dir="ltr"
              className={premiumInput + " text-left tabular-nums"}
              value={s.holdMinutes}
              onChange={(e) => setS({ ...s, holdMinutes: Number(e.target.value) })}
              aria-invalid={settingsErrors["holdMinutes"] ? true : undefined}
              aria-describedby={settingsErrors["holdMinutes"] ? "rates-hold-error" : undefined}
            />
            <FieldError id="rates-hold-error" message={settingsErrors["holdMinutes"]} />
          </label>
          <label className="block space-y-2 text-sm font-bold text-foreground">
            {bc("adm.rates.offlineHold")}
            <input
              type="number"
              min={1}
              max={168}
              dir="ltr"
              className={premiumInput + " text-left tabular-nums"}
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
          <label className="block space-y-2 text-sm font-bold text-foreground">
            {ui("Phone")}
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              maxLength={40}
              dir="ltr"
              className={premiumInput + " text-left tabular-nums"}
              value={s.contactPhone}
              onChange={(e) => setS({ ...s, contactPhone: e.target.value })}
              aria-invalid={settingsErrors["contactPhone"] ? true : undefined}
              aria-describedby={settingsErrors["contactPhone"] ? "rates-phone-error" : undefined}
            />
            <FieldError id="rates-phone-error" message={settingsErrors["contactPhone"]} />
          </label>
          <label className="block space-y-2 text-sm font-bold text-foreground">
            {ui("Email")}
            <input
              type="email"
              autoComplete="off"
              maxLength={254}
              dir="ltr"
              className={premiumInput + " text-left"}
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
          className={premiumPrimary + " mt-5"}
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
                  className={premiumOutline}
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
            className={premiumOutline + " mt-3"}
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
          className={premiumPrimary}
          disabled={saving || !dirty}
          onClick={() => void submit()}
        >
          {ui("Save")}
        </Button>
      </div>
    </Modal>
  );
}
