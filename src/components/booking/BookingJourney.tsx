import { Link, useRouterState } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useGuestCopy } from "@/lib/guest-copy";
import { journeyStep } from "@/lib/auth-rules";

/**
 * Stable four-step booking indicator: steps 1-4 always occupy the same
 * four columns, completed steps show a check in the same fixed circle,
 * and the one linked step uses the exact same box as the plain steps so
 * moving between stages never shifts the numbers or connectors.
 */
export function BookingJourney() {
  const path = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.search });
  const ac = useGuestCopy();
  const active = journeyStep(path);
  const keys = ["choose", "details", "payment", "confirmation"] as const;
  const dates = {
    ...(typeof search["checkIn"] === "string" ? { checkIn: search["checkIn"] } : {}),
    ...(typeof search["checkOut"] === "string" ? { checkOut: search["checkOut"] } : {}),
    ...(typeof search["adults"] === "number" ? { adults: search["adults"] } : {}),
    ...(typeof search["children"] === "number" ? { children: search["children"] } : {}),
    ...(typeof search["rooms"] === "number" ? { rooms: search["rooms"] } : {}),
  };
  return (
    <nav className="booking-journey border-b border-border bg-card" aria-label={ac("journey")}>
      <ol className="mx-auto grid max-w-6xl grid-cols-4 px-3 py-6 lg:px-8">
        {keys.map((key, i) => {
          const n = i + 1;
          const state = n < active ? "completed" : n === active ? "current" : "upcoming";
          const content = (
            <>
              <span
                className={`journey-number ${state === "current" ? "bg-copper text-copper-foreground" : state === "completed" ? "border border-primary/50 bg-secondary text-primary dark:border-primary dark:text-foreground" : "border border-input bg-background text-muted-foreground dark:border-foreground/75 dark:bg-secondary dark:text-foreground"}`}
              >
                {state === "completed" ? <Check className="size-4" aria-hidden /> : n}
              </span>
              <span className="journey-label">{ac(key)}</span>
            </>
          );
          return (
            <li
              key={key}
              data-step={n}
              data-state={state}
              className={`journey-item-track relative flex min-w-0 items-start justify-center ${state === "current" ? "journey-active font-semibold text-foreground" : state === "completed" ? "journey-complete text-primary dark:text-foreground" : "text-muted-foreground dark:text-foreground"}`}
              aria-current={state === "current" ? "step" : undefined}
            >
              {n === 1 && active === 2 ? (
                <Link to="/book" search={dates} className="journey-step">
                  {content}
                </Link>
              ) : (
                <span className="journey-step">{content}</span>
              )}
              {i < 3 && (
                <span
                  aria-hidden
                  className={`journey-connector ${state === "completed" ? "bg-primary/60 dark:bg-primary" : "bg-border dark:bg-foreground/75"}`}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
