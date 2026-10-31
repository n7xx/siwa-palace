// Test-only fixture: fictional rooms and rates used by unit tests. Never shipped to visitors.
import type { BookingData, L7 } from "@/lib/booking/types";
import { roomReferencePhotos } from "@/lib/room-reference-media";

/** Labeled illustrative reference photos so sample rooms are testable end-to-end. */
const samplePhotos = (kind: "single" | "double" | "triple") =>
  roomReferencePhotos(kind).slice(0, 4).map((p) => p.url);



const translations: Record<string, [string,string,string,string,string]> = {
  'Sample single room':['Chambre simple · exemple','Einzelzimmer · Beispiel','Camera singola · esempio','Habitación individual · ejemplo','Одноместный номер · пример'],
  'Sample double room':['Chambre double · exemple','Doppelzimmer · Beispiel','Camera doppia · esempio','Habitación doble · ejemplo','Двухместный номер · пример'],
  'Sample triple room':['Chambre triple · exemple','Dreibettzimmer · Beispiel','Camera tripla · esempio','Habitación triple · ejemplo','Трёхместный номер · пример'],
  'Flexible — pay at property (sample)':['Flexible — paiement sur place · exemple','Flexibel — vor Ort zahlen · Beispiel','Flessibile — pagamento in struttura · esempio','Flexible — pago en el alojamiento · ejemplo','Гибкий — оплата в отеле · пример'],
  'Non-refundable — full prepayment (sample)':['Non remboursable — prépaiement intégral · exemple','Nicht erstattbar — Vorauszahlung · Beispiel','Non rimborsabile — pagamento anticipato · esempio','No reembolsable — prepago completo · ejemplo','Невозвратный — полная предоплата · пример'],
  'Flexible — 30% deposit (sample)':['Flexible — acompte de 30 % · exemple','Flexibel — 30 % Anzahlung · Beispiel','Flessibile — acconto 30% · esempio','Flexible — depósito del 30% · ejemplo','Гибкий — предоплата 30% · пример'],
};
const L = (en: string, ar: string): L7 => {
  const row = translations[en] ?? ['Chambre fictive de démonstration. Les détails réels doivent être vérifiés.','Fiktives Beispielzimmer. Echte Angaben müssen bestätigt werden.','Camera fittizia di esempio. Verificare le informazioni reali.','Habitación ficticia de demostración. Verificar los datos reales.','Вымышленный пример номера. Реальные сведения требуют проверки.'];
  return { en, ar, fr: row[0] ?? en, de: row[1] ?? en, it: row[2] ?? en, es: row[3] ?? en, ru: row[4] ?? en };
};

function _unusedEmpty(): BookingData {
  return {
    version: BOOKING_SCHEMA_VERSION,
    categories: [],
    rooms: [],
    ratePlans: [],
    blocks: [],
    reservations: [],
    payments: [],
    holds: [],
    settings: {
      baseCurrency: "EGP",
      taxPercent: 14,
      serviceFeeMinor: 0,
      holdMinutes: 30,
      checkInTime: "14:00",
      checkOutTime: "12:00",
      contactEmail: "",
      contactPhone: "",
    },
    audit: [],
  };
}


import { emptyBookingData } from '@/lib/booking/seed';
/**
 * Sample development dataset. Every record carries sample: true and is shown
 * with a "sample data" label; none of it is verified hotel information.
 */
export function seedBookingData(): BookingData {
  const base = emptyBookingData();
  const catSingle = {
    id: "cat-sample-single",
    name: L("Sample single room", "غرفة مفردة تجريبية"),
    description: L(
      "Sample development record — a single room with one bed. Replace with verified room information.",
      "سجل تجريبي للتطوير — غرفة مفردة بسرير واحد. استبدلها بمعلومات موثقة.",
    ),
    maxOccupancy: 1,
    beds: "1 single bed",
    amenities: ["Wi-Fi", "Fan", "Shared bathroom"],
    photos: samplePhotos("single"),
    active: true,
    sample: true as const,
  };
  const catDouble = {
    id: "cat-sample-double",
    name: L("Sample double room", "غرفة مزدوجة تجريبية"),
    description: L(
      "Sample development record — a double room with two beds. Replace with verified room information.",
      "سجل تجريبي للتطوير — غرفة مزدوجة بسريرين. استبدلها بمعلومات موثقة.",
    ),
    maxOccupancy: 2,
    beds: "2 twin beds",
    amenities: ["Wi-Fi", "Fan", "Private bathroom"],
    photos: samplePhotos("double"),
    active: true,
    sample: true as const,
  };
  const catTriple = {
    id: "cat-sample-triple",
    name: L("Sample triple room", "غرفة ثلاثية تجريبية"),
    description: L(
      "Sample development record — a family room sleeping three. Replace with verified room information.",
      "سجل تجريبي للتطوير — غرفة عائلية لثلاثة أشخاص. استبدلها بمعلومات موثقة.",
    ),
    maxOccupancy: 3,
    beds: "3 beds",
    amenities: ["Wi-Fi", "Fan", "Private bathroom", "Terrace"],
    photos: samplePhotos("triple"),
    active: true,
    sample: true as const,
  };
  return {
    ...base,
    categories: [catSingle, catDouble, catTriple],
    rooms: [
      { id: "room-sample-1", categoryId: catSingle.id, label: "S1", active: true, sample: true },
      { id: "room-sample-2", categoryId: catSingle.id, label: "S2", active: true, sample: true },
      { id: "room-sample-3", categoryId: catDouble.id, label: "D1", active: true, sample: true },
      { id: "room-sample-4", categoryId: catDouble.id, label: "D2", active: true, sample: true },
      { id: "room-sample-5", categoryId: catDouble.id, label: "D3", active: true, sample: true },
      { id: "room-sample-6", categoryId: catTriple.id, label: "T1", active: true, sample: true },
      { id: "room-sample-7", categoryId: catTriple.id, label: "T2", active: true, sample: true },
    ],
    ratePlans: [
      {
        id: "rate-sample-single-flex",
        categoryId: catSingle.id,
        name: L("Flexible — pay at property (sample)", "مرن — الدفع في الموقع (تجريبي)"),
        nightlyRateMinor: 120000, // EGP 1,200.00
        cancellation: "flexible",
        payment: "pay_at_property",
        depositPercent: 0,
        active: true,
        sample: true,
      },
      {
        id: "rate-sample-single-prepay",
        categoryId: catSingle.id,
        name: L("Non-refundable — full prepayment (sample)", "غير قابل للاسترداد — دفع كامل (تجريبي)"),
        nightlyRateMinor: 100000,
        cancellation: "non_refundable",
        payment: "full_prepay",
        depositPercent: 100,
        active: true,
        sample: true,
      },
      {
        id: "rate-sample-flex",
        categoryId: catDouble.id,
        name: L("Flexible — pay at property (sample)", "مرن — الدفع في الموقع (تجريبي)"),
        nightlyRateMinor: 180000, // EGP 1,800.00
        cancellation: "flexible",
        payment: "pay_at_property",
        depositPercent: 0,
        active: true,
        sample: true,
      },
      {
        id: "rate-sample-prepay",
        categoryId: catDouble.id,
        name: L("Non-refundable — full prepayment (sample)", "غير قابل للاسترداد — دفع كامل (تجريبي)"),
        nightlyRateMinor: 150000,
        cancellation: "non_refundable",
        payment: "full_prepay",
        depositPercent: 100,
        active: true,
        sample: true,
      },
      {
        id: "rate-sample-triple-flex",
        categoryId: catTriple.id,
        name: L("Flexible — 30% deposit (sample)", "مرن — عربون 30% (تجريبي)"),
        nightlyRateMinor: 240000,
        cancellation: "flexible",
        payment: "deposit",
        depositPercent: 30,
        active: true,
        sample: true,
      },
      {
        id: "rate-sample-triple-prepay",
        categoryId: catTriple.id,
        name: L("Non-refundable — full prepayment (sample)", "غير قابل للاسترداد — دفع كامل (تجريبي)"),
        nightlyRateMinor: 210000,
        cancellation: "non_refundable",
        payment: "full_prepay",
        depositPercent: 100,
        active: true,
        sample: true,
      },
    ],
    audit: [
      {
        id: "audit-seed",
        at: new Date().toISOString(),
        action: "seed",
        detail: "Sample development dataset initialized",
      },
    ],
  };
}
