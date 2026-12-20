import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ratePlanSchema,
  roomCategorySchema,
  siteSettingsSchema,
} from "../src/routes/admin-crud.js";
import { validationFieldDetails } from "../src/validation.js";

/**
 * Instinct #53 boundaries: inventory category name 60 / description 300,
 * rate plan name 60, settings cancellation policy 1000, per language.
 * Exactly-at-limit passes; one over is refused (never truncated) with a
 * field detail naming the field and language.
 */

const at = (n: number) => "x".repeat(n);

function refusalPaths(result: { success: boolean; error?: never }) {
  assert.equal(result.success, false);
  return validationFieldDetails((result as { error: never }).error);
}

test("category name: 60 passes per language, 61 refused with name.<lang>", () => {
  assert.equal(
    roomCategorySchema.safeParse({ name: { en: "Double", ar: at(60) }, maxOccupancy: 2 }).success,
    true,
  );
  const over = roomCategorySchema.safeParse({
    name: { en: "Double", ar: at(61) },
    maxOccupancy: 2,
  });
  assert.deepEqual(refusalPaths(over as never), [{ path: "name.ar", code: "too_big" }]);
});

test("category description: 300 passes, 301 refused with description.<lang>", () => {
  const base = { name: { en: "Double" }, maxOccupancy: 2 };
  assert.equal(
    roomCategorySchema.safeParse({ ...base, description: { en: at(300) } }).success,
    true,
  );
  const over = roomCategorySchema.safeParse({ ...base, description: { fr: at(301) } });
  assert.deepEqual(refusalPaths(over as never), [{ path: "description.fr", code: "too_big" }]);
});

test("rate plan name: 60 passes, 61 refused with name.<lang>", () => {
  const base = { categoryId: "cat-1", nightlyRateMinor: 10000 };
  assert.equal(ratePlanSchema.safeParse({ ...base, name: { en: at(60) } }).success, true);
  const over = ratePlanSchema.safeParse({ ...base, name: { de: at(61) } });
  assert.deepEqual(refusalPaths(over as never), [{ path: "name.de", code: "too_big" }]);
});

test("cancellation policy: 1000 passes, 1001 refused with cancellationPolicy.<lang>", () => {
  assert.equal(
    siteSettingsSchema.safeParse({ cancellationPolicy: { en: at(1000) } }).success,
    true,
  );
  const over = siteSettingsSchema.safeParse({ cancellationPolicy: { es: at(1001) } });
  assert.deepEqual(refusalPaths(over as never), [
    { path: "cancellationPolicy.es", code: "too_big" },
  ]);
});
