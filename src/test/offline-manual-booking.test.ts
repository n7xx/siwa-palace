import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { mapApiAdminReservation } from "@/lib/api/mappers";
import { opsData } from "@/lib/tuple-copy/en-ops";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("offline manual booking", () => {
  it("offers every offline channel in one easy staff form", () => {
    const modal = read("src/components/admin/ManualBookingModal.tsx");
    for (const source of [
      "whatsapp",
      "messenger",
      "walk_in",
      "booking_com",
      "expedia",
      "phone",
      "email",
      "other",
    ]) {
      expect(modal).toContain(`"${source}"`);
      expect(opsData[`src_${source}` as keyof typeof opsData]).toBeTruthy();
    }
    expect(modal).toContain('id="manual-booking-external-reference"');
    expect(modal).toContain("initialPayment:");
    expect(modal).toContain('o("balanceAfter")');
    expect(modal).toContain('o("availabilityRooms")');
    expect(modal).not.toContain(
      'type="email"\n            autoComplete="off"\n            required',
    );
  });

  it("blocks confirming every booking until the balance is zero, from the list too", () => {
    const modal = read("src/components/admin/ManualBookingModal.tsx");
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(modal).toContain("confirmBlocked");
    expect(modal).toContain('o("confirmBlockedBalance")');
    expect(modal).toContain("disabled={confirmUnavailable}");
    expect(modal).not.toContain("otaSource && f.status");
    // External status menu on every list row, outside reservation details.
    expect(page).toContain("changeListStatus(r, to)");
    expect(page).toContain("transitions.map((to)");
    expect(page).toContain('const blocked = to === "confirmed" && balanceMinor > 0');
    expect(page).toContain("disabled={blocked}");
    expect(page).toContain('o("confirmBlockedBalance")');
    expect(page).toContain('o("noStatusChange")');
    // Existing confirmed rows with a balance are reported, not rewritten.
    expect(page).toContain("confirmedBalanceReservations");
    expect(page).toContain('o("confirmedBalanceWarning")');
    expect(page).toContain('id="confirm-blocked-balance"');
    expect(page).toContain("disabled={busy || blocked}");
    const statusRoute = read("backend/src/routes/admin.ts");
    expect(statusRoute).toContain("confirmationDueMinor(row.price)");
    expect(statusRoute).not.toContain("row.source_channel");
    expect(statusRoute).toContain("const dueMinor = totalMinor");
    const create = read("backend/src/booking.ts");
    expect(create).toContain('fail(409, "payment_required_before_confirmation")');
    expect(create).not.toContain(
      'sourceChannel === "booking_com" || sourceChannel === "expedia") &&\n      (input.initialPayment',
    );
  });

  it("maps structured channel, external reference, and commission", () => {
    const reservation = mapApiAdminReservation({
      id: "res-offline",
      reference: "SP-OFF001",
      category_id: "cat",
      room_id: "room-1",
      rate_plan_id: "plan",
      check_in: "2027-01-10",
      check_out: "2027-01-12",
      nights: 2,
      rooms: 1,
      adults: 2,
      children: 0,
      guest_name: "OTA Guest",
      guest_email: null,
      guest_phone: "+20 100 000 0000",
      status: "confirmed",
      price: { totalMinor: 229000, depositMinor: 229000, balanceMinor: 0 },
      rate_plan_snapshot: { payment: "full_prepay", paymentChoice: "full" },
      source: "staff",
      source_channel: "booking_com",
      external_reference: "BDC-123456",
      commission_minor: 34350,
      created_at: "2026-12-18T00:00:00Z",
      updated_at: "2026-12-18T00:00:00Z",
    });
    expect(reservation.guest.email).toBe("");
    expect(reservation.sourceChannel).toBe("booking_com");
    expect(reservation.externalReference).toBe("BDC-123456");
    expect(reservation.commissionMinor).toBe(34350);
  });

  it("keeps the migration guard against duplicate active OTA references", () => {
    const migration = read("backend/migrations/0021_offline_manual_booking.sql");
    expect(migration).toContain("reservations_active_external_reference_uidx");
    expect(migration).toContain("'messenger', 'whatsapp'");
    expect(migration).toContain("'booking_com', 'expedia'");
    expect(migration).toContain("ALTER COLUMN guest_email DROP NOT NULL");
  });
});
