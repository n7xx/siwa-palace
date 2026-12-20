import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { dashboardCopyFor } from "@/lib/dashboard-copy";
import { saveErrorInfo } from "@/lib/save-errors";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
const adminCrud = readFileSync("backend/src/routes/admin-crud.ts", "utf8");
const migration = readFileSync("backend/migrations/0041_room_category_soft_delete.sql", "utf8");

describe("delete empty archived room categories", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  it("shows the delete button only for empty archived categories, with confirmation", () => {
    expect(inventory).toContain("canWrite && category.archived && roomCount === 0");
    expect(inventory).toContain('dc("deleteArchivedCategory")');
    expect(inventory).toContain("onClick={() => setPendingDeleteCategory(category)}");
    expect(inventory).toContain('"deleteArchivedCategoryConfirm"');
    expect(inventory).toContain("onConfirm={() => void deleteCategory(pendingDeleteCategory)}");
    expect(inventory).toContain('dc("categoryDeleted")');
  });

  it("never strips rate plans or closures locally when deleting a category", () => {
    const deleteCategory = inventory.slice(
      inventory.indexOf("const deleteCategory = async"),
      inventory.indexOf("const deleteBlock = async"),
    );
    expect(deleteCategory).toContain("categories: d.categories.filter");
    expect(deleteCategory).not.toContain("ratePlans:");
    expect(deleteCategory).not.toContain("blocks:");
  });

  it("explains in Arabic and English that history is preserved", () => {
    expect(dashboardCopyFor("ar", "deleteArchivedCategory")).toBe("احذف الفئة");
    expect(dashboardCopyFor("ar", "deleteArchivedCategoryConfirm")).toContain("هتفضل محفوظة");
    expect(dashboardCopyFor("en", "deleteArchivedCategoryConfirm")).toContain("stay preserved");
    expect(dashboardCopyFor("ar", "categoryDeleted")).toBe("تم حذف الفئة");
  });

  it("maps the closures safeguard to a clear save error", () => {
    expect(saveErrorInfo({ code: "category_has_closures", status: 409 }, "ar").message).toContain(
      "إغلاقات",
    );
    expect(saveErrorInfo({ code: "category_has_closures", status: 409 }, "en").message).toContain(
      "closures",
    );
  });

  it("guards the server delete: rooms refuse, history soft-deletes, audit records mode", () => {
    expect(adminCrud).toContain('visibleWhere: "deleted_at IS NULL"');
    expect(adminCrud).toContain("FOR UPDATE");
    expect(adminCrud).toContain('new Error("category_has_rooms")');
    expect(adminCrud).toContain('new Error("category_has_closures")');
    expect(adminCrud).toContain(
      'const mode = category.archived && referenceCount > 0 ? "soft" : "hard"',
    );
    expect(adminCrud).toContain("SET deleted_at = now(), deleted_by = $2");
    expect(adminCrud).toContain("references,");
    expect(migration).toContain("ADD COLUMN deleted_at timestamptz");
    expect(migration).toContain("room_categories_deleted_archived");
  });
});
