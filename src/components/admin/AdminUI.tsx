import { Button } from "@/components/ui/button";
import { formatNumber, isExtraLang, intlLocale, type SiteLang } from "@/lib/locales";
import { useId, useRef, useState, type ReactNode } from "react";
import { Languages, LoaderCircle } from "lucide-react";
import { ALL_LANGUAGES, LANGUAGES, useI18n } from "@/lib/i18n";
import { dashboardCount, useDashboardCopy, type DashboardKey } from "@/lib/dashboard-copy";
import { useOpsCopy } from "@/lib/ops-copy";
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
  "w-full min-h-11 rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring";
export const btnPrimary =
  "min-h-10 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground disabled:opacity-50";
export const btnOutline =
  "min-h-10 rounded-md border border-input bg-card px-3 py-1.5 text-sm text-foreground hover:bg-secondary";
export const btnDanger =
  "min-h-10 rounded-md border border-destructive/50 px-3 py-1.5 text-sm text-destructive hover:bg-destructive hover:text-destructive-foreground";

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        className="admin-shell max-h-[90svh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto p-0"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <DialogTitle className="pe-8 text-xl font-semibold">{title}</DialogTitle>
        </div>
        <div className="p-5">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({
  message,
  onConfirm,
  onCancel,
  busy = false,
}: {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  /** While the confirmed action runs: no double-confirm, no dismiss. */
  busy?: boolean;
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
        className="admin-shell w-[calc(100%-2rem)] max-w-sm"
      >
        <DialogTitle className="sr-only">{t("common.confirm")}</DialogTitle>
        <p className="text-sm">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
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
            className="rounded-sm bg-destructive px-4 py-1.5 text-sm text-destructive-foreground disabled:opacity-50"
          >
            {busy && <LoaderCircle aria-hidden className="size-4 animate-spin" />}
            {t("common.confirm")}
          </Button>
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
}: {
  state: "loading" | "error";
  onRetry?: () => void | Promise<unknown>;
}) {
  const dc = useDashboardCopy();
  const o = useOpsCopy();
  const [retrying, setRetrying] = useState(false);
  if (state === "loading")
    return (
      <div
        role="status"
        aria-busy="true"
        className="grid min-h-[40vh] place-items-center text-sm text-muted-foreground"
      >
        <LoaderCircle aria-hidden className="size-6 animate-spin" />
      </div>
    );
  return (
    <div role="alert" className="grid min-h-[40vh] place-items-center px-5 text-center">
      <div>
        <p className="text-sm text-destructive">{dc("loadError")}</p>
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

/**
 * Edits owner text for every website language. Writing in one language and leaving the box
 * fills the empty languages automatically; the button re-translates all others from the shown one.
 */
export function LocalizedField({
  label,
  value,
  onChange,
  multiline = false,
}: {
  label: string;
  value: Record<Lang, string>;
  onChange: (v: Record<Lang, string>) => void;
  multiline?: boolean;
}) {
  const { lang } = useI18n();
  const d = useDashboardCopy();
  const fieldId = useId();
  const [edit, setEdit] = useState<SiteLang>(lang);
  const [status, setStatus] = useState<{ kind: "busy" | "done" | "error"; text: string } | null>(
    null,
  );
  const latest = useRef(value);
  latest.current = value;
  const focusText = useRef("");
  const rec = value as LocalizedText;
  const languageName = (code: string) =>
    new Intl.DisplayNames([intlLocale(lang)], { type: "language" }).of(code) ?? code;
  const missing = missingSiteLangs(rec);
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
      onChange(mergeTranslations(latest.current, result.translations, overwrite ? targets : fresh));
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
    onChange: (e: { target: { value: string } }) =>
      onChange({ ...value, [edit]: e.target.value } as Record<Lang, string>),
  };
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={fieldId} className="text-sm font-medium">
          {label}
        </label>
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label={languageName(edit)}
        >
          {LANGUAGES.map((l) => (
            <Button
              variant="ghost"
              type="button"
              key={l.code}
              aria-pressed={edit === l.code}
              onClick={() => setEdit(l.code)}
              className={`h-auto rounded-sm px-1.5 py-0.5 text-[11px] uppercase ${edit === l.code ? "bg-primary text-primary-foreground" : missing.includes(l.code) ? "bg-destructive/10 text-destructive" : "bg-secondary"}`}
              title={languageName(l.code)}
            >
              {languageName(l.code)}
              {missing.includes(l.code) ? "!" : ""}
            </Button>
          ))}
          <select
            aria-label={d("moreLanguages")}
            value={isExtraLang(edit) ? edit : ""}
            onChange={(e) => e.target.value && setEdit(e.target.value as SiteLang)}
            className={`min-h-7 rounded-sm border border-input px-1.5 text-[11px] ${isExtraLang(edit) ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"}`}
          >
            <option value="">
              {d("moreLanguages")} ({formatNumber(lang, extras.length)})
            </option>
            {extras.map((l) => (
              <option key={l.code} value={l.code}>
                {l.label}
                {missing.includes(l.code) ? " !" : ""}
              </option>
            ))}
          </select>
        </div>
      </div>
      {multiline ? <textarea rows={3} {...fieldProps} /> : <input {...fieldProps} />}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-muted-foreground">{d("translateNote")}</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={status?.kind === "busy" || !rec[edit]?.trim()}
          onClick={() => void run(edit, true)}
          className="h-auto min-h-8 gap-1.5 whitespace-normal px-2.5 py-1 text-xs"
        >
          {status?.kind === "busy" ? (
            <LoaderCircle aria-hidden className="size-3.5 animate-spin" />
          ) : (
            <Languages aria-hidden className="size-3.5" />
          )}
          {d("autoTranslate")}
        </Button>
      </div>
      {status && (
        <p
          role={status.kind === "error" ? "alert" : "status"}
          className={`mt-1 text-[11px] ${status.kind === "error" ? "text-destructive" : "text-muted-foreground"}`}
        >
          {status.text}
        </p>
      )}
      {missing.length > 0 && status?.kind !== "busy" && (
        <p className="mt-1 text-[11px] text-destructive">
          {d("stillEmpty")} {dashboardCount(lang, missing.length, "languagesCount")}:{" "}
          {missing.slice(0, 6).map(languageName).join(", ")}
          {missing.length > 6 ? "…" : ""}
        </p>
      )}
    </div>
  );
}

export function Toast({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div
      className="fixed bottom-4 end-4 z-[70] rounded-sm bg-ink px-4 py-2.5 text-sm text-background shadow-lg"
      role="status"
    >
      {message}
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState("");
  const show = (m: string) => {
    setMsg(m);
    setTimeout(() => setMsg(""), 2500);
  };
  return { msg, show };
}

export function emptyL(): Record<Lang, string> {
  return { ar: "", en: "", fr: "", de: "", it: "", es: "", ru: "" };
}
