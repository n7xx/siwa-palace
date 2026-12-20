import { useEffect, useState } from "react";
import { Check, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ALL_LANGUAGES, useI18n, type SiteLang } from "@/lib/i18n";
import { flagUrl, loadFlagUrl } from "@/lib/flag-assets";
import { useCopy } from "@/lib/site-copy";
import { useInterfaceCopy } from "@/lib/interface-copy";

const SUGGESTED: SiteLang[] = ["en", "ar", "fr", "de", "it", "es", "ru"];

function Flag({ code }: { code: string }) {
  const [loaded, setLoaded] = useState<{ code: string; src: string | undefined }>(() => ({
    code,
    src: flagUrl(code),
  }));
  const src = loaded.code === code ? loaded.src : flagUrl(code);
  useEffect(() => {
    if (flagUrl(code)) return;
    let live = true;
    void loadFlagUrl(code).then((url) => {
      if (live) setLoaded({ code, src: url });
    });
    return () => {
      live = false;
    };
  }, [code]);
  if (!src) return <span className="size-[22px] shrink-0" aria-hidden />;
  return (
    <img
      src={src}
      alt=""
      width={22}
      height={22}
      loading="lazy"
      className="size-[22px] shrink-0 rounded-full border border-border object-cover"
    />
  );
}

function LanguageOption({
  code,
  label,
  flag,
  active,
  onPick,
}: {
  code: SiteLang;
  label: string;
  flag: string;
  active: boolean;
  onPick: (c: SiteLang) => void;
}) {
  return (
    <Button
      variant="ghost"
      type="button"
      lang={code}
      onClick={() => onPick(code)}
      aria-current={active ? "true" : undefined}
      className={`flex min-h-12 w-full items-center justify-start gap-3 rounded-lg px-3 text-start text-sm transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring ${active ? "bg-secondary font-medium text-copper" : ""}`}
    >
      <Flag code={flag} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {active && <Check className="size-4 shrink-0 text-copper" aria-hidden />}
    </Button>
  );
}

/** Booking-style language window with suggested and full language lists. */
export function LanguagePickerDialog({
  className = "",
  initialOpen = false,
}: {
  className?: string;
  /** Open immediately on mount (used when the dialog chunk is lazy-loaded on first click). */
  initialOpen?: boolean;
}) {
  const { lang, setLang } = useI18n();
  const c = useCopy();
  const ui = useInterfaceCopy();
  const [open, setOpen] = useState(initialOpen);
  const current =
    ALL_LANGUAGES.find((l) => l.code === lang) ?? ALL_LANGUAGES.find((l) => l.code === "en");
  if (!current) return null;
  const pickLang = (code: SiteLang) => {
    setLang(code);
    setOpen(false);
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          aria-label={`${current.label}, ${c("common.language")}`}
          title={c("common.language")}
          className={`h-11 gap-2 rounded-lg border border-current/25 px-2.5 text-xs text-current hover:bg-current/10 hover:text-current ${className}`}
        >
          <Flag code={current.flag} />
          <span className="max-w-24 truncate">{current.label}</span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100dvh-1rem)] max-w-5xl gap-0 overflow-hidden p-0 sm:max-h-[calc(100dvh-2rem)]">
        <DialogHeader className="shrink-0 border-b border-copper/25 bg-gradient-to-br from-copper/20 via-card to-secondary/70 px-4 py-5 pe-16 text-start sm:px-6 sm:pe-16">
          <DialogTitle className="flex items-center gap-2 font-display text-2xl">
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg"
            >
              <Globe className="size-5" />
            </span>
            {c("common.language")}
          </DialogTitle>
        </DialogHeader>
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-gutter:stable] sm:px-6"
          tabIndex={0}
        >
          <section aria-label={ui("Suggested")}>
            <h3 className="mb-2 text-sm font-semibold">{ui("Suggested")}</h3>
            <div className="grid grid-cols-2 gap-1 md:grid-cols-4">
              {SUGGESTED.map((code) => {
                const l = ALL_LANGUAGES.find((x) => x.code === code);
                return l ? (
                  <LanguageOption key={code} {...l} active={lang === code} onPick={pickLang} />
                ) : null;
              })}
            </div>
          </section>
          <section aria-label={ui("All languages")} className="mt-4">
            <h3 className="mb-2 text-sm font-semibold">{ui("All languages")}</h3>
            <div className="grid grid-cols-2 gap-1 md:grid-cols-4">
              {ALL_LANGUAGES.map((l) => (
                <LanguageOption key={l.code} {...l} active={lang === l.code} onPick={pickLang} />
              ))}
            </div>
          </section>
          <p className="mt-4 border-t border-border pt-3 text-xs leading-relaxed text-muted-foreground">
            {ui("Machine translation note")}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
