import type { PriceBreakdown, RatePlan, RoomCategory } from "./types";

/**
 * Public booking search guards (Instinct #1, #2).
 *
 * Test/sample inventory must never be offered to a visitor. The dashboard
 * keeps seeing every record so staff can rename, deactivate or delete test
 * rows; only the public booking pages (search, room, checkout) filter.
 * A record counts as test data when it carries the sample flag or when any
 * localized name is clearly marked as a test (whole word, so a real name
 * like "Latest suite" is untouched).
 */
const TEST_WORD =
  /(^|[^\p{L}])(test|testing|sample|demo|synthetic|probe|تجريبي|تجريبية|اختبار|امتحان)(?=$|[^\p{L}])/iu;

export function isTestMarkedName(name: Record<string, string> | null | undefined): boolean {
  if (!name) return false;
  return Object.values(name).some((value) => {
    const text = (value ?? "").trim();
    if (!text) return false;
    // Placeholder rows created while probing the dashboard ("x", "xx").
    if (/^x{1,3}$/i.test(text)) return true;
    return TEST_WORD.test(text);
  });
}

export function isPublicBookableCategory(
  category: Pick<RoomCategory, "active" | "sample" | "name">,
): boolean {
  return category.active && !category.sample && !isTestMarkedName(category.name);
}

export function isPublicBookablePlan(plan: Pick<RatePlan, "active" | "sample" | "name">): boolean {
  return plan.active && !plan.sample && !isTestMarkedName(plan.name);
}

/**
 * The one nightly figure shown on search results and the room page:
 * accommodation subtotal (after discount, before taxes/fees) averaged
 * over nights and rooms. Both pages render it through the shared
 * PriceSummary from the same quote, labelled as an average before
 * taxes & fees: seasonal/discounted nights differ and the rounded
 * average need not multiply back to the exact subtotal, which is
 * always shown next to taxes, fees and the total
 * (subtotal + taxes + fees = total). USD minor units throughout.
 */
export function averageNightlyMinor(
  price: Pick<PriceBreakdown, "subtotalMinor">,
  nights: number,
  rooms: number,
): number {
  if (nights < 1 || rooms < 1) return 0;
  return Math.round(price.subtotalMinor / (nights * rooms));
}
