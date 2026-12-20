import { brandImageMetadata } from "@/lib/social-metadata";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useSyncedForm } from "@/lib/admin-form-sync";
import { pickAdminName, useI18n } from "@/lib/i18n";
import { formatNumber } from "@/lib/locales";
import { useStore } from "@/lib/store-context";
import { useBooking } from "@/lib/booking/db";
import type { Settings } from "@/lib/types";
import {
  FieldError,
  LocalizedField,
  Toast,
  useToast,
  inputCls,
  btnPrimary,
} from "@/components/admin/AdminUI";
import { clientSaveError, showSaveErrorToast } from "@/lib/save-errors";
import {
  Clock3,
  Download,
  FileText,
  Percent,
  Phone,
  Save,
  Settings2,
  TriangleAlert,
} from "lucide-react";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { canonicalRoomCategories } from "@/lib/room-categories";

export const Route = createFileRoute("/_authenticated/admin/settings")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Settings — Siwa Palace owner workspace" },
      {
        name: "description",
        content: "Manage Siwa Palace hotel settings, contact details and USD pricing.",
      },
      { property: "og:title", content: "Settings — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Manage Siwa Palace hotel settings, contact details and USD pricing.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),

  component: AdminSettings,
});

function AdminSettings() {
  const { t, lang } = useI18n();
  const { data, update } = useStore();
  const { data: bookingData } = useBooking();
  const toast = useToast();
  // Dirty-aware sync: realtime refetches refresh untouched fields only.
  const [s, setS, dirty, markClean] = useSyncedForm<Settings>(data.settings);
  const dc = useDashboardCopy();
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Editing a field clears its own error at once, so a stale message
  // never sits beside the corrected value (or beside a later toast).
  const clearError = (path: string) =>
    setErrors((prev) => {
      if (!prev[path]) return prev;
      const next = { ...prev };
      delete next[path];
      return next;
    });

  const fieldError = (path: string) =>
    clientSaveError(lang, "invalid_body", path, "settings").fieldErrors[path]!;
  const save = () => {
    if (savingRef.current) return;
    const local: Record<string, string> = {};
    if (!Number.isFinite(s.taxPercent) || s.taxPercent < 0 || s.taxPercent > 100) {
      local["taxPercent"] = fieldError("taxPercent");
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.checkInTime)) {
      local["checkInTime"] = fieldError("checkInTime");
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.checkOutTime)) {
      local["checkOutTime"] = fieldError("checkOutTime");
    }
    if (s.contact.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.contact.email.trim())) {
      local["contactEmail"] = fieldError("contactEmail");
    }
    if (s.contact.mapUrl.trim() && !s.contact.mapUrl.trim().startsWith("https://")) {
      local["contactMapUrl"] = fieldError("contactMapUrl");
    }
    if (Object.keys(local).length) {
      setErrors(local);
      const first = Object.keys(local)[0]!;
      requestAnimationFrame(() =>
        document.querySelector<HTMLElement>(`[data-save-field="${first}"]`)?.focus(),
      );
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setErrors({});
    void update((d) => ({ ...d, settings: s }))
      .then((result) => {
        if (result.ok) {
          markClean();
          toast.show(t("admin.settingsSaved"));
          return;
        }
        const fieldErrors = { ...result.error.fieldErrors };
        // Backend paths use contactEmail/contactMapUrl; keep them as
        // rendered below. A refusal with fields stays on the fields;
        // anything else gets the one exact toast.
        if (Object.keys(fieldErrors).length) {
          setErrors(fieldErrors);
          const first = Object.keys(fieldErrors)[0]!;
          requestAnimationFrame(() =>
            document.querySelector<HTMLElement>(`[data-save-field="${first}"]`)?.focus(),
          );
        } else {
          showSaveErrorToast(result.error, lang, { context: "settings" });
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
  // Empty contact fields are an owner-fill task, never invented: warn
  // here so a blank footer/contact page is explained, not silent.
  const missingContact = (
    [
      ["contact.phone", s.contact.phone],
      ["contact.email", s.contact.email],
      ["contact.address", s.contact.address],
      ["contact.map", s.contact.mapUrl],
    ] as const
  )
    .filter(([, value]) => !value.trim())
    .map(([key]) => (key === "contact.map" ? `${t(key)} URL` : t(key)));

  return (
    <form
      className="mx-auto w-full max-w-5xl space-y-5"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-7">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-copper/20 via-transparent to-secondary/60"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg">
              <Settings2 size={26} aria-hidden />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-copper">
                Siwa Palace
              </p>
              <h1 className="mt-1 font-display text-3xl font-semibold">{t("admin.settings")}</h1>
              {dirty && (
                <span
                  style={{
                    backgroundColor: "#fef3c7",
                    borderColor: "#f59e0b",
                    color: "#92400e",
                  }}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                >
                  <span aria-hidden className="size-1.5 rounded-full bg-current" />
                  {t("admin.unsavedChanges")}
                </span>
              )}
            </div>
          </div>
          <AdminExportButtons
            section="settings"
            title={t("admin.settings")}
            filename="siwa-palace-settings"
            dateRange={false}
            sheets={() => [
              {
                name: t("admin.settings"),
                columns: [
                  lang === "ar" ? "الإعداد" : "Setting",
                  lang === "ar" ? "القيمة" : "Value",
                ],
                rows: Object.entries(data.settings).map(([key, value]) => [
                  key,
                  typeof value === "object" ? JSON.stringify(value) : String(value ?? ""),
                ]),
              },
              {
                name: lang === "ar" ? "سياسات الحجز" : "Booking policies",
                columns: [
                  lang === "ar" ? "الإعداد" : "Setting",
                  lang === "ar" ? "القيمة" : "Value",
                ],
                rows: Object.entries(bookingData.settings).map(([key, value]) => [
                  key,
                  String(value ?? ""),
                ]),
              },
            ]}
          />
        </div>
      </div>

      <section className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-7">
        <div className="mb-5 flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow">
            <Percent size={20} aria-hidden />
          </span>
          <h2 className="font-display text-xl font-semibold">{t("admin.taxAndTimes")}</h2>
          <Clock3 aria-hidden size={18} className="text-copper" />
        </div>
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
              data-save-field="taxPercent"
              aria-invalid={errors["taxPercent"] ? true : undefined}
              aria-describedby={errors["taxPercent"] ? "settings-tax-error" : undefined}
              className={inputCls + " text-left tabular-nums"}
              value={s.taxPercent}
              onChange={(e) => {
                clearError("taxPercent");
                setS({ ...s, taxPercent: num(e.target.value) });
              }}
            />
            <FieldError id="settings-tax-error" message={errors["taxPercent"]} />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            {t("admin.checkInTime")}
            <input
              type="time"
              dir="ltr"
              data-save-field="checkInTime"
              aria-invalid={errors["checkInTime"] ? true : undefined}
              aria-describedby={errors["checkInTime"] ? "settings-checkin-error" : undefined}
              className={inputCls + " text-left tabular-nums"}
              value={s.checkInTime}
              onChange={(e) => {
                clearError("checkInTime");
                setS({ ...s, checkInTime: e.target.value });
              }}
            />
            <FieldError id="settings-checkin-error" message={errors["checkInTime"]} />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            {t("admin.checkOutTime")}
            <input
              type="time"
              dir="ltr"
              data-save-field="checkOutTime"
              aria-invalid={errors["checkOutTime"] ? true : undefined}
              aria-describedby={errors["checkOutTime"] ? "settings-checkout-error" : undefined}
              className={inputCls + " text-left tabular-nums"}
              value={s.checkOutTime}
              onChange={(e) => {
                clearError("checkOutTime");
                setS({ ...s, checkOutTime: e.target.value });
              }}
            />
            <FieldError id="settings-checkout-error" message={errors["checkOutTime"]} />
          </label>
        </div>
        <div className="mt-5 rounded-2xl border border-border/70 bg-secondary/50 p-4 text-sm text-muted-foreground">
          <p>{dc("depositSingleSourceHint")}</p>
          {bookingData.categories.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-2 font-medium text-foreground">
              {canonicalRoomCategories(bookingData.categories).map((category) => (
                <li
                  key={category.id}
                  style={{
                    backgroundColor: "#dcfce7",
                    borderColor: "#16a34a",
                    color: "#14532d",
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold"
                >
                  {pickAdminName(category.name, lang) || dc("unnamedRoom")}
                  <bdi className="tabular-nums">
                    {formatNumber(lang, category.depositPercent ?? 0)}%
                  </bdi>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label className="mt-4 flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-border/70 bg-secondary/50 px-4 py-3 text-sm font-bold transition hover:bg-secondary">
          <span>{t("common.children")}</span>
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
            checked={s.childrenEnabled}
            onChange={(e) => setS({ ...s, childrenEnabled: e.target.checked })}
          />
        </label>
      </section>

      <section className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-7">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow">
            <Phone size={20} aria-hidden />
          </span>
          <h2 className="font-display text-xl font-semibold">{t("admin.contactDetails")}</h2>
        </div>
        {missingContact.length > 0 && (
          <div
            role="alert"
            className="mt-5 flex gap-3 rounded-2xl border border-amber-500/60 bg-amber-500/10 p-4 text-sm leading-6 text-amber-900 shadow-sm dark:text-amber-100"
          >
            <TriangleAlert aria-hidden size={18} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">{t("admin.contactMissingTitle")}</p>
              <p>{t("admin.contactMissingBody")}</p>
              <p className="font-medium">{missingContact.join(" · ")}</p>
            </div>
          </div>
        )}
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
              data-save-field="contactEmail"
              aria-invalid={errors["contactEmail"] ? true : undefined}
              aria-describedby={errors["contactEmail"] ? "settings-email-error" : undefined}
              className={inputCls + " text-left"}
              value={s.contact.email}
              onChange={(e) => {
                clearError("contactEmail");
                setS({ ...s, contact: { ...s.contact, email: e.target.value } });
              }}
            />
            <FieldError id="settings-email-error" message={errors["contactEmail"]} />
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
              data-save-field="contactMapUrl"
              aria-invalid={errors["contactMapUrl"] ? true : undefined}
              aria-describedby={errors["contactMapUrl"] ? "settings-map-error" : undefined}
              className={inputCls + " text-left"}
              value={s.contact.mapUrl}
              onChange={(e) => {
                clearError("contactMapUrl");
                setS({ ...s, contact: { ...s.contact, mapUrl: e.target.value } });
              }}
            />
            <FieldError id="settings-map-error" message={errors["contactMapUrl"]} />
          </label>
        </div>
      </section>

      <section className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-7">
        <div className="mb-5 flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow">
            <FileText size={20} aria-hidden />
          </span>
          <h2 className="font-display text-xl font-semibold">{t("admin.cancellationPolicy")}</h2>
        </div>
        <LocalizedField
          maxLength={1000}
          label={t("admin.cancellationPolicy")}
          multiline
          error={
            errors[Object.keys(errors).find((key) => key.startsWith("cancellationPolicy")) ?? ""]
          }
          errorLang={
            Object.keys(errors)
              .find((key) => key.startsWith("cancellationPolicy."))
              ?.split(".")[1] as never
          }
          value={s.cancellationPolicy}
          onChange={(v) => {
            setErrors((prev) =>
              Object.fromEntries(
                Object.entries(prev).filter(([key]) => !key.startsWith("cancellationPolicy")),
              ),
            );
            setS({ ...s, cancellationPolicy: v });
          }}
        />
      </section>

      <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-[1.5rem] border border-border/80 bg-card/95 p-4 shadow-[0_24px_60px_-30px_rgba(0,0,0,0.75)] backdrop-blur">
        <Button
          type="submit"
          variant="ghost"
          className={`${btnPrimary} min-h-11 rounded-full px-6 font-bold shadow`}
          disabled={saving || !dirty}
        >
          <Save aria-hidden size={17} /> {t("common.save")}
        </Button>
        <Button
          variant="ghost"
          className="min-h-11 rounded-full border border-input bg-card px-5 text-sm font-bold shadow-sm transition hover:-translate-y-px hover:bg-secondary"
          onClick={exportJson}
        >
          <Download aria-hidden size={17} className="text-copper" /> {t("admin.export")}
        </Button>
      </div>
      <Toast message={toast.msg} />
    </form>
  );
}
