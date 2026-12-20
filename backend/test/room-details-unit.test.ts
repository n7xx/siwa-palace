import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { physicalRoomSchema, roomCategorySchema } from "../src/routes/admin-crud.js";

test("only Single, Double and Triple categories validate, with exact occupancy", () => {
  for (const [en, maxOccupancy] of [
    ["Single", 1],
    ["Double", 2],
    ["Triple", 3],
  ] as const) {
    assert.equal(roomCategorySchema.safeParse({ name: { en }, maxOccupancy }).success, true);
  }
  assert.equal(
    roomCategorySchema.safeParse({ name: { en: "Suite" }, maxOccupancy: 4 }).success,
    false,
  );
  assert.equal(
    roomCategorySchema.safeParse({ name: { en: "Double" }, maxOccupancy: 3 }).success,
    false,
  );
  assert.equal(
    roomCategorySchema.safeParse({
      name: { en: "Double" },
      maxOccupancy: 2,
      archived: true,
      active: true,
    }).success,
    false,
  );
});

test("physical room details and photos validate", () => {
  const parsed = physicalRoomSchema.safeParse({
    categoryId: "double",
    label: "101",
    description: { en: "Garden room", ar: "غرفة على الحديقة" },
    amenities: ["wifi", "privateBathroom"],
    photos: ["storage://123e4567-e89b-42d3-a456-426614174000", "https://example.com/101.jpg"],
    beds: "1 king bed",
    sizeSqm: 32.5,
    floorLabel: "Ground",
    viewLabel: "Garden",
    status: "maintenance",
    notes: "Internal only",
    active: true,
  });
  assert.equal(parsed.success, true);
  assert.equal(
    physicalRoomSchema.safeParse({ categoryId: "double", label: "101", sizeSqm: 0 }).success,
    false,
  );
  assert.equal(
    physicalRoomSchema.safeParse({
      categoryId: "double",
      label: "101",
      photos: ["http://example.com/101.jpg"],
    }).success,
    false,
  );
});

test("migration archives other categories without deleting referenced data", () => {
  const sql = readFileSync(
    new URL("../migrations/0039_room_details_three_categories.sql", import.meta.url),
    "utf8",
  );
  assert.match(sql, /ADD COLUMN archived boolean/);
  assert.match(sql, /ADD COLUMN photos text\[\]/);
  assert.match(sql, /archived = true/);
  assert.match(sql, /'listing-single'/);
  assert.match(sql, /'listing-double'/);
  assert.match(sql, /'listing-triple'/);
  assert.doesNotMatch(
    sql,
    /DELETE\s+FROM\s+(room_categories|physical_rooms|rate_plans|reservations)/i,
  );
});
