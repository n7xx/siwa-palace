import { Link } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";

export function InboxTabs({ active }: { active: "messages" | "support" }) {
  const { lang } = useI18n();
  const ar = lang === "ar";
  const tabs = [
    {
      id: "messages" as const,
      to: "/admin/messages",
      label: ar ? "رسائل الحجوزات" : "Booking messages",
    },
    { id: "support" as const, to: "/admin/support", label: ar ? "شات الدعم" : "Support chat" },
  ];
  return (
    <div
      role="tablist"
      aria-label={ar ? "صندوق الوارد" : "Inbox"}
      className="mb-4 flex gap-2 overflow-x-auto rounded-2xl border border-copper/30 bg-card/95 p-2 shadow-sm [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((t) => (
        <Link
          key={t.id}
          to={t.to}
          role="tab"
          aria-selected={active === t.id}
          className={
            "flex min-h-11 shrink-0 items-center rounded-xl px-4 text-sm font-extrabold transition " +
            (active === t.id
              ? "bg-primary text-primary-foreground shadow"
              : "bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground")
          }
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
