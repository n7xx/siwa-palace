import { Button } from "@/components/ui/button";
import { FormError } from "@/components/FormError";
import { formatNumber, isExtraLang, intlLocale, type SiteLang } from "@/lib/locales";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, Languages, LoaderCircle, Sparkles, TriangleAlert } from "lucide-react";
import { ALL_LANGUAGES, LANGUAGES, useI18n } from "@/lib/i18n";
import { dashboardCount, useDashboardCopy, type DashboardKey } from "@/lib/dashboard-copy";
import { useOpsCopy } from "@/lib/ops-copy";
import { loadErrorMessage } from "@/lib/load-errors";
import { translateWithGoogle } from "@/lib/google-translate";
import {
  mergeTranslations,
  missingSiteLangs,
  translationTargets,
  type LocalizedText,
} from "@/lib/translation-rules";
import type { Lang } from "@/lib/types";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export const inputCls =
  "min-h-12 w-full rounded-2xl border border-input bg-card hover:border-copper/45 px-4 py-2.5 text-sm font-semibold text-foreground shadow-inner outline-none transition placeholder:font-medium placeholder:text-muted-foreground focus:border-copper/60 focus:ring-4 focus:ring-copper/15";
export const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-gradient-to-br from-primary to-copper px-5 py-2.5 text-sm font-extrabold text-primary-foreground shadow-[0_14px_30px_-16px_rgba(0,0,0,0.65)] transition hover:-translate-y-0.5 hover:text-primary-foreground focus-visible:ring-4 focus-visible:ring-copper/25 disabled:translate-y-0 disabled:opacity-50";
export const btnOutline =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-border bg-background/70 px-4 py-2 text-sm font-bold text-foreground shadow-sm transition hover:-translate-y-0.5 hover:border-copper/60 hover:bg-secondary focus-visible:ring-4 focus-visible:ring-copper/20 disabled:translate-y-0 disabled:opacity-50";
export const btnDanger =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-destructive/50 bg-destructive/5 px-4 py-2 text-sm font-bold text-destructive shadow-sm transition hover:-translate-y-0.5 hover:bg-destructive hover:text-destructive-foreground focus-visible:ring-4 focus-visible:ring-destructive/20 disabled:translate-y-0 disabled:opacity-50";

export function Modal({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string | undefined;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="admin-shell premium-admin-modal max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-3xl gap-0 overflow-hidden p-0 sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)]"
      >
        <div className="relative z-10 shrink-0 overflow-hidden border-b border-copper/25 bg-gradient-to-br from-copper/20 via-card to-secondary/70 px-4 py-5 pe-16 sm:px-6 sm:pe-16">
          <div className="flex min-w-0 items-start gap-3">
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-[0_16px_34px_-18px_rgba(0,0,0,0.85)]"
            >
              <Sparkles className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-copper">
                Siwa Palace
              </p>
              <DialogTitle className="mt-0.5 break-words text-xl font-extrabold leading-7 sm:text-2xl">
                {title}
              </DialogTitle>
              {subtitle && (
                <p
                  dir="ltr"
                  className="mt-2 inline-flex max-w-full truncate rounded-full border border-copper/25 bg-background/70 px-2.5 py-1 text-start font-mono text-xs font-bold text-muted-foreground"
                >
                  {subtitle}
                </p>
              )}
            </div>
          </div>
        </div>
        <div
          className="admin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain bg-gradient-to-b from-background/40 to-secondary/25 p-4 [scrollbar-gutter:stable] sm:p-6"
          tabIndex={0}
          aria-label={title}
        >
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({
  message,
  onConfirm,
  onCancel,
  busy = false,
  confirmLabel,
}: {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** While the confirmed action runs: no double-confirm, no dismiss. */
  busy?: boolean;
  /** Verb on the confirm button, e.g. Deactivate or Archive. */
  confirmLabel?: string | undefined;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <DialogContent
        role="alertdialog"
        aria-describedby={undefined}
        className="admin-shell premium-confirm-dialog max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md gap-0 overflow-hidden p-0 sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)]"
      >
        <div className="admin-scroll min-h-0 overflow-y-auto overscroll-contain p-5 pe-16 sm:p-6 sm:pe-16">
          <div className="flex items-start gap-3">
            <span
              aria-hidden
              className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-destructive to-amber-500 text-white shadow-[0_18px_38px_-20px_rgba(0,0,0,0.9)]"
            >
              <TriangleAlert className="size-6" />
            </span>
            <div className="min-w-0 flex-1">
              <DialogTitle className="text-xl font-extrabold leading-7">
                {t("common.confirm")}
              </DialogTitle>
              <p className="mt-1.5 break-words text-sm font-medium leading-6 text-muted-foreground">
                {message}
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-border/70 pt-4">
            <Button
              variant="ghost"
              onClick={onCancel}
              disabled={busy}
              className={btnOutline}
              autoFocus
            >
              {t("common.cancel")}
            </Button>
            <Button
              variant="ghost"
              onClick={onConfirm}
              disabled={busy}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-destructive px-5 py-2.5 text-sm font-extrabold text-destructive-foreground shadow-[0_16px_34px_-18px_rgba(0,0,0,0.85)] transition hover:-translate-y-0.5 hover:bg-destructive/90 hover:text-destructive-foreground focus-visible:ring-4 focus-visible:ring-destructive/25 disabled:translate-y-0 disabled:opacity-50"
            >
              {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
              {confirmLabel ?? t("common.confirm")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Unified dashboard loading / load-failure state. Sections render this
 * instead of zeroed stats or empty lists before their first read lands,
 * and offer a retry instead of a silently empty page when it fails.
 */
export function AdminDataGate({
  state,
  onRetry,
  error,
}: {
  state: "loading" | "error";
  onRetry?: () => void | Promise<unknown>;
  /** The actual load failure, so the message names its exact cause (#57). */
  error?: unknown;
}) {
  const { lang } = useI18n();
  const o = useOpsCopy();
  const d = useDashboardCopy();
  const [retrying, setRetrying] = useState(false);
  if (state === "loading")
    return (
      <div
        role="status"
        aria-busy="true"
        aria-label={d("liveConnecting")}
        data-premium-loading="true"
        className="min-h-[40vh] space-y-4"
      >
        <div className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 sm:p-7">
          <div
            className="absolute inset-0 bg-gradient-to-br from-copper/15 via-transparent to-secondary/50"
            aria-hidden
          />
          <div className="relative flex items-center gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground">
              <LoaderCircle
                aria-hidden
                className="size-6 animate-spin motion-reduce:animate-none"
              />
            </span>
            <div className="min-w-0 flex-1 space-y-2" aria-hidden>
              <div className="h-3 w-28 animate-pulse rounded-full bg-copper/35 motion-reduce:animate-none" />
              <div className="h-7 w-56 max-w-full animate-pulse rounded-full bg-foreground/15 motion-reduce:animate-none" />
              <div className="h-3 w-80 max-w-full animate-pulse rounded-full bg-muted-foreground/25 motion-reduce:animate-none" />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-hidden>
          {[0, 1, 2, 3].map((item) => (
            <div
              key={item}
              className="min-h-32 rounded-[1.5rem] border border-border/80 bg-gradient-to-br from-card to-secondary/50 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="h-3 w-24 animate-pulse rounded-full bg-muted-foreground/30 motion-reduce:animate-none" />
                <div className="size-10 animate-pulse rounded-2xl bg-copper/25 motion-reduce:animate-none" />
              </div>
              <div className="mt-8 h-8 w-20 animate-pulse rounded-full bg-foreground/15 motion-reduce:animate-none" />
              <div className="mt-3 h-3 w-32 animate-pulse rounded-full bg-muted-foreground/25 motion-reduce:animate-none" />
            </div>
          ))}
        </div>
        <div
          className="space-y-3 rounded-[1.75rem] border border-border/80 bg-card p-5"
          aria-hidden
        >
          {[0, 1, 2].map((item) => (
            <div
              key={item}
              className="flex items-center gap-3 rounded-2xl border border-border/60 bg-secondary/35 px-4 py-3"
            >
              <div className="size-10 shrink-0 animate-pulse rounded-2xl bg-copper/25 motion-reduce:animate-none" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-3.5 w-48 max-w-full animate-pulse rounded-full bg-foreground/15 motion-reduce:animate-none" />
                <div className="h-3 w-72 max-w-full animate-pulse rounded-full bg-muted-foreground/25 motion-reduce:animate-none" />
              </div>
              <div className="h-7 w-20 shrink-0 animate-pulse rounded-full bg-copper/20 motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <div role="alert" className="grid min-h-[40vh] place-items-center px-5 text-center">
      <div>
        <p className="text-sm text-destructive">{loadErrorMessage(lang, error)}</p>
        {onRetry && (
          <Button
            variant="ghost"
            className={btnOutline + " mt-4"}
            disabled={retrying}
            onClick={() => {
              if (retrying) return;
              setRetrying(true);
              void Promise.resolve(onRetry()).finally(() => setRetrying(false));
            }}
          >
            {retrying && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
            {o("retry")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Exact save refusal rendered under the field it blames. */
export function FieldError({ id, message }: { id: string; message?: string | undefined }) {
  return <FormError id={id} message={message} />;
}

/**
 * Edits owner text for every website language. Writing in one language and leaving the box
 * fills the empty languages automatically; the button re-translates all others from the shown one.
 */
export function LocalizedField({
  label,
  value,
  onChange,
  multiline = false,
  error,
  errorLang,
  maxLength,
}: {
  label: string;
  value: Record<Lang, string>;
  onChange: (v: Record<Lang, string>) => void;
  multiline?: boolean;
  /** Exact save refusal for this field, shown under the input. */
  error?: string | undefined;
  /** Language tab the refusal blames; the field switches to it and focuses. */
  errorLang?: SiteLang | undefined;
  /** Per-language character cap, enforced with a visible counter. */
  maxLength?: number | undefined;
}) {
  const { lang } = useI18n();
  const d = useDashboardCopy();
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const counterId = `${fieldId}-counter`;
  const [edit, setEdit] = useState<SiteLang>(() => {
    const localized = value as LocalizedText;
    if (localized[lang]?.trim()) return lang;
    // Existing records may only have a name in another language (for
    // example an inactive plan named "x" in English while the dashboard
    // is Arabic). Open on a populated language instead of a blank field
    // that makes Edit look like Add.
    const populated = (["en", "ar"] as SiteLang[]).find((code) => localized[code]?.trim());
    if (populated) return populated;
    return (
      (Object.entries(localized).find(([, text]) => text?.trim())?.[0] as SiteLang | undefined) ??
      lang
    );
  });
  // A duplicate-name refusal names its language (name.ar): open that
  // tab and put focus in the exact input that must change.
  useEffect(() => {
    if (!error) return;
    if (errorLang) setEdit(errorLang);
    const timer = setTimeout(() => document.getElementById(fieldId)?.focus(), 50);
    return () => clearTimeout(timer);
  }, [error, errorLang, fieldId]);
  const [status, setStatus] = useState<{ kind: "busy" | "done" | "error"; text: string } | null>(
    null,
  );
  // Only the primary languages (Arabic, English, the dashboard language)
  // show by default; the other site languages live behind one toggle so
  // adding a category or rate plan does not open a 43-language editor.
  const [showAllLangs, setShowAllLangs] = useState(false);
  const latest = useRef(value);
  latest.current = value;
  const focusText = useRef("");
  const rec = value as LocalizedText;
  const languageName = (code: string) =>
    new Intl.DisplayNames([intlLocale(lang)], { type: "language" }).of(code) ?? code;
  const missing = missingSiteLangs(rec);
  // Existing (or auto-translated) values above the cap stay whole and
  // visible: never silently truncated here, and the backend refuses
  // them on save. Name the offending languages up front instead.
  const overLimitLangs = maxLength
    ? Object.entries(rec)
        .filter(([, text]) => typeof text === "string" && text.length > maxLength)
        .map(([code]) => code)
    : [];
  const overLimitError =
    maxLength && overLimitLangs.length
      ? `${label} (${overLimitLangs.map(languageName).join(", ")}): ${d("saveErrorTooLong")} ${formatNumber(lang, maxLength)}`
      : undefined;
  const shownError = error ?? overLimitError;
  const extras = ALL_LANGUAGES.filter((l) => l.machine);
  const dir = ALL_LANGUAGES.find((l) => l.code === edit)?.dir ?? "ltr";

  const run = async (source: SiteLang, overwrite: boolean) => {
    const text = (latest.current as LocalizedText)[source]?.trim() ?? "";
    if (!text) {
      setStatus({ kind: "error", text: d("translateNoSource") });
      return;
    }
    const targets = translationTargets(latest.current as LocalizedText, source, overwrite);
    if (!targets.length) return;
    setStatus({ kind: "busy", text: d("translating") });
    try {
      const result = await translateWithGoogle(text, source, targets);
      // Merge into the newest value so typing that happened meanwhile is kept.
      const fresh = translationTargets(latest.current as LocalizedText, source, overwrite);
      onChange(
        mergeTranslations(
          latest.current,
          result.translations,
          overwrite ? targets : fresh,
          maxLength,
        ),
      );
      const key: DashboardKey =
        result.failed.length === 0
          ? "translatedAll"
          : result.rateLimited
            ? "translateRateLimited"
            : "translateFailed";
      setStatus({ kind: result.failed.length ? "error" : "done", text: d(key) });
    } catch {
      setStatus({ kind: "error", text: d("translateFailed") });
    }
  };
  const fieldProps = {
    id: fieldId,
    // The visible label alone does not say which language is being
    // edited after switching language tabs, so the accessible name
    // carries both; the label element still focuses the field.
    "aria-label": `${label} (${languageName(edit)})`,
    "aria-invalid": shownError ? true : undefined,
    "aria-describedby":
      [shownError ? errorId : null, maxLength ? counterId : null].filter(Boolean).join(" ") ||
      undefined,
    dir,
    className: inputCls,
    value: rec[edit] ?? "",
    onFocus: () => {
      focusText.current = rec[edit] ?? "";
    },
    onBlur: () => {
      const now = (latest.current as LocalizedText)[edit]?.trim() ?? "";
      if (now && now !== focusText.current.trim()) void run(edit, false);
    },
    ...(maxLength ? { maxLength } : {}),
    // No slice(): an existing over-limit value must not lose its tail
    // the moment the admin edits it. The maxLength attribute stops
    // fresh typing past the cap; anything still over is flagged above
    // and refused by the backend until shortened deliberately.
    onChange: (e: { target: { value: string } }) =>
      onChange({ ...value, [edit]: e.target.value } as Record<Lang, string>),
  };
  const primaryLangs = LANGUAGES.filter(
    (l) => l.code === "ar" || l.code === "en" || l.code === lang || l.code === edit,
  );
  const visibleLangs = showAllLangs ? LANGUAGES : primaryLangs;
  return (
    <section className="min-w-0 rounded-[1.5rem] border border-copper/25 bg-gradient-to-br from-card to-copper/5 p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <label htmlFor={fieldId} className="text-sm font-semibold">
          {label}
        </label>
        <span className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
          {languageName(edit)}
        </span>
      </div>
      <div
        className="-mx-1 mb-3 flex min-w-0 gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]"
        role="group"
        aria-label={languageName(edit)}
      >
        {visibleLangs.map((l) => (
          <Button
            variant="ghost"
            type="button"
            key={l.code}
            aria-pressed={edit === l.code}
            aria-label={
              missing.includes(l.code)
                ? `${languageName(l.code)}: ${d("translationMissingHint")}`
                : languageName(l.code)
            }
            onClick={() => setEdit(l.code)}
            className={`h-auto min-h-8 shrink-0 whitespace-nowrap rounded-full px-3 py-1 text-xs ${edit === l.code ? "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" : missing.includes(l.code) && (showAllLangs || error) ? "bg-destructive/10 text-destructive hover:bg-destructive/15" : "bg-secondary hover:bg-secondary/80"}`}
            title={missing.includes(l.code) ? d("translationMissingHint") : languageName(l.code)}
          >
            {languageName(l.code)}
            {missing.includes(l.code) && (showAllLangs || error) ? (
              <span className="ms-1.5 rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold">
                {d("translationMissing")}
              </span>
            ) : null}
          </Button>
        ))}
        <Button
          variant="ghost"
          type="button"
          aria-expanded={showAllLangs}
          onClick={() => setShowAllLangs((v) => !v)}
          className="h-auto min-h-8 shrink-0 whitespace-nowrap rounded-full bg-secondary px-3 py-1 text-xs hover:bg-secondary/80"
        >
          {showAllLangs ? d("hideExtraLanguages") : d("showAllLanguages")}
        </Button>
        {showAllLangs && (
          <select
            aria-label={d("moreLanguages")}
            aria-describedby={missing.length > 0 ? `${fieldId}-missing-languages` : undefined}
            title={missing.length > 0 ? d("translationMissingHint") : undefined}
            value={isExtraLang(edit) ? edit : ""}
            onChange={(e) => e.target.value && setEdit(e.target.value as SiteLang)}
            className={`min-h-8 min-w-40 shrink-0 rounded-full border border-input px-3 text-xs ${isExtraLang(edit) ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"}`}
          >
            <option value="">
              {d("moreLanguages")} ({formatNumber(lang, extras.length)})
            </option>
            {extras.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
                {missing.includes(l.code) ? ` (${d("translationMissing")})` : ""}
              </option>
            ))}
          </select>
        )}
      </div>
      {missing.length > 0 && (
        <p
          id={`${fieldId}-missing-languages`}
          className="mb-3 flex items-start gap-1.5 text-xs leading-5 text-destructive"
        >
          <span className="mt-0.5 rounded-full bg-destructive/15 px-1.5 py-0.5 text-[10px] font-semibold">
            {d("translationMissing")}
          </span>
          <span>{d("translationMissingHint")}</span>
        </p>
      )}
      {multiline ? (
        <textarea rows={4} {...fieldProps} className={`${inputCls} min-h-28 resize-y leading-6`} />
      ) : (
        <input {...fieldProps} />
      )}
      {maxLength ? (
        <p
          id={counterId}
          className={`mt-1 text-end text-[11px] tabular-nums ${(rec[edit] ?? "").length > maxLength ? "font-semibold text-destructive" : "text-muted-foreground"}`}
        >
          {formatNumber(lang, (rec[edit] ?? "").length)} / {formatNumber(lang, maxLength)}
        </p>
      ) : null}
      <FieldError id={errorId} message={shownError} />
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-w-0 flex-1 text-xs leading-5 text-muted-foreground">
          {d("translateNote")}
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={status?.kind === "busy" || !rec[edit]?.trim()}
          onClick={() => void run(edit, true)}
          className="min-h-9 shrink-0 gap-1.5 self-start whitespace-nowrap px-3 py-1.5 text-xs sm:self-auto"
        >
          {status?.kind === "busy" ? (
            <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
          ) : (
            <Languages aria-hidden className="size-3.5" />
          )}
          {d("autoTranslate")}
        </Button>
      </div>
      {(status !== null || ((showAllLangs || error) && missing.length > 0)) && (
        <div className="mt-3 space-y-1 rounded-lg bg-background/70 px-3 py-2">
          {status && (
            <p
              role={status.kind === "error" ? "alert" : "status"}
              className={`text-xs leading-5 ${status.kind === "error" ? "text-destructive" : "text-muted-foreground"}`}
            >
              {status.text}
            </p>
          )}
          {(showAllLangs || error) && missing.length > 0 && status?.kind !== "busy" && (
            <p className="break-words text-xs leading-5 text-destructive">
              {d("stillEmpty")} {dashboardCount(lang, missing.length, "languagesCount")}:{" "}
              {missing.slice(0, 6).map(languageName).join(", ")}
              {missing.length > 6 ? "…" : ""}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

export function Toast({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
}) {
  if (!message) return null;
  return (
    <div
      className="premium-admin-toast fixed inset-x-4 bottom-4 z-[70] flex max-w-[calc(100vw-2rem)] items-center gap-3 overflow-hidden rounded-[1.25rem] border border-copper/40 bg-gradient-to-br from-card via-background to-secondary/80 px-4 py-3 text-sm font-bold text-foreground shadow-[0_28px_70px_-30px_rgba(0,0,0,0.9)] ring-1 ring-foreground/10 backdrop-blur-xl sm:inset-x-auto sm:end-4 sm:w-auto sm:max-w-md"
      role="status"
      aria-live="polite"
    >
      <span
        aria-hidden
        className="grid size-9 shrink-0 place-items-center rounded-full bg-emerald-600 text-white shadow-md"
      >
        <CheckCircle2 className="size-5" />
      </span>
      <span className="min-w-0 flex-1 break-words leading-5">{message}</span>
      {actionLabel && onAction && (
        <Button
          variant="ghost"
          type="button"
          onClick={onAction}
          className="h-auto min-h-9 shrink-0 rounded-full bg-primary px-3.5 py-1.5 text-sm font-extrabold text-primary-foreground shadow-md transition hover:-translate-y-0.5 hover:bg-primary/90 hover:text-primary-foreground focus-visible:ring-4 focus-visible:ring-copper/25"
        >
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState("");
  const [action, setAction] = useState<{ label: string; run: () => void } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = (m: string, act?: { label: string; run: () => void }) => {
    if (timer.current) clearTimeout(timer.current);
    setMsg(m);
    setAction(act ?? null);
    timer.current = setTimeout(
      () => {
        setMsg("");
        setAction(null);
      },
      act ? 8000 : 2500,
    );
  };
  const runAction = () => {
    const act = action;
    setMsg("");
    setAction(null);
    act?.run();
  };
  return { msg, show, actionLabel: action?.label, runAction };
}

export function emptyL(): Record<Lang, string> {
  return { ar: "", en: "", fr: "", de: "", it: "", es: "", ru: "" };
}
