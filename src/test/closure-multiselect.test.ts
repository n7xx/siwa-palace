import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { saveErrorInfo } from "@/lib/save-errors";
import { ApiError } from "@/lib/api/client";
import { loadAllTupleCopy } from "@/lib/tuple-copy";

const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
const backend = readFileSync("backend/src/routes/admin-crud.ts", "utf8");
const calendar = readFileSync("src/components/admin/AvailabilityCalendar.tsx", "utf8");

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

  it("closes rooms with checkboxes directly in the availability calendar", () => {
    expect(calendar).not.toContain("<select");
    expect(calendar).toContain("checkedCategoryIds");
    expect(calendar).toContain("checkedRoomIds");
    expect(calendar).toContain('dc("closureSelectTypes")');
    expect(calendar).toContain('dc("closureSelectRooms")');
    expect(calendar).toContain('type="date"');
    expect(calendar).toContain('bc("adm.inv.reason")');
    expect(calendar).toContain("submitClosure");
    expect(calendar).toContain("closureModalOpen");
    expect(calendar).toContain("<Dialog open={closureModalOpen}");
    expect(calendar).toContain("onRangeStart={beginRange}");
    expect(calendar).toContain("onRangeExtend={extendRange}");
    expect(calendar).toContain("onRangeEnd={finishRange}");
    expect(calendar).toContain('dc("calendarSelectRangeHint")');
    expect(calendar).toContain("conflictRows");
    expect(calendar).toContain('dc("closureBookingConflict")');
    expect(inventory).toContain("closeFromCalendar");
    expect(inventory).toContain("saveBlocks(");
  });

  it("select all toggles, updates its label and shows partial state", () => {
    expect(calendar).toContain("SelectAllToggle");
    expect(calendar).toContain("el.indeterminate = indeterminate");
    expect(calendar).toContain('aria-checked={indeterminate ? "mixed" : checked}');
    expect(calendar).toContain("checked ? clearLabel : selectLabel");
    expect(calendar).toContain("modePartiallySelected");
    expect(calendar).toContain("toggleModeSelectAll");
    expect(inventory).toContain("<SelectAllToggle");
    expect(inventory).not.toContain("onClick={() => setSelectedBlocks(new Set())}");
  });

  it("room selector is a compact dropdown with checkboxes and select-all toggle inside", () => {
    expect(calendar).toContain("PopoverTrigger");
    expect(calendar).toContain("PopoverContent");
    expect(calendar).toContain("ChevronDown");
    expect(calendar).toContain('dc("closureSelectedCount")');
    expect(calendar).toContain("modeChecked.size");
    expect(calendar).not.toContain("grid max-h-56 gap-2 overflow-y-auto");
    expect(calendar).toContain("max-h-80 overflow-y-auto overscroll-contain");
    expect(calendar).toContain("min-h-11 cursor-pointer items-center gap-2.5 rounded-xl");
  });

  it("calendar days are clean with plain available/total text and visible status colors", () => {
    expect(calendar).toContain('dc("calendarCountHint")');
    expect(calendar).not.toContain("rounded-full border border-current/30");
    expect(calendar).toContain("fontSize: 14");
    expect(calendar).toContain("fontSize: 11");
    expect(calendar).toContain("#bbf7d0");
    expect(calendar).toContain('outline: selected || inRange ? "3px solid #d97706" : "none"');
    expect(calendar).toContain('dir={lang === "ar" ? "rtl" : "ltr"}');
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
