import { brandImageMetadata } from "@/lib/social-metadata";
import { Button } from "@/components/ui/button";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
import { Check, Download, FileText, Percent, Phone, Plug, Save, TriangleAlert } from "lucide-react";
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

  // Completion and per-section state come only from the values on
  // screen right now: configured tax, valid times, the applied room
  // deposits, filled contact fields and a written policy.
  const saved = data.settings;
  const depositCategories = canonicalRoomCategories(bookingData.categories);
  const timeOk = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const policyLanguages = Object.values(s.cancellationPolicy).filter((value) =>
    value.trim(),
  ).length;
  const policyLanguageTotal = Object.keys(s.cancellationPolicy).length;
  const operationsChecks = [
    s.taxPercent > 0,
    timeOk(s.checkInTime),
    timeOk(s.checkOutTime),
    ...(depositCategories.length
      ? [depositCategories.every((category) => (category.depositPercent ?? 0) > 0)]
      : []),
  ];
  const contactChecks = [s.contact.phone, s.contact.email, s.contact.address, s.contact.mapUrl].map(
    (value) => Boolean(value.trim()),
  );
  const policyChecks = [policyLanguages > 0];
  const doneOf = (checks: boolean[]) => checks.filter(Boolean).length;
  const sections = [
    {
      id: "settings-operations",
      label: t("admin.taxAndTimes"),
      icon: Percent,
      done: doneOf(operationsChecks),
      total: operationsChecks.length,
      changed:
        s.taxPercent !== saved.taxPercent ||
        s.checkInTime !== saved.checkInTime ||
        s.checkOutTime !== saved.checkOutTime ||
        s.childrenEnabled !== saved.childrenEnabled,
    },
    {
      id: "settings-contact",
      label: t("admin.contactDetails"),
      icon: Phone,
      done: doneOf(contactChecks),
      total: contactChecks.length,
      changed: JSON.stringify(s.contact) !== JSON.stringify(saved.contact),
    },
    {
      id: "settings-policy",
      label: t("admin.cancellationPolicy"),
      icon: FileText,
      done: doneOf(policyChecks),
      total: policyChecks.length,
      changed: JSON.stringify(s.cancellationPolicy) !== JSON.stringify(saved.cancellationPolicy),
    },
  ];
  const completionDone = sections.reduce((sum, section) => sum + section.done, 0);
  const completionTotal = sections.reduce((sum, section) => sum + section.total, 0);
  const completionPercent =
    completionTotal > 0 ? Math.round((completionDone / completionTotal) * 100) : 0;
  const errorCount = Object.keys(errors).length;
  const [activeSection, setActiveSection] = useState(sections[0]!.id);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        }
      },
      { rootMargin: "-25% 0px -65% 0px" },
    );
    for (const section of sections) {
      const element = document.getElementById(section.id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
    // Section ids are fixed; labels changing with language must not
    // tear the observer down.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const completionLabel = lang === "ar" ? "اكتمال الإعدادات" : "Settings completion";
  const savedLabel = lang === "ar" ? "محفوظ" : "Saved";
  const countLabel = (done: number, total: number) =>
    `${formatNumber(lang, done)}/${formatNumber(lang, total)}`;

  return (
    <form
      className="mx-auto w-full max-w-5xl space-y-5 pb-32 [&>section]:scroll-mb-36"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-copper">
            Siwa Palace
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold">{t("admin.settings")}</h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-bold">
            {dirty ? (
              <span
                style={{
                  backgroundColor: "#fef3c7",
                  borderColor: "#f59e0b",
                  color: "#92400e",
                }}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5"
              >
                <span aria-hidden className="size-1.5 rounded-full bg-current" />
                {t("admin.unsavedChanges")}
              </span>
            ) : (
              <span
                style={{
                  backgroundColor: "#dcfce7",
                  borderColor: "#16a34a",
                  color: "#14532d",
                }}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5"
              >
                <Check aria-hidden size={13} />
                {savedLabel}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-0.5 text-muted-foreground">
              {completionLabel}
              <bdi className="tabular-nums text-foreground">
                {countLabel(completionDone, completionTotal)} ·{" "}
                {formatNumber(lang, completionPercent)}%
              </bdi>
            </span>
            {errorCount > 0 && (
              <span
                style={{
                  backgroundColor: "#fee2e2",
                  borderColor: "#dc2626",
                  color: "#7f1d1d",
                }}
                className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5"
              >
                <TriangleAlert aria-hidden size={13} />
                <bdi className="tabular-nums">{formatNumber(lang, errorCount)}</bdi>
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
              columns: [lang === "ar" ? "الإعداد" : "Setting", lang === "ar" ? "القيمة" : "Value"],
              rows: Object.entries(data.settings).map(([key, value]) => [
                key,
                typeof value === "object" ? JSON.stringify(value) : String(value ?? ""),
              ]),
            },
            {
              name: lang === "ar" ? "سياسات الحجز" : "Booking policies",
              columns: [lang === "ar" ? "الإعداد" : "Setting", lang === "ar" ? "القيمة" : "Value"],
              rows: Object.entries(bookingData.settings).map(([key, value]) => [
                key,
                String(value ?? ""),
              ]),
            },
          ]}
        />
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
        <nav aria-label={t("admin.settings")} className="sticky top-[4.75rem] z-20 lg:top-24">
          <div className="rounded-[1.25rem] border border-border/80 bg-card/95 p-2 shadow-[0_18px_45px_-32px_rgba(0,0,0,0.65)] backdrop-blur">
            <div className="flex gap-1 overflow-x-auto [scrollbar-width:none] lg:flex-col lg:overflow-visible">
              {sections.map((section) => {
                const Icon = section.icon;
                const active = activeSection === section.id;
                const complete = section.done === section.total;
                return (
                  <a
                    key={section.id}
                    href={`#${section.id}`}
                    aria-current={active ? "true" : undefined}
                    onClick={() => setActiveSection(section.id)}
                    className={`flex min-h-11 shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold outline-none transition focus-visible:ring-4 focus-visible:ring-copper/25 lg:shrink ${
                      active
                        ? "bg-primary text-primary-foreground shadow"
                        : "text-foreground hover:bg-secondary"
                    }`}
                  >
                    <Icon aria-hidden size={17} className={active ? "" : "text-copper"} />
                    <span className="whitespace-nowrap lg:min-w-0 lg:flex-1 lg:whitespace-normal">
                      {section.label}
                    </span>
                    {section.changed && (
                      <span
                        aria-label={t("admin.unsavedChanges")}
                        title={t("admin.unsavedChanges")}
                        className="size-2 shrink-0 rounded-full bg-amber-500 ring-2 ring-amber-500/25"
                      />
                    )}
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                        active
                          ? "bg-primary-foreground/15 text-primary-foreground"
                          : complete
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                      }`}
                    >
                      {complete && <Check aria-hidden size={11} />}
                      <bdi>{countLabel(section.done, section.total)}</bdi>
                    </span>
                  </a>
                );
              })}
            </div>
            <a
              href="/admin/integrations"
              className="mt-2 flex min-h-11 items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-bold text-foreground transition hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/25"
            >
              <Plug aria-hidden size={17} className="text-copper" />
              <span className="whitespace-nowrap lg:min-w-0 lg:flex-1 lg:whitespace-normal">
                {t("admin.integrations")}
              </span>
            </a>
            <div className="mt-2 hidden border-t border-border/70 px-3 pb-2 pt-3 lg:block">
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="text-muted-foreground">{completionLabel}</span>
                <bdi className="tabular-nums">{formatNumber(lang, completionPercent)}%</bdi>
              </div>
              <div
                role="progressbar"
                aria-label={completionLabel}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={completionPercent}
                className="mt-2 h-2 overflow-hidden rounded-full bg-secondary"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-primary to-copper transition-[width] duration-500"
                  style={{ width: `${completionPercent}%` }}
                />
              </div>
              <p className="mt-2 text-xs font-medium text-muted-foreground">
                <bdi className="tabular-nums">{countLabel(completionDone, completionTotal)}</bdi>
              </p>
            </div>
          </div>
        </nav>

        <div className="min-w-0 overflow-hidden rounded-[1.75rem] border border-border/80 bg-card shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)]">
          <div
            aria-hidden
            className="h-1.5 bg-gradient-to-br from-copper/20 via-copper to-primary"
          />
          <section
            id="settings-operations"
            hidden={activeSection !== "settings-operations"}
            aria-labelledby="settings-operations-title"
            className="scroll-mt-36 p-5 sm:p-7 lg:scroll-mt-24"
          >
            <SectionHeader
              icon={<Percent aria-hidden size={19} />}
              title={t("admin.taxAndTimes")}
              titleId="settings-operations-title"
              count={countLabel(sections[0]!.done, sections[0]!.total)}
              complete={sections[0]!.done === sections[0]!.total}
            />
            <div className="divide-y divide-border/70">
              <SettingRow label={t("admin.taxPercent")}>
                <span dir="ltr" className="relative block">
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
                    className={inputCls + " pe-10 text-left tabular-nums"}
                    value={s.taxPercent}
                    onChange={(e) => {
                      clearError("taxPercent");
                      setS({ ...s, taxPercent: num(e.target.value) });
                    }}
                  />
                  <span
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 right-4 grid place-items-center text-sm font-extrabold text-copper"
                  >
                    %
                  </span>
                </span>
                <FieldError id="settings-tax-error" message={errors["taxPercent"]} />
              </SettingRow>
              <SettingRow label={t("admin.checkInTime")}>
                <input
                  type="time"
                  lang="ar-EG"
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
              </SettingRow>
              <SettingRow label={t("admin.checkOutTime")}>
                <input
                  type="time"
                  lang="ar-EG"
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
              </SettingRow>
              <div className="grid gap-2 py-4 sm:grid-cols-[13rem_minmax(0,1fr)] sm:gap-6">
                <div>
                  <p className="text-sm font-bold">{dc("saveFieldDepositPercent")}</p>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    {dc("depositSingleSourceHint")}
                  </p>
                </div>
                <div className="min-w-0 sm:pt-0.5">
                  {bookingData.categories.length > 0 ? (
                    <ul className="flex flex-wrap gap-2">
                      {canonicalRoomCategories(bookingData.categories).map((category) => {
                        const configured = (category.depositPercent ?? 0) > 0;
                        return (
                          <li
                            key={category.id}
                            style={
                              configured
                                ? {
                                    backgroundColor: "#dcfce7",
                                    borderColor: "#16a34a",
                                    color: "#14532d",
                                  }
                                : {
                                    backgroundColor: "#fef3c7",
                                    borderColor: "#f59e0b",
                                    color: "#92400e",
                                  }
                            }
                            className="inline-flex min-h-9 items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold"
                          >
                            {pickAdminName(category.name, lang) || dc("unnamedRoom")}
                            <bdi className="text-sm font-extrabold tabular-nums">
                              {formatNumber(lang, category.depositPercent ?? 0)}%
                            </bdi>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="text-sm font-medium text-muted-foreground">
                      {lang === "ar" ? "لا توجد أنواع غرف بعد" : "No room types yet"}
                    </p>
                  )}
                </div>
              </div>
              <label className="grid cursor-pointer gap-2 py-4 sm:grid-cols-[13rem_minmax(0,1fr)] sm:items-center sm:gap-6">
                <span className="text-sm font-bold">{t("common.children")}</span>
                <span className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-border/70 bg-secondary/50 px-4 py-2.5 transition hover:bg-secondary">
                  <span className="text-sm font-bold">
                    {s.childrenEnabled
                      ? lang === "ar"
                        ? "مفعّل"
                        : "On"
                      : lang === "ar"
                        ? "مقفول"
                        : "Off"}
                  </span>
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-primary"
                    checked={s.childrenEnabled}
                    onChange={(e) => setS({ ...s, childrenEnabled: e.target.checked })}
                  />
                </span>
              </label>
            </div>
          </section>

          <section
            id="settings-contact"
            hidden={activeSection !== "settings-contact"}
            aria-labelledby="settings-contact-title"
            className="scroll-mt-36 border-t border-border/80 p-5 sm:p-7 lg:scroll-mt-24"
          >
            <SectionHeader
              icon={<Phone aria-hidden size={19} />}
              title={t("admin.contactDetails")}
              titleId="settings-contact-title"
              count={countLabel(sections[1]!.done, sections[1]!.total)}
              complete={sections[1]!.done === sections[1]!.total}
            />
            {missingContact.length > 0 && (
              <div
                role="alert"
                className="mb-2 flex gap-3 rounded-2xl border border-amber-500/60 bg-amber-500/10 p-4 text-sm leading-6 text-amber-900 shadow-sm dark:text-amber-100"
              >
                <TriangleAlert aria-hidden size={18} className="mt-0.5 shrink-0" />
                <div>
                  <p className="font-semibold">{t("admin.contactMissingTitle")}</p>
                  <p>{t("admin.contactMissingBody")}</p>
                  <p className="font-medium">{missingContact.join(" · ")}</p>
                </div>
              </div>
            )}
            <div className="divide-y divide-border/70">
              <SettingRow label={t("contact.phone")}>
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
              </SettingRow>
              <SettingRow label={t("contact.email")}>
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
              </SettingRow>
              <SettingRow label={t("contact.address")}>
                <input
                  autoComplete="off"
                  maxLength={300}
                  className={inputCls}
                  value={s.contact.address}
                  onChange={(e) =>
                    setS({ ...s, contact: { ...s.contact, address: e.target.value } })
                  }
                />
              </SettingRow>
              <SettingRow label={`${t("contact.map")} URL`}>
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
              </SettingRow>
            </div>
          </section>

          <section
            id="settings-policy"
            hidden={activeSection !== "settings-policy"}
            aria-labelledby="settings-policy-title"
            className="scroll-mt-36 border-t border-border/80 p-5 sm:p-7 lg:scroll-mt-24"
          >
            <SectionHeader
              icon={<FileText aria-hidden size={19} />}
              title={t("admin.cancellationPolicy")}
              titleId="settings-policy-title"
              count={countLabel(policyLanguages, policyLanguageTotal)}
              complete={policyLanguages > 0}
            />
            <LocalizedField
              maxLength={1000}
              label={t("admin.cancellationPolicy")}
              multiline
              error={
                errors[
                  Object.keys(errors).find((key) => key.startsWith("cancellationPolicy")) ?? ""
                ]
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
        </div>
      </div>

      <div className="sticky bottom-3 z-20 flex flex-wrap items-center gap-3 rounded-[1.5rem] border border-border/80 bg-card/95 p-3 backdrop-blur sm:p-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs font-bold">
          {dirty ? (
            <span
              style={{
                backgroundColor: "#fef3c7",
                borderColor: "#f59e0b",
                color: "#92400e",
              }}
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1"
            >
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              {t("admin.unsavedChanges")}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-2.5 py-1 text-muted-foreground">
              <Check aria-hidden size={13} />
              {savedLabel}
            </span>
          )}
          <span className="text-muted-foreground">
            {completionLabel}{" "}
            <bdi className="tabular-nums text-foreground">
              {countLabel(completionDone, completionTotal)}
            </bdi>
          </span>
          {errorCount > 0 && (
            <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-300">
              <TriangleAlert aria-hidden size={13} />
              <bdi className="tabular-nums">{formatNumber(lang, errorCount)}</bdi>
            </span>
          )}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-3">
          <Button
            variant="ghost"
            className="min-h-11 rounded-full border border-input bg-card px-5 text-sm font-bold shadow-sm transition hover:-translate-y-px hover:bg-secondary"
            onClick={exportJson}
          >
            <Download aria-hidden size={17} className="text-copper" /> {t("admin.export")}
          </Button>
          <Button
            type="submit"
            variant="ghost"
            className={`${btnPrimary} min-h-11 rounded-full px-6 font-bold shadow`}
            disabled={saving || !dirty}
          >
            <Save aria-hidden size={17} /> {t("common.save")}
          </Button>
        </div>
      </div>
      <Toast message={toast.msg} />
    </form>
  );
}

function SectionHeader({
  icon,
  title,
  titleId,
  count,
  complete,
}: {
  icon: ReactNode;
  title: string;
  titleId: string;
  count: string;
  complete: boolean;
}) {
  return (
    <div className="mb-2 flex items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow">
        {icon}
      </span>
      <h2 id={titleId} className="min-w-0 font-display text-xl font-semibold">
        {title}
      </h2>
      <span
        className={`ms-auto inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold tabular-nums ${
          complete
            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
            : "bg-amber-500/15 text-amber-800 dark:text-amber-200"
        }`}
      >
        {complete && <Check aria-hidden size={11} />}
        <bdi>{count}</bdi>
      </span>
    </div>
  );
}

function SettingRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-2 py-4 sm:grid-cols-[13rem_minmax(0,1fr)] sm:items-center sm:gap-6">
      <span className="text-sm font-bold">{label}</span>
      <span className="block min-w-0 space-y-1.5">{children}</span>
    </label>
  );
}
