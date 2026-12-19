/**
 * Server-side test-inventory filter for public projections (Instinct
 * new #2). The dashboard keeps seeing test rows so staff can rename or
 * delete them; visitors never receive a category or rate plan whose
 * localized name is clearly marked as test data. Whole-word matching
 * only, so a real name like "Latest suite" stays public. Mirrors the
 * frontend guard in src/lib/booking/public-search.ts, which remains as
 * defense in depth for staff-shaped data reaching public pages.
 */
const TEST_WORD =
  /(^|[^\p{L}])(test|testing|sample|demo|synthetic|probe|تجريبي|تجريبية|اختبار|امتحان)(?=$|[^\p{L}])/iu;

export function isTestMarkedName(name: unknown): boolean {
  if (!name || typeof name !== "object") return false;
  return Object.values(name as Record<string, unknown>).some((value) => {
    if (typeof value !== "string") return false;
    const text = value.trim();
    if (!text) return false;
    // Placeholder rows created while probing the dashboard ("x", "xx").
    if (/^x{1,3}$/i.test(text)) return true;
    return TEST_WORD.test(text);
  });
}
