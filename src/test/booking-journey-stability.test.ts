import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const journey = readFileSync("src/components/booking/BookingJourney.tsx", "utf8");
const styles = readFileSync("src/styles.css", "utf8");

describe("booking step indicator stability", () => {
  it("always renders the same four steps with completed checks", () => {
    expect(journey).toContain(
      'const keys = ["choose", "details", "payment", "confirmation"] as const;',
    );
    expect(journey).toContain("grid-cols-4");
    expect(journey).toContain("data-step={n}");
    expect(journey).toContain("data-state={state}");
    expect(journey).toContain(
      'state === "completed" ? <Check className="size-4" aria-hidden /> : n',
    );
    expect(journey).toContain('aria-current={state === "current" ? "step" : undefined}');
  });

  it("uses one fixed box for the linked and plain steps", () => {
    expect(journey).toContain('<Link to="/book" search={dates} className="journey-step">');
    expect(journey).toContain('<span className="journey-step">{content}</span>');
    expect(journey).not.toContain("Button");
    expect(journey).toContain("items-start");
    expect(styles).toContain("justify-content: flex-start;");
    expect(styles).toContain("aspect-ratio: 1;");
    expect(styles).toContain("min-height: 2.8em;");
    expect(styles).toContain("min-height: 4.2em;");
  });
});
