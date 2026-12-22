import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { seedBookingData } from "./fixtures/booking-fixture";
import { enrichBookingDemo } from "./fixtures/booking-demo-fixture";
import { financeSummary, reservationFinance } from "@/lib/booking/finance";
import { canArchiveReservation, isPendingReservationStatus } from "@/lib/booking/engine";
import { reservationPaymentState } from "@/lib/booking/payment-state";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import type { ReservationStatus } from "@/lib/booking/types";

const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("Instinct admin reservations batch", () => {
  it("zeroes a cancelled balance and excludes it from balance totals", () => {
    const base = enrichBookingDemo(seedBookingData());
    const source = base.reservations.find((r) => r.status === "pending");
    if (!source) throw new Error("missing pending fixture");
    const cancelled = { ...source, id: "cancelled-copy", status: "cancelled" as const };
    const data = { ...base, reservations: [...base.reservations, cancelled] };
    const finance = reservationFinance(data, cancelled);
    expect(finance.balanceMinor).toBe(0);
    expect(finance.outstanding).toBe(0);
    const summary = financeSummary(data);
    expect(summary.balanceMinor).toBe(
      data.reservations
        .filter((r) => r.status !== "cancelled")
        .reduce((sum, r) => sum + reservationFinance(data, r).balanceMinor, 0),
    );
    // A live unpaid booking still owes its balance; confirmation is
    // blocked by that balance unless the frozen policy is
    // pay-at-property for a staff booking (Instinct #76).
    const pending = data.reservations.find((r) => r.status === "pending");
    if (!pending) throw new Error("missing pending fixture");
    expect(reservationFinance(data, pending).balanceMinor).toBeGreaterThan(0);
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(page).toContain('const blocked = to === "confirmed" && confirmBlocked');
    expect(page).toContain('res.status === "cancelled" ? "—" : price(financial.balanceMinor)');
    // Guest-facing payment state must not surface a cancelled balance.
    const guestState = reservationPaymentState(data, cancelled);
    expect(guestState.dueNowMinor).toBe(0);
    expect(guestState.outstandingMinor).toBe(0);
    expect(guestState.propertyBalanceMinor).toBe(0);
    expect(page).toContain('res.status === "cancelled" ? "—"');
  });

  it("archives only finished reservations with no payments, never deletes", () => {
    expect(canArchiveReservation({ status: "cancelled", archivedAt: null }, 0)).toBe(true);
    expect(canArchiveReservation({ status: "expired", archivedAt: null }, 0)).toBe(true);
    expect(canArchiveReservation({ status: "payment_failed", archivedAt: null }, 0)).toBe(true);
    expect(canArchiveReservation({ status: "cancelled", archivedAt: null }, 1)).toBe(false);
    expect(canArchiveReservation({ status: "pending", archivedAt: null }, 0)).toBe(false);
    expect(canArchiveReservation({ status: "confirmed", archivedAt: null }, 0)).toBe(false);
    expect(canArchiveReservation({ status: "awaiting_payment", archivedAt: null }, 0)).toBe(false);
    expect(
      canArchiveReservation({ status: "cancelled", archivedAt: "2026-12-19T00:00:00Z" }, 0),
    ).toBe(false);

    expect(isAllowedApiRoute("POST", "/api/admin/reservations/abc-123/archive")).toBe(true);
    expect(isAllowedApiRoute("DELETE", "/api/admin/reservations/abc-123")).toBe(false);

    const route = read("backend/src/routes/admin-crud.ts");
    expect(route).toContain('app.post("/api/admin/reservations/:id/archive"');
    expect(route).toContain("requireAdmin");
    expect(route).toContain("reservation_has_payments");
    expect(route).toContain("reservation_not_archivable");
    expect(route).not.toContain('app.delete("/api/admin/reservations/:id"');
    const migration = read("backend/migrations/0028_reservation_archive.sql");
    expect(migration).toContain("archived_at");
    expect(migration).not.toContain("DELETE FROM reservations");
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(page).toContain("visibleReservations");
    expect(page).toContain('status === "archived"');
    expect(page).toContain("archiveBlockedPayments");
    // Archived rows are restorable by an admin, with audit, no delete.
    expect(isAllowedApiRoute("POST", "/api/admin/reservations/abc-123/restore")).toBe(true);
    expect(route).toContain('app.post("/api/admin/reservations/:id/restore"');
    expect(route).toContain("reservation.restored");
    expect(page).toContain('o("restoreReservation")');
  });

  it("does not repeat source, paid and balance inside reservation detail", () => {
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    const detail = page.slice(page.indexOf("function ReservationDetail"));
    const fullDetail = detail.slice(detail.indexOf('bc("adm.res.detail")'));
    // Summary strip keeps one copy of each; the separate manual modal is not shown with it.
    expect(fullDetail.match(/bc\("adm\.res\.paid"\)/g)).toHaveLength(1);
    expect(fullDetail.match(/dc\("balance"\)/g)).toHaveLength(1);
    expect(fullDetail.match(/o\("source"\)/g)).toHaveLength(1);
    // Tab amount is prominent in header plus copy field, per owner simplification request.
    expect(detail).not.toContain('o("tabDueNow")');
    expect(detail.match(/o\("tabAmountDue"\)/g)).toHaveLength(2);
  });

  it("keeps an offline success step with view, create-another and done actions", () => {
    const modal = read("src/components/admin/ManualBookingModal.tsx");
    expect(modal).toContain("setCreated({");
    expect(modal).toContain('o("viewReservation")');
    expect(modal).toContain('o("createAnother")');
    expect(modal).toContain('o("done")');
    expect(modal).toContain("onCreated(created.id)");
    // A second booking must not replay the first idempotency key.
    expect(modal).toContain("setRequestId(crypto.randomUUID())");
    // Confirming still requires the policy target in the offline form.
    expect(modal).toContain("disabled={confirmUnavailable}");
  });

  it("classifies pending as needing payment or confirmation", () => {
    const expected: Record<ReservationStatus, boolean> = {
      pending: true,
      awaiting_payment: true,
      payment_failed: true,
      confirmed: false,
      cancelled: false,
      expired: false,
      refund_pending: false,
      refunded: false,
    };
    for (const [status, pending] of Object.entries(expected)) {
      expect(isPendingReservationStatus(status as ReservationStatus), status).toBe(pending);
    }
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(page).toContain("isPendingReservationStatus(r.status)");
    expect(page).toContain("pendingCount");
  });

  it("uses custom errors only, without native duplicate validation", () => {
    const page = read("src/routes/_authenticated/admin.reservations.tsx");
    expect(page.match(/noValidate/g)).toHaveLength(3);
    const deposits = read("src/routes/_authenticated/admin.deposits.tsx");
    expect(deposits).toContain("noValidate");
    const modal = read("src/components/admin/ManualBookingModal.tsx");
    expect(modal).toContain("noValidate");
    // Tab blockers and field errors list each reason once.
    expect(page).not.toContain(".map((blocker) => tabBlockerCopy[blocker])\n          .join");
  });
});
