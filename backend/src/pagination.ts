/**
 * Shared bounded offset pagination.
 *
 * Every list endpoint must be bounded: an unbounded LIMIT/OFFSET (or a
 * missing LIMIT) lets one request force an arbitrarily large scan and
 * response. Defaults preserve the historical page sizes; caps are hard.
 * Non-numeric, negative, fractional, and absurd inputs are clamped, never
 * trusted, so query-string values can be passed straight in.
 */
export interface Pagination {
  limit: number;
  offset: number;
}

export const MAX_PAGE_LIMIT = 100;
export const MAX_PAGE_OFFSET = 1_000_000;

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  const parsed = Math.floor(Number(value ?? fallback));
  if (!Number.isFinite(parsed) || parsed === 0) {
    // 0 / NaN / Infinity mean "not a usable page size": use the fallback
    // for limit-like values, and 0 for offset-like values (min decides).
    return min === 0 ? 0 : fallback;
  }
  return Math.min(Math.max(parsed, min), max);
}

export function parsePagination(
  query: { limit?: unknown; offset?: unknown } = {},
  defaultLimit = 50,
): Pagination {
  return {
    limit: bounded(query.limit, defaultLimit, 1, MAX_PAGE_LIMIT),
    offset: bounded(query.offset, 0, 0, MAX_PAGE_OFFSET),
  };
}

/** Bounded limit for internal batch consumers (outbox flush, sweeps). */
export function boundedLimit(value: unknown, fallback: number, max = MAX_PAGE_LIMIT): number {
  return bounded(value, fallback, 1, max);
}
