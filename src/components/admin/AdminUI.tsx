import { Button } from "@/components/ui/button";
import { FormError } from "@/components/FormError";
import { formatNumber, isExtraLang, intlLocale, type SiteLang } from "@/lib/locales";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Languages, LoaderCircle } from "lucide-react";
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
  "w-full min-h-12 rounded-2xl border border-input bg-card px-3.5 py-2.5 text-sm font-semibold text-foreground shadow-inner outline-none transition placeholder:font-medium placeholder:text-muted-foreground hover:border-copper/45 focus:border-copper focus:ring-4 focus:ring-copper/20 disabled:cursor-not-allowed disabled:opacity-60";
export const btnPrimary =
  "min-h-11 rounded-full bg-gradient-to-br from-primary to-copper px-5 py-2.5 text-sm font-extrabold text-primary-foreground shadow-[0_14px_34px_-18px_rgba(0,0,0,0.75)] transition hover:-translate-y-0.5 hover:text-primary-foreground hover:shadow-[0_20px_42px_-20px_rgba(0,0,0,0.8)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-copper/25 disabled:translate-y-0 disabled:opacity-50";
export const btnOutline =
  "min-h-11 rounded-full border border-border bg-card px-4 py-2 text-sm font-extrabold text-foreground shadow-sm transition hover:-translate-y-0.5 hover:border-copper/60 hover:bg-copper/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-copper/20 disabled:translate-y-0 disabled:opacity-50";
export const btnDanger =
  "min-h-11 rounded-full border border-destructive/45 bg-destructive/5 px-4 py-2 text-sm font-extrabold text-destructive shadow-sm transition hover:-translate-y-0.5 hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-destructive/20 disabled:translate-y-0 disabled:opacity-50";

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
        className="admin-shell max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-3xl gap-0 overflow-hidden rounded-[1.75rem] border-copper/25 p-0 shadow-[0_34px_100px_-42px_rgba(0,0,0,0.9)] sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)]"
      >
        <div className="z-10 shrink-0 border-b border-copper/20 bg-gradient-to-br from-copper/15 via-card to-background px-5 py-5 pe-16 shadow-sm sm:px-6 sm:pe-16">
          <DialogTitle className="break-words text-xl font-extrabold leading-7 sm:text-2xl">
            {title}
          </DialogTitle>
          {subtitle && (
            <p
              dir="ltr"
              className="mt-0.5 truncate text-start font-mono text-xs text-muted-foreground"
            >
              {subtitle}
            </p>
          )}
        </div>
        <div
          className="admin-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-gutter:stable] sm:p-6"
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
        className="admin-shell max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-md gap-0 overflow-hidden rounded-[1.75rem] border-copper/25 p-0 shadow-[0_34px_100px_-42px_rgba(0,0,0,0.9)] sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100%-2rem)]"
      >
        <DialogTitle className="sr-only">{t("common.confirm")}</DialogTitle>
        <div className="admin-scroll min-h-0 overflow-y-auto overscroll-contain p-6 pe-16">
          <p className="rounded-2xl border border-copper/20 bg-gradient-to-br from-copper/10 via-background/70 to-card px-4 py-3.5 text-sm font-semibold leading-6 shadow-inner">
            {message}
          </p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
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
              className="min-h-11 rounded-full bg-destructive px-5 py-2.5 text-sm font-extrabold text-destructive-foreground shadow-[0_14px_34px_-18px_rgba(0,0,0,0.75)] transition hover:-translate-y-0.5 hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-destructive/25 disabled:translate-y-0 disabled:opacity-50"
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
  const [retrying, setRetrying] = useState(false);
  if (state === "loading")
    return (
      <div
        role="status"
        aria-busy="true"
        className="grid min-h-[40vh] place-items-center px-5 text-sm text-muted-foreground"
      >
        <span className="grid size-16 place-items-center rounded-[1.25rem] border border-copper/25 bg-gradient-to-br from-copper/15 via-card to-background text-copper shadow-[0_22px_55px_-30px_rgba(0,0,0,0.85)]">
          <LoaderCircle aria-hidden className="size-7 animate-spin" />
        </span>
      </div>
    );
  return (
    <div role="alert" className="grid min-h-[40vh] place-items-center px-5 text-center">
      <div className="w-full max-w-lg rounded-[1.75rem] border border-destructive/30 bg-gradient-to-br from-destructive/10 via-card to-background px-6 py-8 shadow-[0_28px_80px_-42px_rgba(0,0,0,0.85)]">
        <p className="text-sm font-bold leading-6 text-destructive">
          {loadErrorMessage(lang, error)}
        </p>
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
    <section className="min-w-0 rounded-[1.5rem] border border-border/80 bg-gradient-to-br from-card to-background/60 p-4 shadow-inner sm:p-5">
      <div className="mb-3 flex min-w-0 flex-wrap items-center justify-between gap-2">
        <label htmlFor={fieldId} className="text-sm font-semibold">
          {label}
        </label>
        <span className="rounded-full border border-copper/25 bg-copper/10 px-3 py-1 text-[11px] font-extrabold text-copper shadow-sm">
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
            className={`h-auto min-h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-extrabold shadow-sm transition hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-copper ${edit === l.code ? "border-primary bg-gradient-to-br from-primary to-copper text-primary-foreground hover:text-primary-foreground" : missing.includes(l.code) && (showAllLangs || error) ? "border-destructive/30 bg-destructive/10 text-destructive hover:bg-destructive/15" : "border-border bg-card hover:border-copper/50 hover:bg-copper/10"}`}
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
          className="h-auto min-h-9 shrink-0 whitespace-nowrap rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:border-copper/50 hover:bg-copper/10 focus-visible:ring-2 focus-visible:ring-copper"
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
        <div className="mt-3 space-y-1 rounded-2xl border border-border/80 bg-background/70 px-3.5 py-2.5 shadow-inner">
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
      className="fixed bottom-4 end-4 z-[70] flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-[1.25rem] border border-copper/40 bg-ink px-4 py-3 text-sm font-bold text-background shadow-[0_28px_80px_-32px_rgba(0,0,0,0.9)]"
      role="status"
    >
      <span>{message}</span>
      {actionLabel && onAction && (
        <Button
          variant="ghost"
          type="button"
          onClick={onAction}
          className="h-auto min-h-9 shrink-0 rounded-full border border-background/25 px-3 py-1.5 text-sm font-extrabold text-background shadow-sm transition hover:-translate-y-0.5 hover:bg-background/15 hover:text-background focus-visible:ring-2 focus-visible:ring-copper"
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
