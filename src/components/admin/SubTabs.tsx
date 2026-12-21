import { useState } from "react";

export function useSubTab<T extends string>(initial: T) {
  return useState<T>(initial);
}

export function SubTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="sticky top-16 z-30 -mx-1 flex gap-2 overflow-x-auto rounded-2xl border border-copper/30 bg-card/95 p-2 shadow-sm backdrop-blur [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={
            "min-h-11 shrink-0 rounded-xl px-4 text-sm font-extrabold transition " +
            (value === t.id
              ? "bg-primary text-primary-foreground shadow"
              : "bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground")
          }
        >
          {t.label}
          {typeof t.count === "number" && (
            <span className="ms-2 rounded-full bg-black/15 px-2 py-0.5 text-xs tabular-nums">
              {t.count}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
