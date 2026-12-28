// Reusable transactional email templates (English + Arabic), pure functions so they are testable.
export type EmailKind =
  | "request_received"
  | "confirmed"
  | "rejected"
  | "cancelled"
  | "dates_changed"
  | "staff_new_booking"
  | "staff_new_message";

export interface EmailPayload {
  reference?: string;
  guest_name?: string;
  room_name?: Record<string, string> | null;
  check_in?: string;
  check_out?: string;
  nights?: number;
  adults?: number;
  children?: number;
  rooms?: number;
  status?: string;
  total_minor?: number | null;
  currency?: string;
  old_check_in?: string | null;
  old_check_out?: string | null;
  old_total_minor?: number | null;
  source?: string;
  name?: string;
  email?: string;
  subject?: string;
  message?: string;
}
export interface HotelContact {
  email: string;
  phone: string;
  address: string;
  siteUrl: string;
}

const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );
const money = (minor: number | null | undefined, currency = "USD") =>
  typeof minor === "number"
    ? new Intl.NumberFormat("en-GB", {
        style: "currency",
        currency: "USD",
        minimumFractionDigits: 2,
      }).format(minor / 100)
    : "—";
const date = (d?: string | null) =>
  d
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(d + "T00:00:00Z"))
    : "—";

const COPY: Record<
  Exclude<EmailKind, "staff_new_booking" | "staff_new_message">,
  { subject: string; en: string; ar: string; statusEn: string; statusAr: string }
> = {
  request_received: {
    subject: "We received your reservation request",
    statusEn: "Request received — awaiting confirmation",
    statusAr: "تم استلام الطلب — في انتظار التأكيد",
    en: "Thank you for choosing Siwa Palace. Our team will review availability and confirm your stay shortly. No payment has been taken online.",
    ar: "شكرًا لاختيارك سيوه بالاس. سيراجع فريقنا التوفر ويؤكد إقامتك قريبًا. لم يتم تحصيل أي مبلغ عبر الإنترنت.",
  },
  confirmed: {
    subject: "Your stay is confirmed",
    statusEn: "Confirmed",
    statusAr: "مؤكد",
    en: "Good news — your reservation at Siwa Palace is confirmed. We look forward to welcoming you.",
    ar: "خبر سعيد — تم تأكيد حجزك في سيوه بالاس. نتطلع لاستقبالك.",
  },
  rejected: {
    subject: "We could not confirm your reservation request",
    statusEn: "Not confirmed",
    statusAr: "لم يتم التأكيد",
    en: "We are sorry — we are unable to confirm this request for the selected dates. Please contact us to find another option.",
    ar: "نعتذر — لا يمكننا تأكيد هذا الطلب للتواريخ المختارة. تواصل معنا لإيجاد بديل.",
  },
  cancelled: {
    subject: "Your reservation has been cancelled",
    statusEn: "Cancelled",
    statusAr: "ملغي",
    en: "Your reservation at Siwa Palace has been cancelled. If this was not expected, please contact us.",
    ar: "تم إلغاء حجزك في سيوه بالاس. إذا لم يكن ذلك متوقعًا، يرجى التواصل معنا.",
  },
  dates_changed: {
    subject: "Your reservation dates have changed",
    statusEn: "Dates updated",
    statusAr: "تم تعديل التواريخ",
    en: "The dates of your reservation at Siwa Palace have been updated. Please review the new details below.",
    ar: "تم تعديل تواريخ حجزك في سيوه بالاس. يرجى مراجعة التفاصيل الجديدة أدناه.",
  },
};

export function renderEmail(
  kind: EmailKind,
  p: EmailPayload,
  hotel: HotelContact,
): { subject: string; html: string; text: string } {
  if (kind === "staff_new_booking") {
    const subject = `New booking ${p.reference ?? ""} (${p.source === "staff" ? "staff" : "website"})`;
    const text = `${subject}\nGuest: ${p.guest_name}\nRoom: ${p.room_name?.["en"] ?? ""}\n${date(p.check_in)} → ${date(p.check_out)}\nStatus: ${p.status}\n${hotel.siteUrl}/admin/reservations`;
    return {
      subject,
      text,
      html: `<div style="background:#F1E7D7;padding:32px 16px;font-family:Arial,sans-serif;color:#3A2115"><div style="max-width:640px;margin:auto;background:#fff;border:1px solid #E3D3BE;border-radius:18px;overflow:hidden"><div style="height:6px;background:#5684B0"></div><div style="padding:28px 36px;background:#531E0E;color:#fff"><div style="font-family:Georgia,serif;font-size:32px">Siwa Palace</div><div style="margin-top:6px;font-size:11px;letter-spacing:3px;color:#C3D1E6">SIWA OASIS · EGYPT</div></div><div style="padding:32px 36px"><div style="font-size:11px;font-weight:bold;letter-spacing:2px;color:#C16630">STAFF ALERT</div><h1 style="font-family:Georgia,serif;color:#531E0E">New booking request</h1><pre style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:15px;line-height:1.65">${esc(text)}</pre></div></div></div>`,
    };
  }
  if (kind === "staff_new_message") {
    const subject = `New contact message: ${p.subject ?? ""}`;
    const text = `${p.name} <${p.email}>\n\n${p.message}\n\n${hotel.siteUrl}/admin/messages`;
    return {
      subject,
      text,
      html: `<div style="background:#F1E7D7;padding:32px 16px;font-family:Arial,sans-serif;color:#3A2115"><div style="max-width:640px;margin:auto;background:#fff;border:1px solid #E3D3BE;border-radius:18px;overflow:hidden"><div style="height:6px;background:#5684B0"></div><div style="padding:28px 36px;background:#531E0E;color:#fff"><div style="font-family:Georgia,serif;font-size:32px">Siwa Palace</div><div style="margin-top:6px;font-size:11px;letter-spacing:3px;color:#C3D1E6">SIWA OASIS · EGYPT</div></div><div style="padding:32px 36px"><div style="font-size:11px;font-weight:bold;letter-spacing:2px;color:#C16630">STAFF ALERT</div><h1 style="font-family:Georgia,serif;color:#531E0E">New contact message</h1><pre style="white-space:pre-wrap;font-family:Arial,sans-serif;font-size:15px;line-height:1.65">${esc(text)}</pre></div></div></div>`,
    };
  }
  const c = COPY[kind];
  const room = p.room_name?.["en"] || "Room";
  const guests = (p.adults ?? 0) + (p.children ?? 0);
  const manage = `${hotel.siteUrl}/manage?ref=${encodeURIComponent(p.reference ?? "")}`;
  const rows: [string, string][] = [
    ["Booking reference / رقم الحجز", p.reference ?? ""],
    ["Room / الغرفة", room],
    ["Check-in / الوصول", date(p.check_in)],
    ["Check-out / المغادرة", date(p.check_out)],
    ["Guests / الضيوف", `${guests}${p.rooms && p.rooms > 1 ? ` · ${p.rooms} rooms` : ""}`],
    ["Status / الحالة", `${c.statusEn} / ${c.statusAr}`],
    ["Total / الإجمالي", money(p.total_minor, p.currency)],
  ];
  if (kind === "dates_changed")
    rows.splice(2, 0, [
      "Previous dates / التواريخ السابقة",
      `${date(p.old_check_in)} → ${date(p.old_check_out)}`,
    ]);
  if (kind === "dates_changed" && p.old_total_minor !== p.total_minor)
    rows.push(["Previous total / الإجمالي السابق", money(p.old_total_minor, p.currency)]);
  const contact = [
    hotel.phone && `Phone: ${hotel.phone}`,
    hotel.email && `Email: ${hotel.email}`,
    hotel.address,
  ]
    .filter(Boolean)
    .join(" · ");
  const subject = `${c.subject} — ${p.reference ?? ""} · Siwa Palace`;
  const text = [
    `Dear ${p.guest_name ?? "guest"},`,
    "",
    c.en,
    c.ar,
    "",
    ...rows.map(([k, v]) => `${k}: ${v}`),
    "",
    `Manage your booking (reference + email): ${manage}`,
    "",
    contact,
    "Siwa Palace — Siwa Oasis, Egypt",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#F1E7D7;font-family:Georgia,'Times New Roman',serif;color:#3A2115">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 0"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid #E3D3BE;border-radius:18px;overflow:hidden">
<tr><td style="padding:30px 40px;background:#531E0E;color:#ffffff"><div style="font-family:Georgia,serif;font-size:34px">Siwa Palace</div><div style="font-size:12px;color:#C3D1E6;letter-spacing:3px;text-transform:uppercase">Siwa Oasis · Egypt</div></td></tr>
<tr><td style="padding:36px 40px;font-family:Arial,sans-serif;font-size:15px;line-height:1.6">
<p>Dear ${esc(p.guest_name ?? "guest")},</p><p>${esc(c.en)}</p><p dir="rtl" style="text-align:right">${esc(c.ar)}</p>
<table role="presentation" width="100%" cellpadding="8" cellspacing="0" style="margin:20px 0;border-collapse:collapse;font-size:14px">
${rows.map(([k, v]) => `<tr><td style="border-bottom:1px solid #E3D3BE;color:#7A5B47">${esc(k)}</td><td style="border-bottom:1px solid #E3D3BE;font-weight:bold;color:#531E0E">${esc(v)}</td></tr>`).join("")}
</table>
<p><a href="${esc(manage)}" style="display:inline-block;background:#783215;color:#fff;text-decoration:none;padding:14px 28px;border-radius:999px;font-weight:bold">Manage your booking</a></p>
<p style="font-size:13px;color:#7A5B47">To view or cancel, open the link and enter your booking reference and this email address.</p>
</td></tr>
<tr><td style="padding:24px 40px;background:#FBF7EF;border-top:1px solid #E3D3BE;font-family:Arial,sans-serif;font-size:12px;color:#7A5B47">${esc(contact)}<br>Siwa Palace — Siwa Oasis, Egypt</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html, text };
}
