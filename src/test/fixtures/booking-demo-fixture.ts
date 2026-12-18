// Test-only fictional reservations and payments.
import type { BookingData, Reservation, ReservationStatus } from "@/lib/booking/types";
import type { StoreData } from "@/lib/types";
import { addCalendarDays, categoryAvailability, quote, todayISO } from "@/lib/booking/engine";
import { demoL } from "@/lib/dashboard-copy";
import { roomReferencePhotos } from "@/lib/room-reference-media";

export function enrichBookingDemo(base: BookingData): BookingData {
  const data = structuredClone(base);
  const today = todayISO();
  const names = [
    "Maya Hassan",
    "Omar Nabil",
    "Lina Moreau",
    "Adam Fischer",
    "Sara Rossi",
    "Nour Karim",
    "Alex Morgan",
    "Leila Samir",
  ];
  const scenarios: {
    offset: number;
    nights: number;
    status: ReservationStatus;
    plan: number;
    paid: boolean;
    refund?: boolean;
    pending?: boolean;
  }[] = [
    { offset: 0, nights: 3, status: "confirmed", plan: 0, paid: false },
    { offset: -2, nights: 2, status: "confirmed", plan: 2, paid: true },
    { offset: 2, nights: 4, status: "confirmed", plan: 3, paid: true },
    { offset: 6, nights: 3, status: "awaiting_payment", plan: 2, paid: false },
    { offset: 10, nights: 2, status: "pending", plan: 1, paid: false },
    { offset: 14, nights: 3, status: "refunded", plan: 2, paid: true, refund: true },
    { offset: 17, nights: 2, status: "payment_failed", plan: 3, paid: false },
    { offset: 20, nights: 4, status: "refund_pending", plan: 2, paid: true, pending: true },
  ];
  scenarios.forEach((scenario, i) => {
    const id = `demo-reservation-${i + 1}`;
    if (data.reservations.some((r) => r.id === id)) return;
    const plan = data.ratePlans.filter((p) => p.sample)[scenario.plan];
    const category = data.categories.find((c) => c.id === plan?.categoryId && c.sample);
    if (!plan || !category) return;
    const checkIn = addCalendarDays(today, scenario.offset);
    const checkOut = addCalendarDays(checkIn, scenario.nights);
    if (
      ["confirmed", "pending", "awaiting_payment"].includes(scenario.status) &&
      categoryAvailability(data, category.id, checkIn, checkOut) < 1
    )
      return;
    const pricing = quote({
      category,
      ratePlan: plan,
      checkIn: today,
      checkOut: addCalendarDays(today, scenario.nights),
      rooms: 1,
      adults: category.maxOccupancy,
      children: 0,
      taxPercent: data.settings.taxPercent,
      serviceFeeMinor: data.settings.serviceFeeMinor,
    });
    if (!pricing.ok) return;
    const price = {
      ...pricing.price,
      nightly: pricing.price.nightly.map((n, j) => ({ ...n, date: addCalendarDays(checkIn, j) })),
    };
    const createdAt = `${addCalendarDays(today, -i - 1)}T10:30:00.000Z`;
    const reservation: Reservation = {
      id,
      reference: `SP-DEMO${i + 1}`,
      categoryId: category.id,
      roomId: null,
      ratePlanId: plan.id,
      checkIn,
      checkOut,
      nights: scenario.nights,
      rooms: 1,
      adults: category.maxOccupancy,
      children: 0,
      guest: {
        name: names[i] ?? "Demo guest",
        email: `guest${i + 1}@example.invalid`,
        phone: "",
        country: ["Egypt", "France", "Germany", "Italy"][i % 4] ?? "Egypt",
        arrivalTime: "15:00",
        requests: "Fictional guest for demonstration only",
      },
      status: scenario.status,
      price,
      ratePlanSnapshot: { name: plan.name, cancellation: plan.cancellation, payment: plan.payment },
      createdAt,
      updatedAt: createdAt,
      notes: "Fictional sample reservation · no real guest or money",
    };
    data.reservations.push(reservation);
    const amount = price.depositMinor || price.totalMinor;
    data.payments.push({
      id: `demo-payment-${i + 1}`,
      reservationId: id,
      kind: "payment",
      amountMinor: amount,
      currency: "USD",
      status: scenario.paid
        ? "succeeded"
        : scenario.status === "payment_failed"
          ? "failed"
          : "pending",
      createdAt,
      method: "cash",
    });
    if (scenario.refund || scenario.pending)
      data.payments.push({
        id: `demo-refund-${i + 1}`,
        reservationId: id,
        kind: "refund",
        amountMinor: amount,
        currency: "USD",
        status: scenario.refund ? "refund_completed" : "refund_pending",
        createdAt,
        method: "cash",
      });
    data.audit.push({
      id: `demo-audit-${i + 1}`,
      at: createdAt,
      action: `sample_${scenario.status}`,
      detail: reservation.reference,
    });
  });
  const room = data.rooms.find((r) => r.sample && r.categoryId.includes("triple"));
  if (room && !data.blocks.some((b) => b.id === "demo-maintenance"))
    data.blocks.push({
      id: "demo-maintenance",
      roomId: room.id,
      start: addCalendarDays(today, 7),
      end: addCalendarDays(today, 9),
      reason: "Sample · routine maintenance",
    });
  return data;
}
