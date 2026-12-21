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
  BedDouble,
  Check,
  Clock3,
  Info,
  Layers,
  Mail,
  Moon,
  Percent,
  Phone,
  ReceiptText,
  Trash2,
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
import { effectiveDepositPercent, makeId, minOccupancyFor } from "@/lib/booking/engine";
import { useBc } from "@/lib/booking/copy";
import type { RatePlan } from "@/lib/booking/types";
import {
  ConfirmDialog,
  FieldError,
  Modal,
  LocalizedField,
  emptyL,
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
import { SubTabs, useSubTab } from "@/components/admin/SubTabs";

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

const premiumPanel = "overflow-hidden rounded-3xl border border-border bg-card";
const premiumPrimary =
  "min-h-11 rounded-full bg-primary px-5 py-2.5 text-sm font-extrabold text-primary-foreground transition hover:bg-primary/90 hover:text-primary-foreground focus-visible:ring-4 focus-visible:ring-copper/25 disabled:opacity-50";
const premiumOutline =
  "min-h-11 justify-start rounded-full border border-border bg-background px-4 py-2 text-sm font-bold text-foreground transition hover:border-copper/60 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/20";
const premiumInput =
  "min-h-12 w-full rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground outline-none transition placeholder:font-medium placeholder:text-muted-foreground focus:border-copper focus:ring-4 focus:ring-copper/15 aria-invalid:border-destructive/70";
const premiumChip =
  "inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/50 px-3 py-1.5 text-xs font-bold text-foreground/90";
const premiumEyebrow =
  "text-[11px] font-extrabold uppercase tracking-[0.14em] text-muted-foreground";
const premiumFieldLabel = "block text-[13px] font-extrabold leading-5 text-foreground";
const premiumTile = "rounded-xl border border-border/80 bg-secondary/35 px-3.5 py-3";
const premiumWell = "rounded-xl border border-border/80 bg-secondary/45 px-4 py-3";
const premiumSection = "rounded-2xl border border-border bg-background p-4 sm:p-5";
const premiumToggle =
  "flex min-h-14 cursor-pointer items-start gap-3 rounded-2xl border border-border bg-background px-4 py-3.5 text-sm font-bold transition hover:border-copper/60 has-[:checked]:border-copper has-[:checked]:bg-copper/10 has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-copper/20";

function planHeadlineMinor(plan: RatePlan): number {
  if (plan.pricingMode === "per_person" && (plan.perPersonRateMinor ?? 0) > 0) {
    return plan.perPersonRateMinor ?? 0;
  }
  const occupancy = Object.values(plan.occupancyRates ?? {}).filter((rate) => (rate ?? 0) > 0);
  return plan.nightlyRateMinor > 0
    ? plan.nightlyRateMinor
    : (occupancy.sort((a, b) => (a ?? 0) - (b ?? 0))[0] ?? 0);
}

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
  const [tab, setTab] = useSubTab<"plans" | "deposit" | "tax" | "cancellation">("plans");
  const ar = lang === "ar";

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
    <div className="mx-auto w-full max-w-7xl space-y-6 pb-6">
      <header className={`${premiumPanel} relative p-5 sm:p-7`}>
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-secondary/25" />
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
                  pricingMode: "room",
                  perPersonRateMinor: 0,
                  occupancyRates: {},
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

      <SubTabs
        tabs={[
          { id: "plans", label: ar ? "خطط الأسعار" : "Rate plans", count: visiblePlans.length },
          {
            id: "deposit",
            label: ar ? "العربون والدفع" : "Deposit & payment",
            count: visibleCategories.length,
          },
          { id: "tax", label: ar ? "الضريبة والأوقات" : "Tax & times" },
          {
            id: "cancellation",
            label: ar ? "سياسة الإلغاء" : "Cancellation policy",
            count: visiblePlans.length,
          },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab !== "tax" && (
        <div
          className={`${premiumPanel} flex flex-col gap-3 p-3 sm:p-4 lg:flex-row lg:items-center`}
        >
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
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background/70 px-4 text-sm font-bold transition hover:border-copper/60 has-[:checked]:border-copper/70 has-[:checked]:bg-copper/10">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={showTest}
                onChange={(e) => setShowTest(e.target.checked)}
              />
              {dc("showTestData")}
            </label>
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-border bg-background/70 px-4 text-sm font-bold transition hover:border-copper/60 has-[:checked]:border-copper/70 has-[:checked]:bg-copper/10">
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
      )}

      {tab === "deposit" && (
        <>
          <section className={`${premiumPanel} p-5 sm:p-7`} aria-labelledby="room-deposit-title">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-copper/30 bg-copper/10 text-copper">
                  <BadgePercent size={21} />
                </span>
                <div className="min-w-0">
                  <h2
                    id="room-deposit-title"
                    className="font-display text-[1.35rem] font-semibold leading-tight"
                  >
                    {bc("bk.rate.roomDeposit")}
                  </h2>
                  <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
                    {bc("adm.rates.roomDepositHint")}
                  </p>
                </div>
              </div>
              <span className={premiumChip}>
                <BedDouble size={14} className="text-copper" />
                <bdi className="tabular-nums">{formatNumber(lang, visibleCategories.length)}</bdi>
                {bc("adm.inv.categories")}
              </span>
            </div>
            <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visibleCategories.map((c) => {
                const examplePlan = data.ratePlans
                  .filter((p) => p.categoryId === c.id && p.active && !p.archived)
                  .sort((a, b) => planHeadlineMinor(a) - planHeadlineMinor(b))[0];
                const pct = c.depositPercent ?? 0;
                return (
                  <article
                    key={c.id}
                    className="relative flex min-w-0 flex-col rounded-2xl border border-border bg-background p-5 transition hover:border-copper/50"
                  >
                    <span
                      aria-hidden
                      className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-copper/70"
                    />
                    <div className="flex items-start justify-between gap-3">
                      <p className={premiumEyebrow}>{bc("adm.inv.category")}</p>
                      {c.isTest && (
                        <span className="shrink-0 rounded-full border border-copper/40 bg-copper/10 px-2.5 py-1 text-[11px] font-extrabold text-copper">
                          {dc("testDataBadge")}
                        </span>
                      )}
                    </div>
                    <h3 className="mt-2 truncate font-display text-[1.4rem] font-semibold leading-tight">
                      <bdi>{pickAdminName(c.name, lang) || dc("unnamedRoom")}</bdi>
                    </h3>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] font-semibold text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <BedDouble size={14} className="text-copper" />
                        <bdi className="tabular-nums">
                          {formatNumber(lang, roomsInCategory(c.id))}
                        </bdi>
                        {bc("adm.inv.rooms")}
                      </span>
                      {examplePlan && (
                        <span className="inline-flex items-baseline gap-1">
                          <bdi className="font-extrabold tabular-nums text-foreground">
                            {price(planHeadlineMinor(examplePlan))}
                          </bdi>
                          <span>
                            /{" "}
                            {bc(
                              examplePlan.pricingMode === "per_person"
                                ? "bk.results.perPersonPerNight"
                                : "bk.results.perNight",
                            )}
                          </span>
                        </span>
                      )}
                    </div>
                    <div className="my-5 border-t border-border/80" />
                    <label className="block">
                      {/* prettier-ignore */}
                      <span className={premiumFieldLabel}>{pickAdminName(c.name, lang) || dc("unnamedRoom")} · {bc("bk.rate.roomDeposit")} %</span>
                      <span className="relative mt-2 block">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step="0.01"
                          inputMode="decimal"
                          dir="ltr"
                          disabled={busy}
                          className={
                            premiumInput +
                            " min-h-14 pe-14 text-left text-2xl font-extrabold tabular-nums"
                          }
                          defaultValue={c.depositPercent ?? 0}
                          key={`${c.id}-${c.depositPercent ?? 0}`}
                          aria-label={`${bc("bk.rate.roomDeposit")}: ${pickAdminName(c.name, lang)}`}
                          onBlur={(e) => {
                            const value = Number(e.target.value);
                            if (value !== (c.depositPercent ?? 0))
                              void saveRoomDeposit(c.id, value);
                          }}
                        />
                        <span
                          aria-hidden
                          className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-lg font-extrabold text-copper"
                        >
                          %
                        </span>
                      </span>
                    </label>
                    <div
                      aria-hidden
                      className="mt-3.5 h-1.5 overflow-hidden rounded-full bg-secondary"
                    >
                      <div
                        className="h-full rounded-full bg-copper transition-[width] duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                      />
                    </div>
                    <div
                      aria-hidden
                      dir="ltr"
                      className="mt-1.5 flex justify-between text-[11px] font-bold tabular-nums text-muted-foreground"
                    >
                      <span>0%</span>
                      <span>100%</span>
                    </div>
                    <p
                      className={
                        premiumWell +
                        " mt-5 text-[13px] font-semibold leading-6 text-muted-foreground"
                      }
                    >
                      {dc("depositExample")
                        .replace("{percent}", formatNumber(lang, pct))
                        .replace(
                          "{price}",
                          price(examplePlan ? planHeadlineMinor(examplePlan) : 10000),
                        )
                        .replace(
                          "{amount}",
                          price(
                            Math.round(
                              ((examplePlan ? planHeadlineMinor(examplePlan) : 10000) * pct) / 100,
                            ),
                          ),
                        )}
                    </p>
                  </article>
                );
              })}
              {visibleCategories.length === 0 && (
                <div className="grid place-items-center rounded-2xl border border-dashed border-border bg-background px-5 py-12 text-center md:col-span-2 xl:col-span-3">
                  <span className="grid size-12 place-items-center rounded-full border border-copper/30 bg-copper/10 text-copper">
                    <SearchX size={24} />
                  </span>
                  <p className="mt-3.5 text-sm font-extrabold text-foreground">
                    {dc("noRatePlansMatch")}
                  </p>
                </div>
              )}
            </div>
          </section>

          <section className={`${premiumPanel} p-5 sm:p-7`} aria-labelledby="plan-payment-title">
            <div className="flex min-w-0 items-start gap-3.5">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-copper/30 bg-copper/10 text-copper">
                <WalletCards size={21} />
              </span>
              <div className="min-w-0">
                <h2
                  id="plan-payment-title"
                  className="font-display text-[1.35rem] font-semibold leading-tight"
                >
                  {bc("adm.rates.payment")}
                </h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  {bc("bk.rate.title")} · USD
                </p>
              </div>
            </div>
            <ul className="mt-6 divide-y divide-border/80 overflow-hidden rounded-2xl border border-border">
              {visiblePlans.map((p) => {
                const c = data.categories.find((x) => x.id === p.categoryId);
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 bg-background px-4 py-3.5 sm:px-5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold text-foreground">
                        <bdi>{planName(p)}</bdi>
                      </p>
                      <p className={premiumEyebrow + " mt-0.5"}>
                        <bdi>{c ? pickAdminName(c.name, lang) : "—"}</bdi>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={premiumChip}>
                        <WalletCards size={14} className="text-copper" />
                        {bc(
                          p.payment === "pay_at_property"
                            ? "bk.rate.payAtProperty"
                            : p.payment === "deposit"
                              ? "bk.rate.deposit"
                              : "bk.rate.fullPrepay",
                        )}
                        {p.payment === "deposit" && (
                          <bdi className="tabular-nums">
                            {formatNumber(
                              lang,
                              c ? effectiveDepositPercent(c, p) : p.depositPercent,
                            )}
                            %
                          </bdi>
                        )}
                      </span>
                      <Button
                        variant="ghost"
                        aria-label={`${dc("editRatePlan")}: ${planName(p)}`}
                        className={premiumOutline}
                        onClick={() => setEdit(p)}
                      >
                        <Pencil size={16} /> {dc("editRatePlan")}
                      </Button>
                    </div>
                  </li>
                );
              })}
              {visiblePlans.length === 0 && (
                <li className="bg-background px-5 py-10 text-center text-sm font-extrabold text-foreground">
                  {dc("noRatePlansMatch")}
                </li>
              )}
            </ul>
          </section>
        </>
      )}

      {tab === "plans" && (
        <>
          <section className={`${premiumPanel} p-5 sm:p-7`} aria-labelledby="rate-plans-title">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex min-w-0 items-start gap-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-copper/30 bg-copper/10 text-copper">
                  <Layers size={21} />
                </span>
                <div className="min-w-0">
                  <h2
                    id="rate-plans-title"
                    className="font-display text-[1.35rem] font-semibold leading-tight"
                  >
                    {bc("bk.rate.title")}
                  </h2>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">
                    {bc("adm.rates.title")} · USD
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className={premiumChip}>
                  <CircleDollarSign size={14} className="text-copper" />
                  <bdi className="tabular-nums">{formatNumber(lang, visiblePlans.length)}</bdi>
                </span>
                <span className={premiumChip + " border-emerald-500/40 bg-emerald-500/10"}>
                  <span aria-hidden className="size-2 rounded-full bg-emerald-500" />
                  <bdi className="tabular-nums">
                    {formatNumber(lang, visiblePlans.filter((p) => p.active).length)}
                  </bdi>
                  {dc("activeNow")}
                </span>
              </div>
            </div>
            <ul className="mt-6 grid gap-4 xl:grid-cols-2">
              {visiblePlans.map((p) => {
                const c = data.categories.find((x) => x.id === p.categoryId);
                return (
                  <li
                    key={p.id}
                    className={`flex min-w-0 flex-col rounded-2xl border bg-background p-5 transition hover:border-copper/50 sm:p-6 ${
                      p.archived ? "border-dashed border-border" : "border-border"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className={premiumEyebrow}>
                          <bdi>{c ? pickAdminName(c.name, lang) : "—"}</bdi>
                        </p>
                        <h3 className="mt-1.5 truncate text-[1.35rem] font-extrabold leading-tight text-foreground">
                          <bdi>{pickAdminName(p.name, lang)}</bdi>
                        </h3>
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <span
                            className={
                              premiumChip +
                              (p.active
                                ? " border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                : "")
                            }
                          >
                            <span
                              aria-hidden
                              className={`size-2 rounded-full ${p.active ? "bg-emerald-500" : "bg-muted-foreground"}`}
                            />
                            {dc(p.active ? "activeNow" : "galleryCategoryInactive")}
                          </span>
                          {p.isTest && (
                            <span className="inline-flex rounded-full border border-copper/40 bg-copper/10 px-2.5 py-1.5 text-xs font-extrabold text-copper">
                              {dc("testDataBadge")}
                            </span>
                          )}
                          {p.archived && (
                            <span className={premiumChip}>
                              <Archive size={13} className="text-copper" />
                              {dc("archivedRatePlans")}
                            </span>
                          )}
                        </div>
                      </div>
                      <details className="relative shrink-0">
                        <summary
                          aria-label={`${dc("actions")}: ${planName(p)}`}
                          className="flex size-11 cursor-pointer list-none items-center justify-center rounded-full border border-border bg-background text-foreground transition hover:border-copper/60 hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-copper/20 [&::-webkit-details-marker]:hidden"
                        >
                          <MoreHorizontal size={18} />
                        </summary>
                        <div className="absolute end-0 z-20 mt-2 flex min-w-52 flex-col gap-1.5 rounded-2xl border border-border bg-popover p-2">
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
                    <div className="mt-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-y border-border/80 py-4">
                      <p className="flex items-baseline gap-2">
                        <bdi className="text-[2rem] font-extrabold leading-none tabular-nums text-foreground">
                          {price(planHeadlineMinor(p))}
                        </bdi>
                        <span className="text-sm font-semibold text-muted-foreground">
                          /{" "}
                          {bc(
                            p.pricingMode === "per_person"
                              ? "bk.results.perPersonPerNight"
                              : "bk.results.perNight",
                          )}
                        </span>
                      </p>
                      <p className="inline-flex items-center gap-1.5 text-[13px] font-bold text-muted-foreground">
                        <Moon size={14} className="text-copper" />
                        <bdi className="tabular-nums text-foreground">
                          {formatNumber(lang, p.minNights ?? 1)}
                        </bdi>
                        <span aria-hidden className="inline-block rtl:rotate-180">
                          →
                        </span>
                        <bdi className="tabular-nums text-foreground">
                          {formatNumber(lang, p.maxNights ?? 60)}
                        </bdi>
                      </p>
                    </div>
                    {Object.entries(p.occupancyRates ?? {}).some(([, rate]) => (rate ?? 0) > 0) && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {Object.entries(p.occupancyRates ?? {})
                          .filter(([, rate]) => (rate ?? 0) > 0)
                          .map(([guests, rate]) => (
                            <span key={guests} className={premiumChip}>
                              <bdi className="tabular-nums">
                                {formatNumber(lang, Number(guests))}
                              </bdi>
                              {" · "}
                              <bdi className="tabular-nums">{price(rate ?? 0)}</bdi>
                            </span>
                          ))}
                      </div>
                    )}
                    <dl className="mt-4 grid grid-cols-2 gap-2.5">
                      <div className={premiumTile}>
                        <dt className={premiumEyebrow}>{bc("adm.rates.payment")}</dt>
                        <dd className="mt-1.5 flex items-center gap-1.5 text-sm font-extrabold leading-5 text-foreground">
                          <WalletCards size={15} className="shrink-0 text-copper" />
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
                                  {formatNumber(
                                    lang,
                                    c ? effectiveDepositPercent(c, p) : p.depositPercent,
                                  )}
                                  %
                                </bdi>
                              </>
                            ) : null}
                          </span>
                        </dd>
                      </div>
                      <div className={premiumTile}>
                        <dt className={premiumEyebrow}>{bc("adm.rates.cancellation")}</dt>
                        <dd className="mt-1.5 flex items-center gap-1.5 text-sm font-extrabold leading-5 text-foreground">
                          <ShieldCheck size={15} className="shrink-0 text-copper" />
                          {bc(
                            p.cancellation === "flexible"
                              ? "bk.rate.flexible"
                              : "bk.rate.nonRefundable",
                          )}
                        </dd>
                      </div>
                      <div className={premiumTile}>
                        <dt className={premiumEyebrow}>{o("minNights")}</dt>
                        <dd className="mt-1.5 text-base font-extrabold tabular-nums text-foreground">
                          <bdi>{formatNumber(lang, p.minNights ?? 1)}</bdi>
                        </dd>
                      </div>
                      <div className={premiumTile}>
                        <dt className={premiumEyebrow}>{o("maxNights")}</dt>
                        <dd className="mt-1.5 text-base font-extrabold tabular-nums text-foreground">
                          <bdi>{formatNumber(lang, p.maxNights ?? 60)}</bdi>
                        </dd>
                      </div>
                    </dl>
                    {(p.seasonalRates ?? []).length > 0 && (
                      <div className="mt-4">
                        <p className={premiumEyebrow + " flex items-center gap-1.5"}>
                          <CalendarRange size={13} className="text-copper" />
                          {o("seasons")}
                          <bdi className="tabular-nums">
                            {formatNumber(lang, (p.seasonalRates ?? []).length)}
                          </bdi>
                        </p>
                        <ul className="mt-2 divide-y divide-border/80 overflow-hidden rounded-xl border border-border/80">
                          {(p.seasonalRates ?? []).map((x) => (
                            <li
                              key={x.start}
                              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-secondary/25 px-3.5 py-2.5 text-xs font-semibold text-muted-foreground"
                            >
                              <span className="inline-flex items-center gap-2">
                                <span aria-hidden className="size-1.5 rounded-full bg-copper" />
                                <bdi className="tabular-nums">{formatDate(x.start, lang)}</bdi>
                                <span aria-hidden className="inline-block rtl:rotate-180">
                                  →
                                </span>
                                <bdi className="tabular-nums">{formatDate(x.end, lang)}</bdi>
                              </span>
                              <bdi className="text-[13px] font-extrabold tabular-nums text-foreground">
                                {price(x.nightlyRateMinor)}
                              </bdi>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            {visiblePlans.length === 0 && (
              <div className="mt-6 grid place-items-center rounded-2xl border border-dashed border-border bg-background px-5 py-14 text-center">
                <span className="grid size-14 place-items-center rounded-full border border-copper/30 bg-copper/10 text-copper">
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
                      pricingMode: "room",
                      perPersonRateMinor: 0,
                      occupancyRates: {},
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
        </>
      )}

      {tab === "tax" && (
        <section className={`${premiumPanel} p-5 sm:p-6`} aria-label={bc("adm.rates.settings")}>
          <div className="flex min-h-11 items-center gap-3 px-1 font-display text-xl font-semibold">
            <span className="grid size-11 place-items-center rounded-2xl bg-copper/10 text-copper">
              <Settings2 size={21} />
            </span>
            {bc("adm.rates.settings")}
          </div>
          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            <section className={premiumSection} aria-label={ui("Payments")}>
              <h3 className="flex items-center gap-2.5 text-[15px] font-extrabold text-foreground">
                <span className="grid size-9 place-items-center rounded-lg border border-copper/30 bg-copper/10 text-copper">
                  <ReceiptText size={17} />
                </span>
                {ui("Payments")}
                <span className="ms-auto text-xs font-extrabold tabular-nums text-muted-foreground">
                  USD
                </span>
              </h3>
              <div className="mt-5 space-y-5">
                <label className="block">
                  <span className={premiumFieldLabel}>{bc("adm.rates.tax")}</span>
                  <span className="relative mt-2 block">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.01"
                      inputMode="decimal"
                      dir="ltr"
                      className={
                        premiumInput + " pe-11 text-left text-base font-extrabold tabular-nums"
                      }
                      value={s.taxPercent}
                      onChange={(e) => setS({ ...s, taxPercent: Number(e.target.value) })}
                      aria-invalid={settingsErrors["taxPercent"] ? true : undefined}
                      aria-describedby={
                        settingsErrors["taxPercent"] ? "rates-tax-error" : undefined
                      }
                    />
                    <Percent
                      size={16}
                      aria-hidden
                      className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-copper"
                    />
                  </span>
                  <FieldError id="rates-tax-error" message={settingsErrors["taxPercent"]} />
                </label>
                <label className="block">
                  <span className={premiumFieldLabel}>{bc("adm.rates.fee")}</span>
                  <span className="relative mt-2 block">
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      dir="ltr"
                      className={
                        premiumInput + " pe-14 text-left text-base font-extrabold tabular-nums"
                      }
                      value={s.serviceFeeMinor / 100}
                      onChange={(e) =>
                        setS({ ...s, serviceFeeMinor: Math.round(Number(e.target.value) * 100) })
                      }
                      aria-invalid={settingsErrors["serviceFeeMinor"] ? true : undefined}
                      aria-describedby={
                        settingsErrors["serviceFeeMinor"] ? "rates-fee-error" : undefined
                      }
                    />
                    <span
                      aria-hidden
                      className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-extrabold text-copper"
                    >
                      USD
                    </span>
                  </span>
                  <FieldError id="rates-fee-error" message={settingsErrors["serviceFeeMinor"]} />
                </label>
              </div>
            </section>
            <section
              className={premiumSection}
              aria-label={`${ui("Check-in")} · ${ui("Check-out")}`}
            >
              <h3 className="flex items-center gap-2.5 text-[15px] font-extrabold text-foreground">
                <span className="grid size-9 place-items-center rounded-lg border border-copper/30 bg-copper/10 text-copper">
                  <Clock3 size={17} />
                </span>
                {ui("Check-in")} · {ui("Check-out")}
              </h3>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <label className="block">
                  <span className={premiumFieldLabel}>{ui("Check-in")}</span>
                  <input
                    type="time"
                    lang="ar-EG"
                    dir="ltr"
                    className={
                      premiumInput + " mt-2 text-left text-base font-extrabold tabular-nums"
                    }
                    value={s.checkInTime}
                    onChange={(e) => setS({ ...s, checkInTime: e.target.value })}
                    aria-invalid={settingsErrors["checkInTime"] ? true : undefined}
                    aria-describedby={
                      settingsErrors["checkInTime"] ? "rates-checkin-error" : undefined
                    }
                  />
                  <FieldError id="rates-checkin-error" message={settingsErrors["checkInTime"]} />
                </label>
                <label className="block">
                  <span className={premiumFieldLabel}>{ui("Check-out")}</span>
                  <input
                    type="time"
                    lang="ar-EG"
                    dir="ltr"
                    className={
                      premiumInput + " mt-2 text-left text-base font-extrabold tabular-nums"
                    }
                    value={s.checkOutTime}
                    onChange={(e) => setS({ ...s, checkOutTime: e.target.value })}
                    aria-invalid={settingsErrors["checkOutTime"] ? true : undefined}
                    aria-describedby={
                      settingsErrors["checkOutTime"] ? "rates-checkout-error" : undefined
                    }
                  />
                  <FieldError id="rates-checkout-error" message={settingsErrors["checkOutTime"]} />
                </label>
              </div>
              <div className="mt-5 space-y-5 border-t border-border/80 pt-5">
                <label className="block">
                  <span className={premiumFieldLabel}>{bc("adm.rates.hold")}</span>
                  <input
                    type="number"
                    min={1}
                    max={1440}
                    dir="ltr"
                    className={
                      premiumInput + " mt-2 text-left text-base font-extrabold tabular-nums"
                    }
                    value={s.holdMinutes}
                    onChange={(e) => setS({ ...s, holdMinutes: Number(e.target.value) })}
                    aria-invalid={settingsErrors["holdMinutes"] ? true : undefined}
                    aria-describedby={
                      settingsErrors["holdMinutes"] ? "rates-hold-error" : undefined
                    }
                  />
                  <FieldError id="rates-hold-error" message={settingsErrors["holdMinutes"]} />
                </label>
                <label className="block">
                  <span className={premiumFieldLabel}>{bc("adm.rates.offlineHold")}</span>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    dir="ltr"
                    className={
                      premiumInput + " mt-2 text-left text-base font-extrabold tabular-nums"
                    }
                    value={s.offlinePendingHoldHours}
                    onChange={(e) =>
                      setS({ ...s, offlinePendingHoldHours: Number(e.target.value) })
                    }
                    aria-invalid={settingsErrors["offlinePendingHoldHours"] ? true : undefined}
                    aria-describedby={
                      settingsErrors["offlinePendingHoldHours"]
                        ? "rates-offline-hold-error"
                        : undefined
                    }
                  />
                  <FieldError
                    id="rates-offline-hold-error"
                    message={settingsErrors["offlinePendingHoldHours"]}
                  />
                </label>
              </div>
            </section>
            <section className={premiumSection} aria-label={`${ui("Phone")} · ${ui("Email")}`}>
              <h3 className="flex items-center gap-2.5 text-[15px] font-extrabold text-foreground">
                <span className="grid size-9 place-items-center rounded-lg border border-copper/30 bg-copper/10 text-copper">
                  <Phone size={17} />
                </span>
                {ui("Phone")} · {ui("Email")}
              </h3>
              <div className="mt-5 space-y-5">
                <label className="block">
                  <span className={premiumFieldLabel}>{ui("Phone")}</span>
                  <span className="relative mt-2 block">
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="off"
                      maxLength={40}
                      dir="ltr"
                      className={premiumInput + " ps-11 text-left tabular-nums"}
                      value={s.contactPhone}
                      onChange={(e) => setS({ ...s, contactPhone: e.target.value })}
                      aria-invalid={settingsErrors["contactPhone"] ? true : undefined}
                      aria-describedby={
                        settingsErrors["contactPhone"] ? "rates-phone-error" : undefined
                      }
                    />
                    <Phone
                      size={16}
                      aria-hidden
                      className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-copper"
                    />
                  </span>
                  <FieldError id="rates-phone-error" message={settingsErrors["contactPhone"]} />
                </label>
                <label className="block">
                  <span className={premiumFieldLabel}>{ui("Email")}</span>
                  <span className="relative mt-2 block">
                    <input
                      type="email"
                      autoComplete="off"
                      maxLength={254}
                      dir="ltr"
                      className={premiumInput + " ps-11 text-left"}
                      value={s.contactEmail}
                      onChange={(e) => setS({ ...s, contactEmail: e.target.value })}
                      aria-invalid={settingsErrors["contactEmail"] ? true : undefined}
                      aria-describedby={
                        settingsErrors["contactEmail"] ? "rates-email-error" : undefined
                      }
                    />
                    <Mail
                      size={16}
                      aria-hidden
                      className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-copper"
                    />
                  </span>
                  <FieldError id="rates-email-error" message={settingsErrors["contactEmail"]} />
                </label>
              </div>
            </section>
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={premiumChip}>
                <Clock3 size={13} className="text-copper" />
                <bdi dir="ltr" className="tabular-nums">
                  {s.checkInTime}
                </bdi>
                <span aria-hidden className="inline-block rtl:rotate-180">
                  →
                </span>
                <bdi dir="ltr" className="tabular-nums">
                  {s.checkOutTime}
                </bdi>
              </span>
              <span className={premiumChip}>
                <Percent size={13} className="text-copper" />
                <bdi className="tabular-nums">{formatNumber(lang, s.taxPercent)}%</bdi>
              </span>
              <span className={premiumChip}>
                <CircleDollarSign size={13} className="text-copper" />
                <bdi className="tabular-nums">{price(s.serviceFeeMinor)}</bdi>
              </span>
              {settingsDirty && <span aria-hidden className="size-2 rounded-full bg-copper" />}
            </div>
            <Button
              variant="ghost"
              className={premiumPrimary + " min-w-36"}
              disabled={busy || !settingsDirty}
              onClick={() => void saveSettings()}
            >
              <Check size={16} />
              {ui("Save")}
            </Button>
          </div>
        </section>
      )}

      {tab === "cancellation" && (
        <section className={`${premiumPanel} p-5 sm:p-7`} aria-labelledby="cancellation-title">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3.5">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-copper/30 bg-copper/10 text-copper">
                <ShieldCheck size={21} />
              </span>
              <div className="min-w-0">
                <h2
                  id="cancellation-title"
                  className="font-display text-[1.35rem] font-semibold leading-tight"
                >
                  {ar ? "سياسة الإلغاء" : "Cancellation policy"}
                </h2>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  {bc("bk.rate.title")}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className={premiumChip + " border-emerald-500/40 bg-emerald-500/10"}>
                <bdi className="tabular-nums">
                  {formatNumber(
                    lang,
                    visiblePlans.filter((p) => p.cancellation === "flexible").length,
                  )}
                </bdi>
                {bc("bk.rate.flexible")}
              </span>
              <span className={premiumChip}>
                <bdi className="tabular-nums">
                  {formatNumber(
                    lang,
                    visiblePlans.filter((p) => p.cancellation !== "flexible").length,
                  )}
                </bdi>
                {bc("bk.rate.nonRefundable")}
              </span>
            </div>
          </div>
          <ul className="mt-6 divide-y divide-border/80 overflow-hidden rounded-2xl border border-border">
            {visiblePlans.map((p) => {
              const c = data.categories.find((x) => x.id === p.categoryId);
              return (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 bg-background px-4 py-3.5 sm:px-5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-foreground">
                      <bdi>{planName(p)}</bdi>
                    </p>
                    <p className={premiumEyebrow + " mt-0.5"}>
                      <bdi>{c ? pickAdminName(c.name, lang) : "—"}</bdi>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={
                        premiumChip +
                        (p.cancellation === "flexible"
                          ? " border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          : "")
                      }
                    >
                      <ShieldCheck size={14} className="text-copper" />
                      {bc(
                        p.cancellation === "flexible"
                          ? "bk.rate.flexible"
                          : "bk.rate.nonRefundable",
                      )}
                    </span>
                    <Button
                      variant="ghost"
                      aria-label={`${dc("editRatePlan")}: ${planName(p)}`}
                      className={premiumOutline}
                      onClick={() => setEdit(p)}
                    >
                      <Pencil size={16} /> {dc("editRatePlan")}
                    </Button>
                  </div>
                </li>
              );
            })}
            {visiblePlans.length === 0 && (
              <li className="bg-background px-5 py-10 text-center text-sm font-extrabold text-foreground">
                {dc("noRatePlansMatch")}
              </li>
            )}
          </ul>
        </section>
      )}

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
  const storedPerPersonUsd = plan.perPersonRateMinor ? String(plan.perPersonRateMinor / 100) : "";
  const initialPerPersonUsd = plan.pricingMode === "per_person" ? storedPerPersonUsd : "";
  const [perPersonUsd, setPerPersonUsd] = useState(initialPerPersonUsd);
  const storedOccupancyUsd = {
    "1": plan.occupancyRates?.["1"] ? String(plan.occupancyRates["1"] / 100) : "",
    "2": plan.occupancyRates?.["2"] ? String(plan.occupancyRates["2"] / 100) : "",
    "3": plan.occupancyRates?.["3"] ? String(plan.occupancyRates["3"] / 100) : "",
  };
  const initialOccupancyUsd =
    plan.pricingMode === "per_person" ? storedOccupancyUsd : { "1": "", "2": "", "3": "" };
  const [occupancyUsd, setOccupancyUsd] = useState(initialOccupancyUsd);
  const [seasons, setSeasons] = useState<
    {
      start: string;
      end: string;
      usd: string;
      perPersonRateMinor?: number | undefined;
      occupancyRates?: SeasonalRate["occupancyRates"];
    }[]
  >(
    (plan.seasonalRates ?? []).map((x) => ({
      start: x.start,
      end: x.end,
      usd: String(x.nightlyRateMinor / 100),
      perPersonRateMinor: x.perPersonRateMinor,
      occupancyRates: x.occupancyRates,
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
  const optionalMinor = (value: string) => {
    if (!value.trim()) return 0;
    const result = validateRatePriceInput(value);
    return result.ok ? result.minor : Number.NaN;
  };
  const perPersonRateMinor = optionalMinor(perPersonUsd);
  const occupancyRates = {
    ...(optionalMinor(occupancyUsd["1"]) > 0 ? { "1": optionalMinor(occupancyUsd["1"]) } : {}),
    ...(optionalMinor(occupancyUsd["2"]) > 0 ? { "2": optionalMinor(occupancyUsd["2"]) } : {}),
    ...(optionalMinor(occupancyUsd["3"]) > 0 ? { "3": optionalMinor(occupancyUsd["3"]) } : {}),
  };
  const selectedCategory = data.categories.find((c) => c.id === p.categoryId);
  const occupancyOptions = selectedCategory
    ? Array.from(
        { length: selectedCategory.maxOccupancy - minOccupancyFor(selectedCategory) + 1 },
        (_, i) => minOccupancyFor(selectedCategory) + i,
      )
    : [1, 2, 3];
  const min = p.minNights ?? 1,
    max = p.maxNights ?? 60;
  const seasonPriceResults = seasons.map((x) => validateRatePriceInput(x.usd));
  const parsedSeasons: SeasonalRate[] = seasons.map((x, i) => {
    const result = seasonPriceResults[i];
    return {
      start: x.start,
      end: x.end,
      nightlyRateMinor: result?.ok ? result.minor : Math.round(Number(x.usd) * 100),
      ...(x.perPersonRateMinor ? { perPersonRateMinor: x.perPersonRateMinor } : {}),
      ...(x.occupancyRates ? { occupancyRates: x.occupancyRates } : {}),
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
    { p, usd, perPersonUsd, occupancyUsd, seasons },
    {
      p: plan,
      usd: initialUsd,
      perPersonUsd: storedPerPersonUsd,
      occupancyUsd: storedOccupancyUsd,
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
    const hasAlternativePrice =
      perPersonRateMinor > 0 || Object.values(occupancyRates).some((rate) => rate > 0);
    if (!priceResult.ok && !(!p.active && base === 0) && !hasAlternativePrice) {
      local["nightlyRateMinor"] = priceErrorMessage(priceResult, false)!;
    }
    if (!Number.isSafeInteger(perPersonRateMinor)) {
      local["perPersonRateMinor"] = priceErrorMessage(validateRatePriceInput(perPersonUsd), false)!;
    }
    if (
      Object.values(occupancyUsd).some((value) => value.trim() && !validateRatePriceInput(value).ok)
    ) {
      local["occupancyRates"] = dc("ratePriceInvalid");
    }
    if (p.active && p.pricingMode === "per_person" && !hasAlternativePrice) {
      local["perPersonRateMinor"] = dc("ratePriceRequired");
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
        nightlyRateMinor: priceResult.ok ? Math.round(base * 100) : 0,
        pricingMode: p.pricingMode ?? "room",
        // Per-room pricing is the whole price: stale per-person and
        // occupancy amounts must not survive the switch and override it.
        perPersonRateMinor: p.pricingMode === "per_person" ? perPersonRateMinor : 0,
        occupancyRates: p.pricingMode === "per_person" ? occupancyRates : {},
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
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" aria-hidden>
          <div className={premiumTile}>
            <p className={premiumEyebrow}>{bc("adm.inv.category")}</p>
            <p className="mt-1.5 truncate text-sm font-extrabold text-foreground">
              <bdi>
                {pickAdminName(
                  data.categories.find((c) => c.id === p.categoryId)?.name ?? emptyL(),
                  lang,
                ) || "—"}
              </bdi>
            </p>
          </div>
          <div className={premiumTile}>
            <p className={premiumEyebrow}>{bc("adm.rates.nightly")}</p>
            <p className="mt-1.5 truncate text-sm font-extrabold tabular-nums text-foreground">
              <bdi>{Number.isFinite(base) && base > 0 ? price(Math.round(base * 100)) : "—"}</bdi>
            </p>
          </div>
          <div className={premiumTile}>
            <p className={premiumEyebrow}>
              {o("minNights")} · {o("maxNights")}
            </p>
            <p className="mt-1.5 text-sm font-extrabold tabular-nums text-foreground">
              <bdi>
                {formatNumber(lang, min)} → {formatNumber(lang, max)}
              </bdi>
            </p>
          </div>
          <div className={premiumTile}>
            <p className={premiumEyebrow}>{bc("adm.rates.payment")}</p>
            <p className="mt-1.5 truncate text-sm font-extrabold text-foreground">
              {bc(
                p.payment === "pay_at_property"
                  ? "bk.rate.payAtProperty"
                  : p.payment === "deposit"
                    ? "bk.rate.deposit"
                    : "bk.rate.fullPrepay",
              )}
            </p>
          </div>
        </div>

        <section className={premiumSection}>
          <h3 className="flex items-center gap-2.5 text-[15px] font-extrabold text-foreground">
            <span className="grid size-9 place-items-center rounded-lg border border-copper/30 bg-copper/10 text-copper">
              <Layers size={17} />
            </span>
            {bc("adm.rates.name")}
          </h3>
          <div className="mt-4 space-y-4">
            <LocalizedField
              maxLength={60}
              label={bc("adm.rates.name")}
              value={p.name}
              error={nameErrorPath ? errors[nameErrorPath] : undefined}
              errorLang={nameErrorPath?.split(".")[1] as never}
              onChange={(v) => setP({ ...p, name: v })}
            />
            <label className="block">
              <span className={premiumFieldLabel}>{bc("adm.inv.category")}</span>
              <span className="relative mt-2 block">
                <select
                  className={premiumInput + " appearance-none pe-11"}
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
                <ChevronDown
                  size={17}
                  aria-hidden
                  className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-copper"
                />
              </span>
              <FieldError id="plan-category-error" message={errors["categoryId"]} />
            </label>
          </div>
        </section>

        <section className={premiumSection}>
          <h3 className="flex items-center gap-2.5 text-[15px] font-extrabold text-foreground">
            <span className="grid size-9 place-items-center rounded-lg border border-copper/30 bg-copper/10 text-copper">
              <CircleDollarSign size={17} />
            </span>
            {bc("adm.rates.nightly")}
            <span className="ms-auto text-xs font-extrabold tabular-nums text-muted-foreground">
              USD
            </span>
          </h3>
          <label className="mt-4 block">
            <span className={premiumFieldLabel}>{bc("adm.rates.nightly")}</span>
            <span className="relative mt-2 block">
              <input
                type="number"
                min={0.01}
                max={100000}
                step="0.01"
                inputMode="decimal"
                required
                dir="ltr"
                className={
                  premiumInput + " min-h-14 pe-14 text-left text-xl font-extrabold tabular-nums"
                }
                value={usd}
                onChange={(e) => {
                  setUsd(e.target.value);
                  setConfirmHighRate(false);
                }}
                onBlur={() => setPriceTouched(true)}
                aria-invalid={displayedPriceError ? true : undefined}
                aria-describedby={displayedPriceError ? "plan-nightly-error" : undefined}
              />
              <span
                aria-hidden
                className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-extrabold text-copper"
              >
                USD
              </span>
            </span>
            <FieldError id="plan-nightly-error" message={displayedPriceError} />
          </label>
          <div className="mt-4 grid gap-3 border-t border-border/80 pt-4 sm:grid-cols-2">
            <label className="block">
              <span className={premiumFieldLabel}>{bc("adm.rates.pricingMode")}</span>
              <span className="relative mt-2 block">
                <select
                  className={premiumInput + " appearance-none pe-11"}
                  value={p.pricingMode ?? "room"}
                  onChange={(e) => {
                    const pricingMode = e.target.value as NonNullable<RatePlan["pricingMode"]>;
                    setP({ ...p, pricingMode });
                    if (pricingMode === "room") {
                      setPerPersonUsd("");
                      setOccupancyUsd({ "1": "", "2": "", "3": "" });
                    }
                  }}
                >
                  <option value="room">{bc("adm.rates.roomPricing")}</option>
                  <option value="per_person">{bc("adm.rates.perPersonPricing")}</option>
                </select>
                <ChevronDown
                  size={17}
                  aria-hidden
                  className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-copper"
                />
              </span>
            </label>
            <label className="block">
              <span className={premiumFieldLabel}>{bc("adm.rates.perPersonNightly")}</span>
              <span className="relative mt-2 block">
                <input
                  type="number"
                  min={0}
                  max={100000}
                  step="0.01"
                  inputMode="decimal"
                  dir="ltr"
                  className={
                    premiumInput + " pe-14 text-left text-base font-extrabold tabular-nums"
                  }
                  value={perPersonUsd}
                  onChange={(e) => {
                    setPerPersonUsd(e.target.value);
                    setConfirmHighRate(false);
                  }}
                  aria-invalid={errors["perPersonRateMinor"] ? true : undefined}
                  aria-describedby={
                    errors["perPersonRateMinor"] ? "plan-per-person-error" : undefined
                  }
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-extrabold text-copper"
                >
                  USD
                </span>
              </span>
              <FieldError id="plan-per-person-error" message={errors["perPersonRateMinor"]} />
            </label>
          </div>
          <div className="mt-4 border-t border-border/80 pt-4">
            <p className={premiumFieldLabel}>{bc("adm.rates.occupancyPrices")}</p>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              {occupancyOptions.map((guests) => {
                const key = String(guests) as "1" | "2" | "3";
                return (
                  <label key={key} className="block">
                    <span className={premiumFieldLabel}>
                      <bdi className="tabular-nums">{formatNumber(lang, guests)}</bdi>{" "}
                      {bc("bk.search.guests")}
                    </span>
                    <span className="relative mt-2 block">
                      <input
                        type="number"
                        min={0}
                        max={100000}
                        step="0.01"
                        inputMode="decimal"
                        dir="ltr"
                        className={
                          premiumInput + " pe-14 text-left text-base font-extrabold tabular-nums"
                        }
                        value={occupancyUsd[key]}
                        onChange={(e) => {
                          setOccupancyUsd({ ...occupancyUsd, [key]: e.target.value });
                          setConfirmHighRate(false);
                        }}
                      />
                      <span
                        aria-hidden
                        className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-extrabold text-copper"
                      >
                        USD
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            <FieldError id="plan-occupancy-error" message={errors["occupancyRates"]} />
          </div>
          <div className="mt-4 grid gap-3 border-t border-border/80 pt-4 sm:grid-cols-2">
            <label className="block">
              <span className={premiumFieldLabel + " flex items-center gap-1.5"}>
                <Moon size={14} className="text-copper" />
                {o("minNights")}
              </span>
              <input
                type="number"
                min={1}
                max={60}
                dir="ltr"
                className={premiumInput + " mt-2 text-left text-base font-extrabold tabular-nums"}
                value={min}
                onChange={(e) => setP({ ...p, minNights: Number(e.target.value) })}
                aria-invalid={errors["minNights"] ? true : undefined}
                aria-describedby={errors["minNights"] ? "plan-min-error" : undefined}
              />
              <FieldError id="plan-min-error" message={errors["minNights"]} />
            </label>
            <label className="block">
              <span className={premiumFieldLabel + " flex items-center gap-1.5"}>
                <Moon size={14} className="text-copper" />
                {o("maxNights")}
              </span>
              <input
                type="number"
                min={1}
                max={60}
                dir="ltr"
                className={premiumInput + " mt-2 text-left text-base font-extrabold tabular-nums"}
                value={max}
                onChange={(e) => setP({ ...p, maxNights: Number(e.target.value) })}
                aria-invalid={errors["maxNights"] ? true : undefined}
                aria-describedby={errors["maxNights"] ? "plan-max-error" : undefined}
              />
              <FieldError id="plan-max-error" message={errors["maxNights"]} />
            </label>
          </div>
        </section>

        <section
          className={premiumSection}
          aria-label={`${bc("adm.rates.cancellation")} · ${bc("adm.rates.payment")}`}
        >
          <h3 className="flex items-center gap-2.5 text-[15px] font-extrabold text-foreground">
            <span className="grid size-9 place-items-center rounded-lg border border-copper/30 bg-copper/10 text-copper">
              <ShieldCheck size={17} />
            </span>
            {bc("adm.rates.cancellation")} · {bc("adm.rates.payment")}
          </h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={premiumFieldLabel}>{bc("adm.rates.cancellation")}</span>
              <span className="relative mt-2 block">
                <select
                  className={premiumInput + " appearance-none pe-11"}
                  value={p.cancellation}
                  onChange={(e) =>
                    setP({ ...p, cancellation: e.target.value as RatePlan["cancellation"] })
                  }
                >
                  <option value="flexible">{bc("bk.rate.flexible")}</option>
                  <option value="non_refundable">{bc("bk.rate.nonRefundable")}</option>
                </select>
                <ChevronDown
                  size={17}
                  aria-hidden
                  className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-copper"
                />
              </span>
            </label>
            <label className="block">
              <span className={premiumFieldLabel}>{bc("adm.rates.payment")}</span>
              <span className="relative mt-2 block">
                <select
                  className={premiumInput + " appearance-none pe-11"}
                  value={p.payment}
                  onChange={(e) => setP({ ...p, payment: e.target.value as RatePlan["payment"] })}
                >
                  <option value="pay_at_property">{bc("bk.rate.payAtProperty")}</option>
                  <option value="deposit">{bc("bk.rate.deposit")}</option>
                  <option value="full_prepay">{bc("bk.rate.fullPrepay")}</option>
                </select>
                <ChevronDown
                  size={17}
                  aria-hidden
                  className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-copper"
                />
              </span>
            </label>
          </div>
          {p.payment === "deposit" && (
            <div className={premiumWell + " mt-4"}>
              <label className="block">
                <span className={premiumFieldLabel}>{bc("adm.rates.depositPct")}</span>
                <span className="relative mt-2 block">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    inputMode="decimal"
                    dir="ltr"
                    className={
                      premiumInput +
                      " pe-11 text-left text-base font-extrabold tabular-nums disabled:opacity-70"
                    }
                    value={data.categories.find((c) => c.id === p.categoryId)?.depositPercent ?? 0}
                    disabled
                    readOnly
                    aria-invalid={errors["depositPercent"] ? true : undefined}
                    aria-describedby={errors["depositPercent"] ? "plan-deposit-error" : undefined}
                  />
                  <Percent
                    size={16}
                    aria-hidden
                    className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-copper"
                  />
                </span>
              </label>
              <div aria-hidden className="mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-copper transition-[width] duration-300"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.max(
                        0,
                        data.categories.find((c) => c.id === p.categoryId)?.depositPercent ?? 0,
                      ),
                    )}%`,
                  }}
                />
              </div>
              <span className="mt-2.5 flex items-start gap-1.5 text-xs font-semibold leading-5 text-muted-foreground">
                <Info size={14} className="mt-0.5 shrink-0 text-copper" />
                {dc("depositSetInRoomDeposit")}
              </span>
              <FieldError id="plan-deposit-error" message={errors["depositPercent"]} />
            </div>
          )}
          <div className="mt-4 grid gap-3 border-t border-border/80 pt-4 sm:grid-cols-2">
            <label className={premiumToggle}>
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-primary"
                checked={p.active}
                onChange={(e) => setP({ ...p, active: e.target.checked })}
              />
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden
                    className={`size-2 shrink-0 rounded-full ${p.active ? "bg-emerald-500" : "bg-muted-foreground"}`}
                  />
                  {dc(p.active ? "activeNow" : "galleryCategoryInactive")}
                </span>
              </span>
            </label>
            <label className={premiumToggle}>
              <input
                type="checkbox"
                className="mt-0.5 size-4 shrink-0 accent-primary"
                checked={p.isTest ?? false}
                onChange={(e) => setP({ ...p, isTest: e.target.checked })}
              />
              <span className="min-w-0">
                {dc("testDataToggle")}
                <span className="mt-0.5 block text-xs font-medium leading-5 text-muted-foreground">
                  {dc("testDataHint")}
                </span>
              </span>
            </label>
          </div>
        </section>

        <fieldset className={premiumSection}>
          <legend className="px-2 text-[15px] font-extrabold text-foreground">
            <span className="inline-flex items-center gap-2">
              <CalendarRange size={17} className="text-copper" />
              {o("seasons")}
              {seasons.length > 0 && (
                <bdi className="text-xs font-extrabold tabular-nums text-muted-foreground">
                  {formatNumber(lang, seasons.length)}
                </bdi>
              )}
            </span>
          </legend>
          <p className="text-[13px] leading-6 text-muted-foreground">{o("seasonsHint")}</p>
          <div className="mt-4 space-y-3">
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
                  className="rounded-xl border border-border/80 bg-secondary/30 p-3.5 sm:p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-2.5 text-sm font-extrabold text-foreground">
                      <span
                        aria-hidden
                        className="grid size-7 place-items-center rounded-full border border-copper/40 bg-copper/10 text-xs font-extrabold tabular-nums text-copper"
                      >
                        {formatNumber(lang, i + 1)}
                      </span>
                      {o("seasons")}
                    </span>
                    <Button
                      variant="ghost"
                      className={premiumOutline + " min-h-10 px-3.5 py-1.5 text-[13px]"}
                      aria-label={o("remove")}
                      onClick={() => {
                        setConfirmHighRate(false);
                        setSeasons(seasons.filter((_, j) => j !== i));
                      }}
                    >
                      <Trash2 size={15} />
                      {o("remove")}
                    </Button>
                  </div>
                  <div className="mt-3.5 grid gap-3 sm:grid-cols-3">
                    <label className="block">
                      <span className={premiumFieldLabel}>{o("from")}</span>
                      <input
                        type="date"
                        lang="ar-EG"
                        dir="ltr"
                        className={premiumInput + " mt-2 text-left tabular-nums"}
                        value={x.start}
                        onChange={(e) =>
                          setSeasons(
                            seasons.map((y, j) => (j === i ? { ...y, start: e.target.value } : y)),
                          )
                        }
                        onBlur={() => setSeasonDatesTouched(new Set(seasonDatesTouched).add(i))}
                        aria-invalid={seasonDatesError ? true : undefined}
                        aria-describedby={
                          seasonDatesError ? `plan-season-${i}-dates-error` : undefined
                        }
                      />
                    </label>
                    <label className="block">
                      <span className={premiumFieldLabel}>{o("until")}</span>
                      <input
                        type="date"
                        lang="ar-EG"
                        dir="ltr"
                        className={premiumInput + " mt-2 text-left tabular-nums"}
                        value={x.end}
                        min={x.start}
                        onChange={(e) =>
                          setSeasons(
                            seasons.map((y, j) => (j === i ? { ...y, end: e.target.value } : y)),
                          )
                        }
                        onBlur={() => setSeasonDatesTouched(new Set(seasonDatesTouched).add(i))}
                        aria-invalid={seasonDatesError ? true : undefined}
                        aria-describedby={
                          seasonDatesError ? `plan-season-${i}-dates-error` : undefined
                        }
                      />
                    </label>
                    <label className="block">
                      <span className={premiumFieldLabel}>{o("pricePerNight")}</span>
                      <span className="relative mt-2 block">
                        <input
                          type="number"
                          min={0.01}
                          max={100000}
                          step="0.01"
                          inputMode="decimal"
                          dir="ltr"
                          className={premiumInput + " pe-14 text-left font-extrabold tabular-nums"}
                          value={x.usd}
                          onChange={(e) => {
                            setConfirmHighRate(false);
                            setSeasons(
                              seasons.map((y, j) => (j === i ? { ...y, usd: e.target.value } : y)),
                            );
                          }}
                          onBlur={() => setSeasonPriceTouched(new Set(seasonPriceTouched).add(i))}
                          aria-invalid={seasonPriceError ? true : undefined}
                          aria-describedby={
                            seasonPriceError ? `plan-season-${i}-price-error` : undefined
                          }
                        />
                        <span
                          aria-hidden
                          className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-extrabold text-copper"
                        >
                          USD
                        </span>
                      </span>
                      <FieldError id={`plan-season-${i}-price-error`} message={seasonPriceError} />
                    </label>
                  </div>
                  {seasonDatesError && (
                    <div className="mt-2">
                      <FieldError id={`plan-season-${i}-dates-error`} message={seasonDatesError} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <FieldError id="plan-seasons-error" message={errors["seasonalRates"]} />
          <Button
            variant="ghost"
            className={
              premiumOutline +
              " mt-4 w-full justify-center border-dashed hover:border-copper hover:bg-copper/5"
            }
            disabled={seasons.length >= 50}
            onClick={() => {
              setConfirmHighRate(false);
              setSeasons([...seasons, { start: "", end: "", usd: "" }]);
            }}
          >
            <Plus size={16} />
            {o("addSeason")}
          </Button>
        </fieldset>
        {confirmHighRate && isUnusuallyHigh && (
          <p
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-copper/50 bg-copper/10 px-4 py-3.5 text-sm font-semibold leading-6 text-foreground"
          >
            <Info size={17} className="mt-0.5 shrink-0 text-copper" />
            <span>
              {dc("rateTooHighConfirm")
                .replace("{price}", price(Math.round(highestCandidateMinor)))
                .replace("{average}", price(Math.round(averageRateMinor)))}
            </span>
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          <span className="inline-flex items-center gap-2 text-sm font-bold text-muted-foreground">
            {dirty && <span aria-hidden className="size-2 rounded-full bg-copper" />}
            <bdi className="tabular-nums text-foreground">
              {Number.isFinite(base) && base > 0 ? price(Math.round(base * 100)) : "—"}
            </bdi>
            / {bc("bk.results.perNight")}
          </span>
          <Button
            variant="ghost"
            className={premiumPrimary + " min-w-36"}
            disabled={saving || !dirty}
            onClick={() => void submit()}
          >
            <Check size={16} />
            {ui("Save")}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
