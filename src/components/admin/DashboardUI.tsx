import { useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import type { ReservationStatus } from "@/lib/booking/types";
import { retryLiveNow, useLiveState } from "@/lib/backend/realtime";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useI18n } from "@/lib/i18n";
import { formatNumber } from "@/lib/locales";

type Icon = ComponentType<{ size?: number; className?: string }>;

/** Page title row: optional eyebrow, title, one-line description and actions. */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div
      data-premium-page-header="true"
      className="relative rounded-[1.75rem] border border-border/80 bg-card p-5 sm:p-7"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-br from-copper/20 via-transparent to-secondary/60"
      />
      <div className="relative grid gap-4 sm:flex sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-copper">
            Siwa Palace
          </p>
          {eyebrow && (
            <p className="mt-2 inline-flex max-w-full items-center rounded-full border border-copper/30 bg-copper/10 px-3 py-1 text-[11px] font-bold text-copper">
              {eyebrow}
            </p>
          )}
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
          {description && (
            <p className="mt-1.5 max-w-2xl text-sm font-medium text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {actions && (
          <div className="flex shrink-0 flex-wrap gap-2 [&>a]:min-h-11 [&>a]:rounded-full [&>a]:px-5 [&>a]:font-bold [&>a]:transition [&>button]:min-h-11 [&>button]:rounded-full [&>button]:px-5 [&>button]:font-bold [&>button]:transition [&>div>a]:min-h-11 [&>div>a]:rounded-full [&>div>a]:px-5 [&>div>a]:font-bold [&>div>a]:transition [&>div>button]:min-h-11 [&>div>button]:rounded-full [&>div>button]:px-5 [&>div>button]:font-bold [&>div>button]:transition">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}

const tones = {
  primary: "bg-primary/12 text-primary",
  success: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
  copper: "bg-copper/15 text-copper",
  danger: "bg-destructive/12 text-destructive",
  neutral: "bg-secondary text-secondary-foreground",
} as const;
export type Tone = keyof typeof tones;

/** Metric tile with icon, big number and an optional hint or progress bar. */
export function StatCard({
  label,
  value,
  hint,
  icon: I,
  tone = "primary",
  progress,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon: Icon;
  tone?: Tone;
  progress?: number;
}) {
  return (
    <div
      data-stat-card="compact"
      className="group relative flex h-full min-h-32 flex-col overflow-hidden rounded-[1.5rem] border border-border bg-card p-4 text-card-foreground transition duration-200 hover:border-copper/45"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-primary via-copper to-primary/40"
      />
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 text-xs font-bold uppercase leading-5 tracking-wide text-muted-foreground">
          {label}
        </p>
        <span
          className={`grid size-10 shrink-0 place-items-center rounded-2xl border border-border/70 ${tones[tone]}`}
        >
          <I size={20} />
        </span>
      </div>
      <p className="mt-auto min-w-0 pt-3 text-[2rem] font-extrabold leading-none tracking-tight tabular-nums">
        <bdi className="block break-words">{value}</bdi>
      </p>
      {progress !== undefined && (
        <div
          className="mt-3 h-2.5 overflow-hidden rounded-full border border-border/70 bg-secondary"
          aria-hidden
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-primary to-copper transition-[width] duration-500"
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>
      )}
      {hint && (
        <p className="mt-2 break-words text-xs font-semibold leading-5 text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

/** Titled surface used for every dashboard block. */
export function Panel({
  title,
  icon: I,
  action,
  children,
  className = "",
  bodyClassName = "p-5",
}: {
  title?: ReactNode;
  icon?: Icon;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <div className={`admin-card min-w-0 max-w-full overflow-hidden rounded-[1.75rem] ${className}`}>
      {(title || action) && (
        <div className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-border/80 bg-gradient-to-br from-copper/10 via-transparent to-secondary/50 px-5 py-3">
          <h2 className="flex min-w-0 items-center gap-3 truncate text-[15px] font-extrabold tracking-tight">
            {I && (
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground">
                <I size={18} aria-hidden />
              </span>
            )}
            {title}
          </h2>
          {action && (
            <div className="[&>button]:min-h-11 [&>button]:rounded-full [&>button]:px-4 [&>button]:font-bold [&>button]:transition">
              {action}
            </div>
          )}
        </div>
      )}
      <div className={`min-w-0 max-w-full ${bodyClassName}`}>{children}</div>
    </div>
  );
}

export function EmptyState({
  icon: I,
  title,
  hint,
  action,
}: {
  icon: Icon;
  title: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="grid place-items-center px-6 py-14 text-center">
      <span className="grid size-16 place-items-center rounded-[1.25rem] bg-gradient-to-br from-primary to-copper text-primary-foreground ring-4 ring-copper/15">
        <I size={28} aria-hidden />
      </span>
      <p className="mt-5 text-base font-extrabold tracking-tight">{title}</p>
      {hint && <p className="mt-1.5 max-w-sm text-sm font-medium text-muted-foreground">{hint}</p>}
      {action && (
        <div className="mt-6 [&>button]:min-h-11 [&>button]:rounded-full [&>button]:px-5 [&>button]:font-bold [&>button]:transition">
          {action}
        </div>
      )}
    </div>
  );
}

export function Badge({
  tone = "neutral",
  children,
  dot = false,
}: {
  tone?: Tone;
  children: ReactNode;
  dot?: boolean;
}) {
  const style: CSSProperties | undefined =
    tone === "success" ? { backgroundColor: "#dcfce7", color: "#14532d" } : undefined;
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-border/60 px-3 py-1.5 text-xs font-bold ${tones[tone]}`}
      style={style}
    >
      {dot && <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {children}
    </span>
  );
}

export function statusTone(status: ReservationStatus): Tone {
  if (status === "confirmed") return "success";
  if (status === "pending" || status === "awaiting_payment" || status === "refund_pending")
    return "copper";
  if (status === "payment_failed") return "danger";
  return "neutral";
}

export function Initials({ name }: { name: string }) {
  const letters =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?";
  return (
    <span
      className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-xs font-extrabold text-primary-foreground ring-2 ring-copper/20"
      aria-hidden
    >
      {letters}
    </span>
  );
}

/** Live-connection pill: pulse when instant updates flow; otherwise shows the 30-second refresh and retries on click. */
export function LiveIndicator() {
  const live = useLiveState();
  const dc = useDashboardCopy();
  const label =
    live === "live" ? dc("live") : live === "offline" ? dc("liveOffline") : dc("liveConnecting");
  const hint = live === "offline" ? dc("liveOfflineHint") : dc("liveHint");
  return (
    <button
      type="button"
      onClick={retryLiveNow}
      disabled={live === "live"}
      title={hint}
      aria-label={`${label}. ${hint}`}
      className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold transition disabled:cursor-default disabled:hover:translate-y-0 ${live === "offline" ? "border-copper/50 bg-copper/10 text-foreground hover:bg-copper/20" : "border-border bg-card text-foreground"}`}
    >
      <span className="relative flex size-2">
        {live === "live" && (
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60" />
        )}
        <span
          className={`relative inline-flex size-2 rounded-full ${live === "live" ? "bg-primary" : live === "offline" ? "bg-copper" : "bg-muted-foreground"}`}
        />
      </span>
      {label}
    </button>
  );
}

/** Segmented filter with counts: explicit inline hover/focus and selected states stay readable in both themes. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number; tone?: "attention" | "success" }[];
  label: string;
}) {
  const { lang } = useI18n();
  const [hovered, setHovered] = useState<T | null>(null);
  const [focused, setFocused] = useState<T | null>(null);
  return (
    <div
      role="group"
      aria-label={label}
      className="admin-segmented-scroll flex w-fit max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto overscroll-x-contain rounded-[1.35rem] border border-foreground/15 bg-muted/70 p-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:justify-center"
    >
      {options.map((o) => {
        const active = value === o.value;
        const highlighted = !active && (hovered === o.value || focused === o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            data-active={active ? "true" : undefined}
            data-hovered={highlighted ? "true" : undefined}
            onMouseEnter={() => setHovered(o.value)}
            onMouseLeave={() => setHovered((current) => (current === o.value ? null : current))}
            onFocus={() => setFocused(o.value)}
            onBlur={() => setFocused((current) => (current === o.value ? null : current))}
            style={
              active
                ? {
                    backgroundColor: "#f8fafc",
                    borderColor: "#ffffff",
                    color: "#111827",
                    boxShadow: "inset 0 0 0 2px #111827, 0 0 0 2px #f59e0b",
                    zIndex: 10,
                  }
                : highlighted
                  ? {
                      backgroundColor: "#f59e0b",
                      borderColor: "#fbbf24",
                      color: "#111827",
                      boxShadow: "inset 0 0 0 2px #111827",
                      zIndex: 10,
                    }
                  : undefined
            }
            aria-label={
              o.count === undefined ? o.label : `${o.label}: ${formatNumber(lang, o.count)}`
            }
            onClick={() => onChange(o.value)}
            className={`group relative flex h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[13.5px] leading-none transition-colors duration-150 focus-visible:outline-none ${
              active
                ? "z-10 border-foreground bg-foreground font-extrabold text-background ring-2 ring-foreground/25 hover:bg-foreground focus-visible:ring-2 focus-visible:ring-foreground/40"
                : "border-foreground/20 bg-card font-bold text-foreground hover:z-10 hover:border-primary hover:bg-primary hover:text-primary-foreground hover:ring-2 hover:ring-primary/30 focus-visible:z-10 focus-visible:border-primary focus-visible:bg-primary focus-visible:text-primary-foreground focus-visible:ring-2 focus-visible:ring-primary/40"
            }`}
          >
            {active && (
              <span
                aria-hidden="true"
                data-active-check="true"
                style={{
                  display: "inline-grid",
                  placeItems: "center",
                  width: 20,
                  height: 20,
                  borderRadius: 999,
                  backgroundColor: "#111827",
                  color: "#ffffff",
                  fontSize: 13,
                  fontWeight: 900,
                  lineHeight: 1,
                  flexShrink: 0,
                }}
              >
                ✓
              </span>
            )}
            {o.tone && (
              <span
                aria-hidden="true"
                className={`h-2 w-2 shrink-0 rounded-full ring-2 ${
                  o.tone === "attention"
                    ? "bg-amber-500 ring-amber-500/25"
                    : "bg-emerald-500 ring-emerald-500/25"
                }`}
              />
            )}
            <span style={highlighted ? { color: "#111827" } : undefined}>{o.label}</span>
            {o.count !== undefined && (
              <span
                aria-hidden="true"
                style={
                  active || highlighted
                    ? { backgroundColor: "#111827", color: "#ffffff" }
                    : undefined
                }
                className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11.5px] font-extrabold leading-none tabular-nums transition-colors ${
                  active
                    ? "bg-background/25 text-background"
                    : `${
                        o.tone === "attention"
                          ? "bg-amber-400/40 text-amber-900 dark:text-amber-100"
                          : o.tone === "success"
                            ? "bg-emerald-400/40 text-emerald-900 dark:text-emerald-100"
                            : "bg-foreground/15 text-foreground"
                      } group-hover:bg-primary-foreground/25 group-hover:text-primary-foreground group-focus-visible:bg-primary-foreground/25 group-focus-visible:text-primary-foreground`
                }`}
              >
                <bdi>{formatNumber(lang, o.count)}</bdi>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
