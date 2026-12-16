import type { LucideIcon } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

export type FaqEntry = { id: string; question: string; answer: string };

export function FaqGroup({
  id,
  title,
  icon: Icon,
  entries,
  initiallyOpen = false,
}: {
  id: string;
  title: string;
  icon: LucideIcon;
  entries: FaqEntry[];
  initiallyOpen?: boolean;
}) {
  if (!entries.length) return null;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="faq-topic min-w-0 scroll-mt-40">
      <div className="flex items-center gap-3 border-b border-copper/60 pb-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary/50 text-primary">
          <Icon size={20} strokeWidth={1.6} aria-hidden />
        </span>
        <h2 id={`${id}-title`} className="min-w-0 flex-1 text-lg font-medium">
          {title}
        </h2>
        <span className="text-sm tabular-nums text-muted-foreground" aria-hidden>
          {String(entries.length).padStart(2, "0")}
        </span>
      </div>
      <Accordion type="multiple" defaultValue={initiallyOpen && entries[0] ? [entries[0].id] : []}>
        {entries.map((entry) => (
          <AccordionItem value={entry.id} key={entry.id} className="border-border">
            <AccordionTrigger className="faq-question gap-5 py-6 text-start font-body text-lg font-medium leading-relaxed text-foreground hover:no-underline sm:text-xl">
              <span className="min-w-0">{entry.question}</span>
            </AccordionTrigger>
            <AccordionContent className="max-w-3xl pb-7 pe-8 text-base leading-relaxed text-muted-foreground">
              {entry.answer}
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </section>
  );
}
