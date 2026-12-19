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

  it("confirms with a balance only for offline pay-at-property, from the list too", () => {
    const modal = read("src/components/admin/ManualBookingModal.tsx");
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    // Form: deposit/full-prepay stay blocked with a clear message, while a
    // pay-at-property policy can start confirmed with the balance due.
    expect(modal).toContain("confirmBlocked");
    expect(modal).toContain('o("confirmBlockedBalance")');
    expect(modal).toContain('o("confirmPayAtPropertyBalance")');
    expect(modal).toContain("canConfirmWithBalance");
    expect(modal).toContain("disabled={confirmUnavailable}");
    expect(modal).not.toContain("otaSource && f.status");
    // Pending offline bookings show their temporary-hold window.
    expect(modal).toContain('o("offlineHoldHint")');
    expect(modal).toContain('o("offlineHoldUntil")');
    expect(modal).toContain("offlinePendingHoldHours");
    // External status menu on every list row, outside reservation details.
    expect(page).toContain("changeListStatus(r, to)");
    expect(page).toContain("transitions.map((to)");
    expect(page).toContain("confirmBlockedByBalance");
    expect(page).toContain('const blocked = to === "confirmed" && confirmBlocked');
    expect(page).toContain("disabled={blocked}");
    expect(page).toContain('o("confirmBlockedBalance")');
    expect(page).toContain('o("confirmPayAtPropertyBalance")');
    expect(page).toContain('"offlineHoldUntil"');
    expect(page).toContain('"offlineHoldEnded"');
    expect(page).toContain('o("noStatusChange")');
    // Existing confirmed rows outside the pay-at-property exception are
    // reported, not rewritten.
    expect(page).toContain("confirmedBalanceReservations");
    expect(page).toContain('o("confirmedBalanceWarning")');
    expect(page).toContain('id="confirm-blocked-balance"');
    expect(page).toContain("disabled={busy || blocked}");
    // Backend enforces the same rule on create and on status change, and
    // audits a confirmation that still carries a balance.
    const statusRoute = read("backend/src/routes/admin.ts");
    expect(statusRoute).toContain("confirmationDueMinor(row.price)");
    expect(statusRoute).toContain("confirmWithBalanceAllowed(");
    expect(statusRoute).toContain("confirmedWithOutstandingBalance");
    const create = read("backend/src/booking.ts");
    expect(create).toContain('fail(409, "payment_required_before_confirmation")');
    expect(create).toContain("confirmWithBalanceAllowed(input.source, snapshot.payment)");
    expect(create).toContain("confirmedWithOutstandingBalance: confirmedWithBalance");
    expect(create).not.toContain(
      'sourceChannel === "booking_com" || sourceChannel === "expedia") &&\n      (input.initialPayment',
    );
  });

  it("keeps the offline pending hold migration and expiry wiring", () => {
    const migration = read("backend/migrations/0031_offline_pending_hold.sql");
    expect(migration).toContain("offline_pending_hold_hours integer NOT NULL DEFAULT 24");
    expect(migration).toContain("BETWEEN 1 AND 168");
    expect(migration).toContain("source = 'staff' AND status = 'pending'");
    const booking = read("backend/src/booking.ts");
    expect(booking).toContain("reservation.offline_hold_expired");
    expect(booking).toContain(
      "offlinePendingHoldHours(quoted.settings.offline_pending_hold_hours)",
    );
    const rates = read("src/routes/_authenticated/admin.rates.tsx");
    expect(rates).toContain('bc("adm.rates.offlineHold")');
    expect(rates).toContain("offlinePendingHoldHours");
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
