import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { saveErrorInfo } from "@/lib/save-errors";
import { ApiError } from "@/lib/api/client";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
const backend = readFileSync("backend/src/routes/admin-crud.ts", "utf8");

describe("multi-select room closures", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  it("offers checkboxes for room types and physical rooms with select all, clear and count", () => {
    expect(inventory).toContain('dc("closureSelectTypes")');
    expect(inventory).toContain('dc("closureSelectRooms")');
    expect(inventory).toContain('dc("closureSelectAll")');
    expect(inventory).toContain('dc("closureClearSelection")');
    expect(inventory).toContain('dc("closureSelectedCount")');
    expect(inventory).toContain('type="checkbox"');
    expect(inventory).toContain("onSaveMany");
  });

  it("reopens selected closures in one action", () => {
    expect(inventory).toContain("selectedBlocks");
    expect(inventory).toContain('dc("closureReopenSelected")');
    expect(inventory).toContain("deleteBlocks(selectedBlocks)");
  });

  it("shows conflicting bookings and can close only non-conflicting targets", () => {
    expect(inventory).toContain("conflictRows");
    expect(inventory).toContain("r.reference");
    expect(inventory).toContain('dc("closureCloseNonConflicting")');
    expect(inventory).toContain('"pending", "awaiting_payment", "confirmed"');
  });

  it("server refuses closures overlapping active bookings", () => {
    expect(backend).toContain("closure_booking_conflict");
    expect(backend).toContain("reservation_room_assignments");
    expect(backend).toContain("r.status IN ('pending','awaiting_payment','confirmed')");
    expect(
      saveErrorInfo(new ApiError(409, "closure_booking_conflict", "closure_booking_conflict"), "ar")
        .fieldErrors["startDate"],
    ).toContain("حجز نشط");
  });
});
