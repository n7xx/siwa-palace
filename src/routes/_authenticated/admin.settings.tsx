import { brandImageMetadata } from "@/lib/social-metadata";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useSyncedForm } from "@/lib/admin-form-sync";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store-context";
import { CURRENCIES } from "@/lib/currency";
import type { Settings } from "@/lib/types";
import { LocalizedField, Toast, useToast, inputCls, btnPrimary } from "@/components/admin/AdminUI";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Settings — Siwa Palace owner workspace" },
      {
        name: "description",
        content: "Manage Siwa Palace hotel settings, contact details and display currencies.",
      },
      { property: "og:title", content: "Settings — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Manage Siwa Palace hotel settings, contact details and display currencies.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),

  component: AdminSettings,
});

function AdminSettings() {
  const { t } = useI18n();
  const { data, update } = useStore();
  const toast = useToast();
  // Dirty-aware sync: realtime refetches refresh untouched fields only.
  const [s, setS, , markClean] = useSyncedForm<Settings>(data.settings);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const save = () => {
    if (
      !Number.isFinite(s.taxPercent) ||
      s.taxPercent < 0 ||
      s.taxPercent > 100 ||
      s.depositPercent < 0 ||
      s.depositPercent > 100 ||
      Object.values(s.demoRates).some((v) => !Number.isFinite(v) || v <= 0)
    )
      return;
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    void update((d) => ({ ...d, settings: s }))
      .then((ok) => {
        if (ok) {
          markClean();
          toast.show(t("admin.settingsSaved"));
        }
      })
      .finally(() => {
        savingRef.current = false;
        setSaving(false);
      });
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "siwa-palace-website-settings.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const num = (v: string) => (v === "" ? 0 : Number(v));

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4">
      <h1 className="font-display text-3xl font-semibold">{t("admin.settings")}</h1>

      <section className="admin-card p-4 sm:p-5">
        <h2 className="font-semibold">{t("admin.demoRates")}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{t("common.demoRatesNote")}</p>
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {CURRENCIES.map((c) => (
            <label key={c} className="block space-y-1.5 text-sm">
              <span dir="ltr" className="font-medium tracking-wide">
                {c}
              </span>
              <input
                type="number"
                step="0.0001"
                inputMode="decimal"
                min={0}
                dir="ltr"
                className={inputCls + " text-left tabular-nums"}
                value={s.demoRates[c]}
                onChange={(e) =>
                  setS({ ...s, demoRates: { ...s.demoRates, [c]: num(e.target.value) } })
                }
              />
            </label>
          ))}
        </div>
      </section>

      <section className="admin-card p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5 text-sm font-medium">
            {t("admin.taxPercent")}
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              inputMode="decimal"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.taxPercent}
              onChange={(e) => setS({ ...s, taxPercent: num(e.target.value) })}
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            {t("admin.depositPercent")}
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              inputMode="decimal"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.depositPercent}
              onChange={(e) => setS({ ...s, depositPercent: num(e.target.value) })}
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            {t("admin.checkInTime")}
            <input
              type="time"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.checkInTime}
              onChange={(e) => setS({ ...s, checkInTime: e.target.value })}
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            {t("admin.checkOutTime")}
            <input
              type="time"
              dir="ltr"
              className={inputCls + " text-left tabular-nums"}
              value={s.checkOutTime}
              onChange={(e) => setS({ ...s, checkOutTime: e.target.value })}
            />
          </label>
        </div>
        <label className="mt-4 flex min-h-11 items-center justify-between gap-3 rounded-lg bg-secondary/60 px-3 py-2 text-sm font-medium">
          <span>{t("common.children")}</span>
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
            checked={s.childrenEnabled}
            onChange={(e) => setS({ ...s, childrenEnabled: e.target.checked })}
          />
        </label>
      </section>

      <section className="admin-card p-4 sm:p-5">
        <h2 className="font-semibold">{t("admin.contactDetails")}</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1.5 text-sm">
            {t("contact.phone")}
            <input
              type="tel"
              inputMode="tel"
              autoComplete="off"
              maxLength={40}
              dir="ltr"
              className={inputCls + " text-left"}
              value={s.contact.phone}
              onChange={(e) => setS({ ...s, contact: { ...s.contact, phone: e.target.value } })}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            {t("contact.email")}
            <input
              type="email"
              autoComplete="off"
              maxLength={254}
              dir="ltr"
              className={inputCls + " text-left"}
              value={s.contact.email}
              onChange={(e) => setS({ ...s, contact: { ...s.contact, email: e.target.value } })}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            {t("contact.address")}
            <input
              autoComplete="off"
              maxLength={300}
              className={inputCls}
              value={s.contact.address}
              onChange={(e) => setS({ ...s, contact: { ...s.contact, address: e.target.value } })}
            />
          </label>
          <label className="block space-y-1.5 text-sm">
            {t("contact.map")} URL
            <input
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              maxLength={2048}
              dir="ltr"
              className={inputCls + " text-left"}
              value={s.contact.mapUrl}
              onChange={(e) => setS({ ...s, contact: { ...s.contact, mapUrl: e.target.value } })}
            />
          </label>
        </div>
      </section>

      <section className="admin-card p-4 sm:p-5">
        <LocalizedField
          label={t("admin.cancellationPolicy")}
          multiline
          value={s.cancellationPolicy}
          onChange={(v) => setS({ ...s, cancellationPolicy: v })}
        />
      </section>

      <div className="flex flex-wrap gap-3 pt-1">
        <Button variant="ghost" className={btnPrimary} disabled={saving} onClick={save}>
          {t("common.save")}
        </Button>
        <Button
          variant="ghost"
          className="rounded-sm border border-input px-4 py-2 text-sm"
          onClick={exportJson}
        >
          {t("admin.export")}
        </Button>
      </div>
      <Toast message={toast.msg} />
    </div>
  );
}
