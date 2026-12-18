import { brandImageMetadata } from "@/lib/social-metadata";
import { useOpsCopy } from "@/lib/ops-copy";
import { formatDate } from "@/lib/currency";
import { formatNumber } from "@/lib/locales";
import type { SeasonalRate } from "@/lib/booking/types";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { usePriceDisplay } from "@/lib/use-price-display";
import { Pencil, CircleCheck, Circle, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useSyncedForm } from "@/lib/admin-form-sync";
import { useI18n, pick, pickAdminName } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { makeId } from "@/lib/booking/engine";
import { useBc } from "@/lib/booking/copy";
import type { RatePlan } from "@/lib/booking/types";
import {
  Modal,
  LocalizedField,
  emptyL,
  inputCls,
  btnPrimary,
  btnOutline,
  useToast,
  Toast,
} from "@/components/admin/AdminUI";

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
  const { data, update } = useBooking();
  const [edit, setEdit] = useState<RatePlan | null>(null);
  const [s, setS, , markClean] = useSyncedForm(data.settings);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const { msg, show } = useToast();

  const o = useOpsCopy();
  const savePlan = async (p: RatePlan) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const r = await update((d) => ({
      ...d,
      ratePlans: d.ratePlans.some((x) => x.id === p.id)
        ? d.ratePlans.map((x) => (x.id === p.id ? p : x))
        : [...d.ratePlans, p],
    }));
    busyRef.current = false;
    setBusy(false);
    show(r.ok ? o("saved") : o("failedSave"));
    if (r.ok) setEdit(null);
  };

  const saveSettings = async () => {
    if (s.taxPercent < 0 || s.taxPercent > 100 || s.serviceFeeMinor < 0 || s.holdMinutes < 1)
      return;
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const r = await update((d) => ({ ...d, settings: { ...s } }));
    busyRef.current = false;
    setBusy(false);
    if (r.ok) markClean();
    show(r.ok ? bc("adm.rates.saved") : o("failedSave"));
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">{bc("adm.rates.title")}</h1>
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
              minNights: 1,
              maxNights: 60,
              seasonalRates: [],
            })
          }
        >
          {bc("adm.rates.add")}
        </Button>
      </div>

      <ul className="grid gap-3 xl:grid-cols-2">
        {data.ratePlans.map((p) => {
          const c = data.categories.find((x) => x.id === p.categoryId);
          return (
            <li key={p.id} className="admin-card min-w-0 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 font-medium leading-6">
                  <bdi className="block truncate">{pickAdminName(p.name, lang)}</bdi>
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    aria-label={bc("adm.rates.name")}
                    title={bc("adm.rates.name")}
                    className={btnOutline}
                    onClick={() => setEdit(p)}
                  >
                    <Pencil size={16} />
                  </Button>
                  <Button
                    variant="ghost"
                    title={bc("adm.pay.status")}
                    aria-label={bc("adm.pay.status")}
                    className={btnOutline}
                    disabled={busy}
                    onClick={() => void savePlan({ ...p, active: !p.active })}
                  >
                    {p.active ? <CircleCheck size={16} /> : <Circle size={16} />}
                  </Button>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px] leading-5 text-muted-foreground">
                <span className="rounded-full bg-secondary px-2.5 py-1 text-secondary-foreground">
                  <bdi>{c ? pickAdminName(c.name, lang) : "—"}</bdi>
                </span>
                <span className="font-medium text-foreground">
                  <bdi className="tabular-nums">{price(p.nightlyRateMinor)}</bdi>{" "}
                  <span className="font-normal text-muted-foreground">
                    / {bc("bk.results.perNight")}
                  </span>
                </span>
                <span aria-hidden>·</span>
                <span>
                  {bc(p.cancellation === "flexible" ? "bk.rate.flexible" : "bk.rate.nonRefundable")}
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
                      <bdi className="tabular-nums">{formatNumber(lang, p.depositPercent)}%</bdi>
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
      <p className="text-xs leading-5 text-muted-foreground">
        {bc("bk.review.devNote")} {ui("Existing reservations keep their original price snapshot.")}
      </p>

      <section className="admin-card p-4 sm:p-5">
        <h2 className="font-display text-xl">{bc("adm.rates.settings")}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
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
            />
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
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            {ui("Check-in")}
            <input
              type="time"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.checkInTime}
              onChange={(e) => setS({ ...s, checkInTime: e.target.value })}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            {ui("Check-out")}
            <input
              type="time"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.checkOutTime}
              onChange={(e) => setS({ ...s, checkOutTime: e.target.value })}
            />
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
            />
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
            />
          </label>
        </div>
        <Button
          variant="ghost"
          className={btnPrimary + " mt-4"}
          disabled={busy}
          onClick={() => void saveSettings()}
        >
          {ui("Save")}
        </Button>
      </section>

      {edit && (
        <PlanModal plan={edit} onSave={(p) => void savePlan(p)} onClose={() => setEdit(null)} />
      )}
      <Toast message={msg} />
    </div>
  );
}

function PlanModal({
  plan,
  onSave,
  onClose,
}: {
  plan: RatePlan;
  onSave: (p: RatePlan) => void;
  onClose: () => void;
}) {
  const ui = useInterfaceCopy();
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useBooking();
  const o = useOpsCopy();
  const [p, setP] = useState(plan);
  const [egp, setEgp] = useState(plan.nightlyRateMinor ? String(plan.nightlyRateMinor / 100) : "");
  const [seasons, setSeasons] = useState<{ start: string; end: string; egp: string }[]>(
    (plan.seasonalRates ?? []).map((x) => ({
      start: x.start,
      end: x.end,
      egp: String(x.nightlyRateMinor / 100),
    })),
  );
  const base = Number(egp);
  const min = p.minNights ?? 1,
    max = p.maxNights ?? 60;
  const parsedSeasons: SeasonalRate[] = seasons.map((x) => ({
    start: x.start,
    end: x.end,
    nightlyRateMinor: Math.round(Number(x.egp) * 100),
  }));
  const seasonsOk = parsedSeasons.every(
    (x, i) =>
      x.start &&
      x.end > x.start &&
      Number.isSafeInteger(x.nightlyRateMinor) &&
      x.nightlyRateMinor > 0 &&
      parsedSeasons.every((y, j) => j === i || !(x.start < y.end && y.start < x.end)),
  );
  const nightsOk =
    Number.isInteger(min) && Number.isInteger(max) && min >= 1 && max <= 60 && min <= max;
  const valid =
    p.name.en.trim() &&
    Number.isFinite(base) &&
    base > 0 &&
    nightsOk &&
    seasonsOk &&
    (p.payment !== "deposit" || (p.depositPercent >= 1 && p.depositPercent <= 100));
  return (
    <Modal title={bc("adm.rates.add")} onClose={onClose}>
      <div className="space-y-4">
        <LocalizedField
          label={bc("adm.rates.name")}
          value={p.name}
          onChange={(v) => setP({ ...p, name: v })}
        />
        <label className="block text-sm">
          {bc("adm.inv.category")}
          <select
            className={inputCls}
            value={p.categoryId}
            onChange={(e) => setP({ ...p, categoryId: e.target.value })}
          >
            {data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {pickAdminName(c.name, lang)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          {bc("adm.rates.nightly")}
          <input
            type="number"
            min={0.01}
            step="0.01"
            inputMode="decimal"
            required
            dir="ltr"
            className={inputCls + " text-left tabular-nums"}
            value={egp}
            onChange={(e) => setEgp(e.target.value)}
          />
        </label>
        {!(base > 0) && <p className="text-xs text-muted-foreground">{o("priceRequired")}</p>}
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
            />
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
            />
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
              min={1}
              max={100}
              step="0.01"
              inputMode="decimal"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={p.depositPercent}
              onChange={(e) => setP({ ...p, depositPercent: Number(e.target.value) })}
            />
          </label>
        )}
        <fieldset className="rounded-md border border-border p-3">
          <legend className="px-1 text-sm font-medium">{o("seasons")}</legend>
          <p className="text-xs text-muted-foreground">{o("seasonsHint")}</p>
          {seasons.map((x, i) => (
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
                    setSeasons(seasons.map((y, j) => (j === i ? { ...y, end: e.target.value } : y)))
                  }
                />
              </label>
              <label className="text-xs">
                {o("pricePerNight")}
                <input
                  type="number"
                  min={0.01}
                  step="0.01"
                  inputMode="decimal"
                  dir="ltr"
                  className={inputCls + " text-left tabular-nums"}
                  value={x.egp}
                  onChange={(e) =>
                    setSeasons(seasons.map((y, j) => (j === i ? { ...y, egp: e.target.value } : y)))
                  }
                />
              </label>
              <Button
                variant="ghost"
                className={btnOutline}
                aria-label={o("remove")}
                onClick={() => setSeasons(seasons.filter((_, j) => j !== i))}
              >
                ×
              </Button>
            </div>
          ))}
          {!seasonsOk && (
            <p role="alert" className="mt-2 text-xs text-destructive">
              {o("seasonInvalid")}
            </p>
          )}
          <Button
            variant="ghost"
            className={btnOutline + " mt-3"}
            disabled={seasons.length >= 50}
            onClick={() => setSeasons([...seasons, { start: "", end: "", egp: "" }])}
          >
            {o("addSeason")}
          </Button>
        </fieldset>
        <Button
          variant="ghost"
          className={btnPrimary}
          disabled={!valid}
          onClick={() =>
            onSave({
              ...p,
              minNights: min,
              maxNights: max,
              nightlyRateMinor: Math.round(base * 100),
              seasonalRates: [...parsedSeasons].sort((a, b) => a.start.localeCompare(b.start)),
            })
          }
        >
          {ui("Save")}
        </Button>
      </div>
    </Modal>
  );
}
