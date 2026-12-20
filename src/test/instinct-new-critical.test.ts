import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isPublicBookableCategory, isPublicBookablePlan } from "@/lib/booking/public-search";
import { categoryAvailability, quote } from "@/lib/booking/engine";
import { emptyBookingData } from "@/lib/booking/seed";
import { deleteConfirmationIdentifiers, matchesDeleteConfirmation } from "@/lib/reauth-methods";
import type { L7, RatePlan, RoomCategory } from "@/lib/booking/types";

const name = (en: string): L7 => ({ en, ar: "", fr: "", de: "", it: "", es: "", ru: "" }) as L7;

const future = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

describe("Instinct new #1: delete user confirmation", () => {
  it("accepts the username or the email, never the reserved .invalid address", () => {
    const both = deleteConfirmationIdentifiers("desk.user", "desk@example.com");
    expect(both).toEqual(["desk.user", "desk@example.com"]);
    expect(matchesDeleteConfirmation(" Desk.User ", both)).toBe(true);
    expect(matchesDeleteConfirmation("desk@example.com", both)).toBe(true);
    expect(matchesDeleteConfirmation("other.user", both)).toBe(false);
    expect(matchesDeleteConfirmation("", both)).toBe(false);

    const usernameOnly = deleteConfirmationIdentifiers(
      "desk.user",
      "desk.user@team.siwapalace.invalid",
    );
    expect(usernameOnly).toEqual(["desk.user"]);
    expect(matchesDeleteConfirmation("desk.user@team.siwapalace.invalid", usernameOnly)).toBe(
      false,
    );
  });

  it("binds the password grant to the exact delete operation in the dashboard", () => {
    const users = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");
    // The grant binds the exact delete operation: delete_admin_user
    // for an admin target, delete_user otherwise, always that subject,
    // minted from the admin own Siwa password and spent at once.
    expect(users).not.toContain("boundGoogleGrant");
    expect(users).toContain('pendingDelete.targetIsAdmin ? "delete_admin_user" : "delete_user"');
    expect(users).toContain("subjectId: pendingDelete.userId");
    expect(users).toContain("matchesDeleteConfirmation(deleteConfirm, pendingDelete.identifiers)");
    expect(users).toContain("deleteConfirmationIdentifiers(");
    // The old email-only comparison is gone.
    expect(users).not.toContain("pendingDelete.email");
  });
});

describe("Instinct new #2: guest booking journey", () => {
  it("missing active/sample flags never hide public rooms", () => {
    expect(isPublicBookableCategory({ name: name("Double") })).toBe(true);
    expect(isPublicBookableCategory({ name: name("Double"), active: false })).toBe(false);
    expect(isPublicBookableCategory({ name: name("Double"), sample: true })).toBe(false);
    expect(isPublicBookablePlan({ name: name("Flexible") })).toBe(true);
    expect(isPublicBookablePlan({ name: name("Flexible"), active: false })).toBe(false);
    expect(isPublicBookablePlan({ name: name("Flexible"), archived: true })).toBe(false);
    expect(isPublicBookableCategory({ name: name("Test room") })).toBe(false);
  });

  it("search and room page find a real available room from public-shaped data", () => {
    // Public projection shape: no active/sample flags on category or plan.
    const category = {
      id: "cat-double",
      name: name("Double"),
      description: name(""),
      maxOccupancy: 2,
      beds: "",
      amenities: [],
      photos: [],
    } as unknown as RoomCategory;
    const plan = {
      id: "plan-flex",
      categoryId: category.id,
      name: name("Flexible"),
      nightlyRateMinor: 5000,
      cancellation: "flexible",
      payment: "pay_at_property",
      depositPercent: 0,
    } as unknown as RatePlan;
    const data = {
      ...emptyBookingData(),
      categories: [category],
      ratePlans: [plan],
      rooms: [
        {
          id: "room-1",
          categoryId: category.id,
          label: "",
          active: true,
          status: "in_service" as const,
        },
      ],
    };
    const checkIn = future(7);
    const checkOut = future(9);
    // Search results filter.
    const results = data.categories
      .filter(isPublicBookableCategory)
      .filter(
        (cat) =>
          categoryAvailability(data, cat.id, checkIn, checkOut) >= 1 &&
          data.ratePlans.some((p) => p.categoryId === cat.id && isPublicBookablePlan(p)),
      );
    expect(results.map((cat) => cat.id)).toEqual(["cat-double"]);
    // Room page: same category resolves and quotes for valid dates.
    const roomCategory = data.categories.find(
      (c) => c.id === "cat-double" && isPublicBookableCategory(c),
    );
    expect(roomCategory).toBeTruthy();
    const quoted = quote({
      category,
      ratePlan: plan,
      checkIn,
      checkOut,
      rooms: 1,
      adults: 2,
      children: 0,
      taxPercent: 0,
      serviceFeeMinor: 0,
    });
    expect(quoted.ok).toBe(true);
  });

  it("room page separates date errors from availability and loading", () => {
    const room = readFileSync("src/routes/book.room.$categoryId.tsx", "utf8");
    expect(room).toContain("const issues = validateStaySearch");
    expect(room).toContain('"bk.search.errDates"');
    expect(room).toContain('"bk.search.errRoomNotFound"');
    expect(room).toContain('bc("bk.results.none")');
    expect(room).toContain('"bk.results.loading"');
    expect(room).not.toContain("if (!cat || !checkIn");
  });

  it("test inventory is filtered on the server, not only in the browser", () => {
    const publicRoutes = readFileSync("backend/src/routes/public.ts", "utf8");
    const bookingRoutes = readFileSync("backend/src/routes/booking.ts", "utf8");
    const booking = readFileSync("backend/src/booking.ts", "utf8");
    expect(publicRoutes).toContain("isTestMarkedName(category.name)");
    expect(publicRoutes).toContain("isTestMarkedName(plan.name)");
    expect(bookingRoutes).toContain("testCategoryIds");
    expect(booking).toContain("options.publicOnly && isTestMarkedName(category.rows[0]?.name)");
  });
});

describe("Instinct new #17: reopen closed days", () => {
  it("dashboard offers labeled reopen and edit with confirm and success copy", () => {
    const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
    expect(inventory).toContain('dc("openBlockDays")');
    expect(inventory).toContain('dc("editBlock")');
    expect(inventory).toContain('dc("reopenBlockConfirm")');
    expect(inventory).toContain('dc("blockOpened")');
    expect(inventory).toContain('dc("blockUpdated")');
    // Editing replaces the same block instead of appending a duplicate,
    // and the overlap check excludes the block being edited.
    expect(inventory).toContain("x.id !== b.id");
    expect(inventory).toContain("d.blocks.map((x) => (x.id === b.id ? b : x))");
    expect(inventory).toContain("setEditBlock({ ...b })");
  });

  it("reopen and edit are audited with scope and dates", () => {
    const crud = readFileSync("backend/src/routes/admin-crud.ts", "utf8");
    const audit = readFileSync("src/lib/audit-logs.ts", "utf8");
    expect(crud).toContain('resource.path === "inventory-blocks"');
    expect(crud).toContain("start: row.start_date");
    expect(audit).toContain('"inventory_block.deleted"');
    expect(audit).toContain('"inventory_block.updated"');
  });
});
