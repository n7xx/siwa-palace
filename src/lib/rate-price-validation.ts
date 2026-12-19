/** Nightly rate ceiling shared by the dashboard editor (server enforces it too). */
export const MAX_NIGHTLY_RATE_USD = 100_000;

export type RatePriceError = "required" | "invalid" | "tooHigh";

export type RatePriceResult =
  { ok: true; value: number; minor: number } | { ok: false; error: RatePriceError };

/**
 * Validate a nightly price typed in the dashboard. Human rules, checked
 * inline while editing instead of only on save: the field cannot be
 * empty or zero, it must be a plain amount with at most two decimal
 * places, and it cannot pass the nightly ceiling. Arabic-Indic digits
 * and an Arabic decimal separator are accepted so an Arabic keyboard
 * never produces a mysteriously invalid price.
 */
export function validateRatePriceInput(raw: string): RatePriceResult {
  const normalized = raw
    .trim()
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/٫/g, ".")
    // A trailing comma group of one or two digits is a decimal comma
    // (120,50); any other commas are thousands separators (1,200).
    .replace(/^(\d+),(\d{1,2})$/, "$1.$2")
    .replace(/,/g, "");
  if (!normalized) return { ok: false, error: "required" };
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return { ok: false, error: "invalid" };
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return { ok: false, error: "invalid" };
  if (value > MAX_NIGHTLY_RATE_USD) return { ok: false, error: "tooHigh" };
  return { ok: true, value, minor: Math.round(value * 100) };
}

export type SeasonalDatesError = "invalid" | "overlap";

/**
 * Validate one seasonal row's dates against the other rows: both dates
 * are required, the end must come after the start, and seasons may not
 * overlap each other.
 */
export function validateSeasonalDates(
  seasons: readonly { start: string; end: string }[],
  index: number,
): SeasonalDatesError | null {
  const season = seasons[index];
  if (!season || !season.start || !season.end || season.end <= season.start) return "invalid";
  const overlaps = seasons.some(
    (other, otherIndex) =>
      otherIndex !== index &&
      other.start &&
      other.end > other.start &&
      season.start < other.end &&
      other.start < season.end,
  );
  return overlaps ? "overlap" : null;
}
