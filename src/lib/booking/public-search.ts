import type { PriceBreakdown, RatePlan, RoomCategory } from "./types";

/**
 * Public booking search guards (Instinct #1, #2).
 *
 * Test/sample inventory must never be offered to a visitor. The dashboard
 * keeps seeing every record so staff can rename, deactivate or delete test
 * rows; only the public booking pages (search, room, checkout) filter.
 * The authoritative marker is the is_test flag (dashboard toggle, enforced
 * again by the public API and by server quote/hold/booking). The sample
 * flag and a clearly test-marked localized name (whole word, so a real
 * name like "Latest suite" is untouched) stay as a second line of defence
 * for rows created before the flag existed.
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
  category: Pick<RoomCategory, "name"> & {
    active?: boolean;
    sample?: boolean;
    isTest?: boolean;
    archived?: boolean;
    maxOccupancy?: number;
  },
): boolean {
  const kind = category.name.en.trim().toLowerCase();
  const canonicalOccupancy =
    kind === "single" ? 1 : kind === "double" ? 2 : kind === "triple" ? 3 : null;
  if (canonicalOccupancy === null) return false;
  if (category.maxOccupancy !== undefined && category.maxOccupancy !== canonicalOccupancy) {
    return false;
  }
  // The public projection only carries active categories and omits the
  // active/sample flags, so a missing flag means "already filtered by
  // the server", never "hide this room". Only an explicit false/true
  // from staff-shaped data excludes a record. Explicit test rows stay out.
  return (
    category.active !== false &&
    category.sample !== true &&
    category.isTest !== true &&
    category.archived !== true &&
    !isTestMarkedName(category.name)
  );
}

export function isPublicBookablePlan(
  plan: Pick<RatePlan, "name"> & {
    active?: boolean;
    sample?: boolean;
    archived?: boolean;
    isTest?: boolean;
  },
): boolean {
  return (
    plan.active !== false &&
    plan.sample !== true &&
    plan.archived !== true &&
    plan.isTest !== true &&
    !isTestMarkedName(plan.name)
  );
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
