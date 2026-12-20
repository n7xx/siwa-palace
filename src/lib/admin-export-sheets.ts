import { importedText } from "@/lib/booking-listing-copy";
import { financeSummary, reservationFinance } from "@/lib/booking/finance";
import type { BookingData, PaymentRecord, Reservation } from "@/lib/booking/types";
import { inExportRange, type ExportRange, type ExportSheet } from "@/lib/admin-export";
import type { SiteLang } from "@/lib/locales";

const ar = (lang: string) => lang === "ar";
const money = (minor: number) => minor / 100;
const categoryName = (data: BookingData, id: string, lang: SiteLang) =>
  importedText(data.categories.find((c) => c.id === id)?.name ?? { en: "" }, lang) || id;
const roomLabels = (data: BookingData, r: Reservation) =>
  (r.roomLabels?.length
    ? r.roomLabels
    : (r.roomIds ?? (r.roomId ? [r.roomId] : [])).map(
        (id) => data.rooms.find((room) => room.id === id)?.label ?? id,
      )
  ).join(", ");

export function reservationSheet(
  data: BookingData,
  reservations: Reservation[],
  lang: SiteLang,
  range: ExportRange,
  name = ar(lang) ? "الحجوزات" : "Reservations",
): ExportSheet {
  return {
    name,
    columns: ar(lang)
      ? [
          "المرجع",
          "الحالة",
          "الضيف",
          "الإيميل",
          "الموبايل",
          "الدولة",
          "المصدر",
          "مرجع خارجي",
          "الوصول",
          "المغادرة",
          "الليالي",
          "الغرف",
          "نوع الغرفة",
          "أرقام الغرف",
          "البالغون",
          "الأطفال",
          "الإجمالي USD",
          "المدفوع USD",
          "الباقي USD",
          "العربون USD",
          "العمولة USD",
          "تاريخ الإنشاء",
          "ملاحظات",
        ]
      : [
          "Reference",
          "Status",
          "Guest",
          "Email",
          "Phone",
          "Country",
          "Source",
          "External reference",
          "Check-in",
          "Check-out",
          "Nights",
          "Rooms",
          "Room type",
          "Room labels",
          "Adults",
          "Children",
          "Total USD",
          "Paid USD",
          "Balance USD",
          "Deposit USD",
          "Commission USD",
          "Created",
          "Notes",
        ],
    rows: reservations
      .filter((r) => inExportRange(r.checkIn, range))
      .map((r) => {
        const finance = reservationFinance(data, r);
        return [
          r.reference,
          r.status,
          r.guest.name,
          r.guest.email,
          r.guest.phone,
          r.guest.country,
          r.sourceChannel ?? r.source ?? "website",
          r.externalReference ?? "",
          r.checkIn,
          r.checkOut,
          r.nights,
          r.rooms,
          categoryName(data, r.categoryId, lang),
          roomLabels(data, r),
          r.adults,
          r.children,
          money(r.price.totalMinor),
          money(finance.net),
          money(finance.balanceMinor),
          money(r.price.depositMinor),
          money(r.commissionMinor ?? 0),
          r.createdAt,
          r.notes,
        ];
      }),
  };
}

export function paymentSheet(
  data: BookingData,
  payments: PaymentRecord[],
  lang: SiteLang,
  range: ExportRange,
): ExportSheet {
  return {
    name: ar(lang) ? "المدفوعات" : "Payments",
    columns: ar(lang)
      ? [
          "التاريخ",
          "مرجع الحجز",
          "الضيف",
          "النوع",
          "الحالة",
          "الطريقة",
          "المبلغ USD",
          "مرجع خارجي",
          "ملاحظة",
        ]
      : [
          "Date",
          "Booking reference",
          "Guest",
          "Kind",
          "Status",
          "Method",
          "Amount USD",
          "External reference",
          "Note",
        ],
    rows: payments
      .filter((p) => inExportRange(p.createdAt, range))
      .map((p) => {
        const reservation = data.reservations.find((r) => r.id === p.reservationId);
        return [
          p.createdAt,
          reservation?.reference ?? p.reservationId,
          reservation?.guest.name ?? "",
          p.kind,
          p.status,
          p.method,
          money(p.amountMinor),
          p.externalReference ?? "",
          p.note ?? "",
        ];
      }),
  };
}

export function overviewSheets(
  data: BookingData,
  lang: SiteLang,
  range: ExportRange,
): ExportSheet[] {
  const reservations = data.reservations.filter((r) => inExportRange(r.checkIn, range));
  const finance = financeSummary({ ...data, reservations });
  return [
    {
      name: ar(lang) ? "النظرة العامة" : "Overview",
      columns: [ar(lang) ? "المؤشر" : "Metric", ar(lang) ? "القيمة" : "Value"],
      rows: [
        [ar(lang) ? "الحجوزات" : "Reservations", reservations.length],
        [
          ar(lang) ? "المؤكدة" : "Confirmed",
          reservations.filter((r) => r.status === "confirmed").length,
        ],
        [
          ar(lang) ? "قيد الانتظار" : "Pending",
          reservations.filter((r) => r.status === "pending" || r.status === "awaiting_payment")
            .length,
        ],
        [
          ar(lang) ? "الملغية" : "Cancelled",
          reservations.filter((r) => r.status === "cancelled").length,
        ],
        [ar(lang) ? "أنواع الغرف" : "Room types", data.categories.length],
        [ar(lang) ? "الغرف الفعلية" : "Physical rooms", data.rooms.length],
        [ar(lang) ? "إجمالي الحجوزات USD" : "Booked USD", money(finance.booked)],
        [ar(lang) ? "المحصل USD" : "Collected USD", money(finance.collected)],
        [ar(lang) ? "المسترد USD" : "Refunded USD", money(finance.refunded)],
        [ar(lang) ? "الصافي USD" : "Net USD", money(finance.net)],
        [ar(lang) ? "الباقي USD" : "Outstanding USD", money(finance.outstanding)],
      ],
    },
    reservationSheet(data, reservations, lang, { from: "", to: "" }),
    paymentSheet(data, data.payments, lang, range),
  ];
}

export function ratesSheets(data: BookingData, lang: SiteLang): ExportSheet[] {
  return [
    {
      name: ar(lang) ? "خطط الأسعار" : "Rate plans",
      columns: ar(lang)
        ? [
            "الخطة",
            "نوع الغرفة",
            "سعر الليلة USD",
            "الدفع",
            "العربون %",
            "الإلغاء",
            "أقل ليالي",
            "أقصى ليالي",
            "نشطة",
            "مؤرشفة",
            "بيانات تجريبية",
            "أسعار موسمية",
            "سعر إشغال فرد USD",
            "سعر إشغال فردين USD",
            "سعر إشغال 3 أفراد USD",
            "تسعير بالفرد",
            "سعر الفرد USD",
          ]
        : [
            "Plan",
            "Room type",
            "Nightly USD",
            "Payment",
            "Deposit %",
            "Cancellation",
            "Min nights",
            "Max nights",
            "Active",
            "Archived",
            "Test data",
            "Seasonal rates",
            "1 guest USD",
            "2 guests USD",
            "3 guests USD",
            "Per-person pricing",
            "Per person USD",
          ],
      rows: data.ratePlans.map((p) => [
        importedText(p.name, lang),
        categoryName(data, p.categoryId, lang),
        money(p.nightlyRateMinor),
        p.payment,
        data.categories.find((c) => c.id === p.categoryId)?.depositPercent ?? p.depositPercent,
        p.cancellation,
        p.minNights ?? 1,
        p.maxNights ?? 60,
        p.active,
        !!p.archived,
        !!p.isTest,
        (p.seasonalRates ?? [])
          .map((s) => `${s.start}–${s.end}: ${money(s.nightlyRateMinor)}`)
          .join("; "),
        p.occupancy1RateMinor ? money(p.occupancy1RateMinor) : "",
        p.occupancy2RateMinor ? money(p.occupancy2RateMinor) : "",
        p.occupancy3RateMinor ? money(p.occupancy3RateMinor) : "",
        !!p.perPersonPricingEnabled,
        p.perPersonRateMinor ? money(p.perPersonRateMinor) : "",
      ]),
    },
    {
      name: ar(lang) ? "السياسات" : "Policies",
      columns: [ar(lang) ? "الإعداد" : "Setting", ar(lang) ? "القيمة" : "Value"],
      rows: Object.entries(data.settings).map(([key, value]) => [key, String(value ?? "")]),
    },
    {
      name: ar(lang) ? "عربون الغرف" : "Room deposits",
      columns: [ar(lang) ? "نوع الغرفة" : "Room type", ar(lang) ? "العربون %" : "Deposit %"],
      rows: data.categories.map((c) => [importedText(c.name, lang), c.depositPercent ?? 0]),
    },
  ];
}
