import { useState } from "react";
import { Clock, Check, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useI18n } from "@/lib/i18n";
import type { Lang } from "@/lib/types";
import { isExtraLang, tx } from "@/lib/locales";

const copy: Record<Lang, { hour: string; minute: string; done: string; clear: string }> = {
  en: { hour: "Hour", minute: "Minute", done: "Apply time", clear: "Clear" },
  ar: { hour: "الساعة", minute: "الدقيقة", done: "تأكيد الوقت", clear: "مسح" },
  fr: { hour: "Heure", minute: "Minute", done: "Confirmer", clear: "Effacer" },
  de: { hour: "Stunde", minute: "Minute", done: "Übernehmen", clear: "Löschen" },
  it: { hour: "Ora", minute: "Minuto", done: "Conferma", clear: "Cancella" },
  es: { hour: "Hora", minute: "Minuto", done: "Confirmar", clear: "Borrar" },
  ru: { hour: "Час", minute: "Минута", done: "Применить", clear: "Очистить" },
};
const pad = (n: number) => String(n).padStart(2, "0");

export function ArrivalTimePicker({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const { lang } = useI18n();
  const c = isExtraLang(lang)
    ? {
        hour: tx(lang, copy.en.hour),
        minute: tx(lang, copy.en.minute),
        done: tx(lang, copy.en.done),
        clear: tx(lang, copy.en.clear),
      }
    : copy[lang];
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value || "14:00");
  const [hour = "14", minute = "00"] = draft.split(":");
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) setDraft(value || "14:00");
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          aria-label={label}
          className="mt-1 h-11 w-full justify-between rounded-lg border-input bg-card px-3 text-sm font-normal shadow-none hover:border-copper hover:bg-secondary focus-visible:ring-copper"
        >
          <span dir="ltr" className={value ? "tabular-nums" : "text-muted-foreground"}>
            {value || "— : —"}
          </span>
          <Clock className="size-4 text-copper" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        collisionPadding={12}
        aria-label={label}
        dir={lang === "ar" ? "rtl" : "ltr"}
        className="w-72 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-xl border-border bg-card p-0 text-card-foreground shadow-lg"
      >
        <div className="flex items-center gap-2 border-b border-border bg-secondary/50 px-4 py-3 text-sm font-medium">
          <Clock className="size-4 text-copper" />
          {label}
        </div>
        <div
          className="py-4 text-center text-3xl font-medium tabular-nums"
          dir="ltr"
          aria-live="polite"
        >
          {draft}
        </div>
        <div className="grid grid-cols-2 gap-3 px-4 pb-4" dir="ltr">
          {[
            {
              label: c.hour,
              count: 24,
              selected: hour,
              change: (n: string) => setDraft(`${n}:${minute}`),
            },
            {
              label: c.minute,
              count: 60,
              selected: minute,
              change: (n: string) => setDraft(`${hour}:${n}`),
            },
          ].map((column) => (
            <div key={column.label}>
              <p className="mb-2 text-center text-xs text-muted-foreground">{column.label}</p>
              <div
                role="group"
                aria-label={column.label}
                className="h-44 overflow-y-auto overscroll-contain rounded-lg border border-border bg-secondary/30 p-1"
              >
                {Array.from({ length: column.count }, (_, i) => pad(i)).map((n) => (
                  <Button
                    key={n}
                    type="button"
                    variant="ghost"
                    aria-pressed={column.selected === n}
                    ref={(node) => {
                      if (node && column.selected === n && open)
                        node.parentElement?.scrollTo({
                          top: node.offsetTop - node.parentElement.offsetTop - 60,
                        });
                    }}
                    onClick={() => column.change(n)}
                    className="mb-1 h-9 w-full rounded-md font-normal tabular-nums aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                  >
                    {n}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border p-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange("");
              setOpen(false);
            }}
          >
            <RotateCcw className="size-3.5" />
            {c.clear}
          </Button>
          <Button
            type="button"
            variant="hospitality"
            size="sm"
            onClick={() => {
              onChange(draft);
              setOpen(false);
            }}
          >
            <Check className="size-3.5" />
            {c.done}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
