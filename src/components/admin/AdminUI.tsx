import { Button } from "@/components/ui/button";
import { isExtraLang } from "@/lib/locales";
import { useState, type ReactNode } from "react";
import { LANGUAGES, useI18n, missingLangs } from "@/lib/i18n";
import type { Lang } from "@/lib/types";
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';

export const inputCls = "w-full min-h-11 rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring";
export const btnPrimary = "min-h-10 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground disabled:opacity-50";
export const btnOutline = "min-h-10 rounded-md border border-input bg-card px-3 py-1.5 text-sm text-foreground hover:bg-secondary";
export const btnDanger = "min-h-10 rounded-md border border-destructive/50 px-3 py-1.5 text-sm text-destructive hover:bg-destructive hover:text-destructive-foreground";

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
      <DialogContent aria-describedby={undefined} className="admin-shell max-h-[90svh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto p-0">
        <div className="flex items-center justify-between border-b border-border px-5 py-3">
          <DialogTitle className="pe-8 text-xl font-semibold">{title}</DialogTitle>
        </div>
        <div className="p-5">{children}</div>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({ message, onConfirm, onCancel }: { message: string; onConfirm: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog open onOpenChange={open => { if (!open) onCancel(); }}>
      <DialogContent role="alertdialog" aria-describedby={undefined} className="admin-shell w-[calc(100%-2rem)] max-w-sm">
        <DialogTitle className="sr-only">{t('common.confirm')}</DialogTitle>
        <p className="text-sm">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel} className={btnOutline} autoFocus>{t("common.cancel")}</Button>
          <Button variant="ghost" onClick={onConfirm} className="rounded-sm bg-destructive px-4 py-1.5 text-sm text-destructive-foreground">{t("common.confirm")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Edits a Record<Lang,string> one language at a time and flags missing translations. */
export function LocalizedField({
  label, value, onChange, multiline = false,
}: { label: string; value: Record<Lang, string>; onChange: (v: Record<Lang, string>) => void; multiline?: boolean }) {
  const { t, lang } = useI18n();
  const [edit, setEdit] = useState<Lang>(isExtraLang(lang) ? "en" : lang);
  const languageName = (code: Lang) => new Intl.DisplayNames([lang], { type: "language" }).of(code) ?? code;
  const missing = missingLangs(value);
  return (
    <div>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={t("admin.editLanguage")}>
          {LANGUAGES.map((l) => (
            <Button variant="ghost" type="button" key={l.code} onClick={() => setEdit(l.code)}
              className={`rounded-sm px-1.5 py-0.5 text-[11px] uppercase ${edit === l.code ? "bg-primary text-primary-foreground" : missing.includes(l.code) ? "bg-destructive/10 text-destructive" : "bg-secondary"}`}
              title={missing.includes(l.code) ? t("admin.missingTranslation") : languageName(l.code)}>
              {languageName(l.code)}{missing.includes(l.code) ? "!" : ""}
            </Button>
          ))}
        </div>
      </div>
      {multiline ? (
        <textarea rows={3} dir={edit === "ar" ? "rtl" : "ltr"} className={inputCls} value={value[edit] ?? ""} onChange={(e) => onChange({ ...value, [edit]: e.target.value })} />
      ) : (
        <input dir={edit === "ar" ? "rtl" : "ltr"} className={inputCls} value={value[edit] ?? ""} onChange={(e) => onChange({ ...value, [edit]: e.target.value })} />
      )}
      {missing.length > 0 && (
        <p className="mt-1 text-[11px] text-destructive">{t("admin.missingTranslation")}: {missing.map(languageName).join(", ")}</p>
      )}
    </div>
  );
}

export function Toast({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="fixed bottom-4 end-4 z-[70] rounded-sm bg-ink px-4 py-2.5 text-sm text-background shadow-lg" role="status">
      {message}
    </div>
  );
}

export function useToast() {
  const [msg, setMsg] = useState("");
  const show = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };
  return { msg, show };
}

export function emptyL(): Record<Lang, string> {
  return { ar: "", en: "", fr: "", de: "", it: "", es: "", ru: "" };
}
