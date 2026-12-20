import type { RatePlan } from "@/lib/booking/types";

/**
 * Resolve the current server row for an undo action.
 *
 * The toast closure can outlive a refresh, and a just-created plan can
 * also have its client id remapped to the server id. Undo must therefore
 * act on the refreshed row, never resend the stale object captured when
 * the toast was shown. The identity fallback is deliberately strict and
 * only used when it matches exactly one current plan.
 */
export function resolveRatePlanForUndo(
  plans: readonly RatePlan[],
  original: RatePlan,
): RatePlan | null {
  const byId = plans.find((plan) => plan.id === original.id);
  if (byId) return byId;

  const matches = plans.filter(
    (plan) =>
      plan.categoryId === original.categoryId &&
      plan.nightlyRateMinor === original.nightlyRateMinor &&
      (plan.pricingMode ?? "room") === (original.pricingMode ?? "room") &&
      (plan.perPersonRateMinor ?? 0) === (original.perPersonRateMinor ?? 0) &&
      plan.cancellation === original.cancellation &&
      plan.payment === original.payment &&
      plan.name.en.trim().toLowerCase() === original.name.en.trim().toLowerCase(),
  );
  return matches.length === 1 ? matches[0]! : null;
}

export function ratePlanWithUndoneState(current: RatePlan, original: RatePlan): RatePlan {
  return {
    ...current,
    active: original.active,
    archived: original.archived ?? false,
  };
}
