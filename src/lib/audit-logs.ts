import { formatMoney } from "./currency";

export interface AuditLogRow {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  action: string;
  entity: string;
  subjectId: string | null;
  detail: Record<string, unknown>;
  createdAt: string;
}
export interface AuditLogFilters {
  q: string;
  actor: string;
  action: string;
  entity: string;
  subject: string;
  from: string;
  to: string;
}
export const emptyAuditFilters: AuditLogFilters = {
  q: "",
  actor: "",
  action: "",
  entity: "",
  subject: "",
  from: "",
  to: "",
};
export function auditQuery(f: AuditLogFilters, limit = 50, offset = 0, format?: string) {
  const p = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  for (const [k, v] of Object.entries(f)) {
    if (!v) continue;
    p.set(
      k,
      k === "from"
        ? new Date(`${v}T00:00:00+02:00`).toISOString()
        : k === "to"
          ? new Date(new Date(`${v}T00:00:00+02:00`).getTime() + 86400000).toISOString()
          : v,
    );
  }
  if (format) p.set("format", format);
  return p.toString();
}
const sensitive = /(password|token|secret|credential|authorization|cookie)/i;
export function redactAudit(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAudit);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        sensitive.test(k) ? "[redacted]" : redactAudit(v),
      ]),
    );
  return value;
}
export interface AuditChange {
  field: string;
  before: unknown;
  after: unknown;
}
export function auditChanges(detail: Record<string, unknown>): AuditChange[] {
  const out: AuditChange[] = [];
  const pairs: [string, string][] = [
    ["before", "after"],
    ["old", "new"],
    ["previous", "current"],
    ["from", "to"],
  ];
  for (const [b, a] of pairs) {
    if (b in detail || a in detail)
      out.push({
        field: b === "from" ? "status" : b,
        before: redactAudit(detail[b]),
        after: redactAudit(detail[a]),
      });
  }
  const changes = detail["changes"];
  if (changes && typeof changes === "object" && !Array.isArray(changes)) {
    for (const [field, v] of Object.entries(changes as Record<string, unknown>)) {
      if (v && typeof v === "object" && !Array.isArray(v)) {
        const r = v as Record<string, unknown>;
        out.push({
          field,
          before: redactAudit(r["before"] ?? r["old"] ?? r["from"]),
          after: redactAudit(r["after"] ?? r["new"] ?? r["to"]),
        });
      }
    }
  }
  for (const [k, v] of Object.entries(detail)) {
    const m = k.match(/^(.+)_(before|old|previous|from)$/);
    if (m) {
      const suffix =
        m[2] === "before"
          ? "after"
          : m[2] === "old"
            ? "new"
            : m[2] === "previous"
              ? "current"
              : "to";
      const ak = `${m[1]}_${suffix}`;
      if (ak in detail)
        out.push({ field: m[1] ?? "", before: redactAudit(v), after: redactAudit(detail[ak]) });
    }
  }
  return out;
}
export function formatAuditValue(v: unknown, lang = "en", field = "value"): string {
  if (v == null) return isArabic(lang) ? "مش متسجل" : "Not recorded";
  if (Array.isArray(v))
    return v.map((item) => formatAuditValue(item, lang, field)).join(isArabic(lang) ? "، " : ", ");
  if (typeof v === "object")
    return auditDetailLines(v as Record<string, unknown>, lang)
      .map((line) => `${line.label}: ${line.value}`)
      .join(isArabic(lang) ? "؛ " : "; ");
  return formatPlainValue(field, v, lang);
}

export interface AuditDetailLine {
  label: string;
  value: string;
}

const isArabic = (lang: string) => lang === "ar" || lang.startsWith("ar-");

const FIELD_LABELS: Record<string, [string, string]> = {
  status: ["الحالة", "Status"],
  from: ["الحالة قبل التغيير", "Status before"],
  to: ["الحالة بعد التغيير", "Status after"],
  before: ["قبل التغيير", "Before"],
  after: ["بعد التغيير", "After"],
  old: ["القيمة القديمة", "Old value"],
  new: ["القيمة الجديدة", "New value"],
  previous: ["القيمة اللي قبلها", "Previous value"],
  current: ["القيمة الحالية", "Current value"],
  changes: ["التغييرات", "Changes"],
  fields: ["الحقول اللي اتغيرت", "Changed fields"],
  reference: ["رقم الحجز", "Booking reference"],
  reservationId: ["معرف الحجز", "Reservation ID"],
  paymentId: ["معرف الدفعة", "Payment ID"],
  holdId: ["معرف الحجز المؤقت", "Hold ID"],
  categoryId: ["معرف نوع الغرفة", "Room type ID"],
  roomId: ["معرف الغرفة", "Room ID"],
  roomIds: ["الغرف المحددة", "Assigned rooms"],
  source: ["المصدر", "Source"],
  sourceChannel: ["قناة الحجز", "Booking channel"],
  externalReference: ["رقم الحجز الخارجي", "External booking reference"],
  commissionMinor: ["عمولة القناة", "Channel commission"],
  initialPaidMinor: ["المدفوع في الأول", "Paid at booking"],
  balanceMinor: ["الباقي المستحق", "Balance due"],
  amountMinor: ["المبلغ", "Amount"],
  baseAmountMinor: ["المبلغ الأساسي", "Base amount"],
  grossAmountMinor: ["المبلغ قبل الرسوم", "Gross amount"],
  feeAmountMinor: ["رسوم Tab", "Tab fee"],
  netAmountMinor: ["الصافي بعد الرسوم", "Net amount"],
  dueMinor: ["المبلغ المطلوب للتأكيد", "Amount due to confirm"],
  settledBaseMinor: ["إجمالي المدفوع المؤكد", "Total settled"],
  allocatedMinor: ["المبلغ الموزع على الحجوزات", "Allocated amount"],
  outstandingMinor: ["الباقي المستحق", "Outstanding balance"],
  totalMinor: ["الإجمالي", "Total"],
  depositMinor: ["العربون", "Deposit"],
  price: ["السعر", "Price"],
  method: ["طريقة الدفع", "Payment method"],
  currency: ["العملة", "Currency"],
  paymentChoice: ["اختيار الدفع", "Payment choice"],
  confirmed: ["الحجز اتأكد", "Reservation confirmed"],
  checkIn: ["تاريخ الوصول", "Check-in"],
  checkOut: ["تاريخ المغادرة", "Check-out"],
  check_in: ["تاريخ الوصول", "Check-in"],
  check_out: ["تاريخ المغادرة", "Check-out"],
  rooms: ["عدد الغرف", "Rooms"],
  adults: ["عدد البالغين", "Adults"],
  children: ["عدد الأطفال", "Children"],
  nights: ["عدد الليالي", "Nights"],
  guestName: ["اسم الضيف", "Guest name"],
  guestEmail: ["إيميل الضيف", "Guest email"],
  guestPhone: ["تليفون الضيف", "Guest phone"],
  name: ["الاسم", "Name"],
  email: ["الإيميل", "Email"],
  phone: ["التليفون", "Phone"],
  country: ["الدولة", "Country"],
  requests: ["طلبات الضيف", "Guest requests"],
  notes: ["الملاحظات", "Notes"],
  note: ["ملحوظة", "Note"],
  reason: ["السبب", "Reason"],
  kind: ["النوع", "Type"],
  role: ["الدور", "Role"],
  roles: ["الأدوار", "Roles"],
  actorRole: ["دور اللي نفذ التغيير", "Actor role"],
  adminException: ["تعديل استثنائي من الأدمن", "Admin exception"],
  customerDataFields: ["بيانات العميل اللي اتعدلت", "Customer fields changed"],
  paymentDueHours: ["مهلة الدفع بالساعات", "Payment deadline in hours"],
  paymentDueAt: ["آخر معاد للدفع", "Payment deadline"],
  paymentPolicy: ["سياسة الدفع", "Payment policy"],
  confirmedWithOutstandingBalance: ["اتأكد ولسه عليه باقي", "Confirmed with a balance still due"],
  offlineHoldExpiresAt: ["الحجز المؤقت يخلص في", "Temporary hold expires at"],
  offlinePendingHoldHours: ["مدة الحجز الأوفلاين المؤقت بالساعات", "Offline pending hold in hours"],
  receivedOn: ["تاريخ استلام الفلوس", "Money received on"],
  allocations: ["توزيع المبلغ", "Allocations"],
  recipient: ["اللي اتبعت له الإيميل", "Email recipient"],
  emailOutboxId: ["معرف الإيميل", "Email ID"],
  error: ["سبب المشكلة", "Problem"],
  count: ["العدد", "Count"],
  total: ["الإجمالي", "Total"],
  retentionDays: ["مدة الاحتفاظ بالأيام", "Retention in days"],
  auditEventsPruned: ["سجلات تدقيق اتحذفت لانتهاء مدتها", "Expired audit records removed"],
  emailExpiry: ["حجوزات انتهت مهلة دفعها", "Reservations expired for non-payment"],
  storageSweep: ["تنضيف الملفات", "Storage cleanup"],
  sessionsRevoked: ["جلسات اتقفلت", "Sessions revoked"],
  userId: ["معرف المستخدم", "User ID"],
  invitedEmail: ["إيميل الدعوة", "Invited email"],
  origin: ["مصدر رابط الدعوة", "Invitation link origin"],
  environment: ["بيئة التشغيل", "Environment"],
  providerMessageId: ["معرف رسالة مزود الإيميل", "Email provider message ID"],
  expiresAt: ["تاريخ الانتهاء", "Expires at"],
  createdAt: ["تاريخ الإنشاء", "Created at"],
  updatedAt: ["تاريخ آخر تحديث", "Updated at"],
};

const TOKEN_LABELS_AR: Record<string, string> = {
  id: "المعرف",
  count: "العدد",
  email: "الإيميل",
  name: "الاسم",
  total: "الإجمالي",
  amount: "المبلغ",
  balance: "الباقي",
  paid: "المدفوع",
  initial: "المبدئي",
  external: "الخارجي",
  reference: "المرجع",
  source: "المصدر",
  channel: "القناة",
  status: "الحالة",
  room: "الغرفة",
  rooms: "الغرف",
  category: "الفئة",
  guest: "الضيف",
  payment: "الدفع",
  deadline: "المهلة",
  hours: "بالساعات",
  reason: "السبب",
  method: "الطريقة",
  currency: "العملة",
  commission: "العمولة",
  created: "الإنشاء",
  updated: "التحديث",
  deleted: "الحذف",
  user: "المستخدم",
  actor: "المنفذ",
  role: "الدور",
  date: "التاريخ",
  time: "الوقت",
  at: "في",
  on: "في",
  minor: "",
  base: "الأساسي",
  gross: "قبل الرسوم",
  fee: "الرسوم",
  net: "الصافي",
  due: "المستحق",
  settled: "المؤكد",
  outstanding: "المستحق",
  allocated: "الموزع",
  deposit: "العربون",
  price: "السعر",
  check: "تسجيل",
  in: "الوصول",
  out: "المغادرة",
  received: "المستلم",
  allocations: "التوزيع",
  fields: "الحقول",
  changes: "التغييرات",
  before: "قبل التغيير",
  after: "بعد التغيير",
  old: "القديم",
  new: "الجديد",
  previous: "اللي قبلها",
  current: "الحالي",
  from: "من",
  to: "إلى",
  origin: "مصدر الرابط",
  environment: "بيئة التشغيل",
  provider: "مزود الإيميل",
  message: "الرسالة",
  invitation: "الدعوة",
  sent: "المرسلة",
  resent: "المرسلة تاني",
};

function humanizeKey(key: string, lang: string): string {
  const known = FIELD_LABELS[key];
  if (known) return isArabic(lang) ? known[0] : known[1];
  const tokens = key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (isArabic(lang)) {
    // Unknown tokens are dropped rather than leaked as raw English
    // into the Arabic dashboard; known tokens still name the field.
    const translated = tokens
      .map((t) => TOKEN_LABELS_AR[t.toLowerCase()] ?? (/^\d+$/.test(t) ? t : ""))
      .filter(Boolean);
    return translated.join(" ") || "تفصيلة إضافية";
  }
  return tokens.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(" ") || "Detail";
}

const VALUE_LABELS: Record<string, [string, string]> = {
  pending: ["قيد الانتظار", "Pending"],
  awaiting_payment: ["مستني الدفع", "Awaiting payment"],
  confirmed: ["مؤكد", "Confirmed"],
  cancelled: ["ملغي", "Cancelled"],
  expired: ["منتهي", "Expired"],
  payment_failed: ["الدفع فشل", "Payment failed"],
  refund_pending: ["مستني رد الفلوس", "Refund pending"],
  refunded: ["الفلوس اتردت", "Refunded"],
  succeeded: ["ناجح", "Succeeded"],
  failed: ["فشل", "Failed"],
  refund_completed: ["رد الفلوس اكتمل", "Refund completed"],
  website: ["الويبسايت", "Website"],
  staff: ["الفريق", "Staff"],
  phone: ["تليفون", "Phone"],
  walk_in: ["حضور مباشر", "Walk-in"],
  email: ["إيميل", "Email"],
  messenger: ["Messenger", "Messenger"],
  whatsapp: ["WhatsApp", "WhatsApp"],
  booking_com: ["Booking.com", "Booking.com"],
  expedia: ["Expedia", "Expedia"],
  other: ["أخرى", "Other"],
  deposit: ["دفع عربون", "Deposit"],
  full: ["دفع كامل", "Paid in full"],
  full_prepay: ["دفع كامل مقدمًا", "Full prepayment"],
  pay_at_property: ["الدفع عند الوصول", "Pay at property"],
  cash: ["كاش", "Cash"],
  card_terminal: ["ماكينة كارت", "Card terminal"],
  bank_transfer: ["تحويل بنكي", "Bank transfer"],
  online_gateway: ["بوابة دفع إلكترونية", "Online gateway"],
  payment: ["دفعة", "Payment"],
  refund: ["رد فلوس", "Refund"],
  admin: ["أدمن", "Admin"],
  guest: ["ضيف", "Guest"],
  request_received: ["الطلب وصل", "Request received"],
  rejected: ["الطلب اترفض", "Request declined"],
  dates_changed: ["التواريخ اتغيرت", "Dates changed"],
  payment_deadline_passed: ["مهلة الدفع خلصت", "Payment deadline passed"],
  reservation_not_payable: [
    "الحجز مش قابل للدفع في حالته الحالية",
    "Reservation is not payable now",
  ],
  tab_payment_verified: ["دفع Tab اتأكد", "Tab payment verified"],
  new: ["جديدة", "New"],
  read: ["اتقرت", "Read"],
  archived: ["في الأرشيف", "Archived"],
  USD: ["دولار أمريكي", "US dollars"],
  staging: ["بيئة التجربة", "Staging"],
  production: ["التشغيل الحقيقي", "Production"],
};

function formatPlainValue(key: string, value: unknown, lang: string): string {
  const ar = isArabic(lang);
  if (value == null || value === "") return ar ? "مش متسجل" : "Not recorded";
  if (typeof value === "boolean") return ar ? (value ? "أيوه" : "لأ") : value ? "Yes" : "No";
  if (typeof value === "number") {
    if (/Minor$/.test(key)) {
      // Same price renderer as the rest of the dashboard: Arabic gets
      // "1,254.00 دولار أمريكي", never the scrambled US$ form.
      return formatMoney(value / 100, ar ? "ar" : "en");
    }
    return new Intl.NumberFormat(ar ? "ar-EG-u-nu-latn" : "en-US").format(value);
  }
  if (typeof value === "string") {
    if (value === "[redacted]") return ar ? "مخفي لحماية الخصوصية" : "Hidden for privacy";
    if (value === "staff" && ["role", "roles", "actorRole"].includes(key))
      return ar ? "موظف" : "Staff member";
    if (value === "viewer" && ["role", "roles", "actorRole"].includes(key))
      return ar ? "مشاهد" : "Viewer";
    if (value === "admin" && ["role", "roles", "actorRole"].includes(key))
      return ar ? "مدير" : "Admin";
    const known = VALUE_LABELS[value];
    if (known) return ar ? known[0] : known[1];
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-GB", {
        dateStyle: "medium",
        timeZone: "Africa/Cairo",
      }).format(new Date(`${value}T12:00:00Z`));
    }
    if (/^\d{4}-\d{2}-\d{2}T/.test(value) && !Number.isNaN(Date.parse(value))) {
      return new Intl.DateTimeFormat(ar ? "ar-EG-u-nu-latn" : "en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Africa/Cairo",
      }).format(new Date(value));
    }
    if (key === "fields" || key === "customerDataFields") return humanizeKey(value, lang);
    // An unknown machine code (snake_case) is named in Arabic instead
    // of showing the raw English code; free text passes through.
    if (ar && /^[a-z][a-z0-9]*(_[a-z0-9]+)+$/.test(value)) return humanizeKey(value, lang);
    return value;
  }
  return String(value);
}

/**
 * Plain-language audit details for the dashboard. Nested records become
 * labelled lines, money in minor units becomes dollars, statuses and
 * channels become words, and secrets stay redacted. Never returns JSON.
 */
export function auditDetailLines(
  detail: Record<string, unknown> | null | undefined,
  lang = "en",
): AuditDetailLine[] {
  const ar = isArabic(lang);
  const lines: AuditDetailLine[] = [];
  const walk = (value: unknown, path: string[]) => {
    const key = path[path.length - 1] ?? "";
    if (Array.isArray(value)) {
      if (value.length === 0) {
        lines.push({ label: humanizeKey(key, lang), value: ar ? "مفيش" : "None" });
        return;
      }
      if (value.every((item) => item == null || typeof item !== "object")) {
        lines.push({
          label: humanizeKey(key, lang),
          value: value.map((item) => formatPlainValue(key, item, lang)).join(ar ? "، " : ", "),
        });
        return;
      }
      value.forEach((item, index) => {
        walk(item, [...path.slice(0, -1), `${key} ${index + 1}`]);
      });
      return;
    }
    if (value && typeof value === "object") {
      const entries = Object.entries(value as Record<string, unknown>);
      if (entries.length === 0) {
        if (path.length)
          lines.push({ label: humanizeKey(key, lang), value: ar ? "مش متسجل" : "Not recorded" });
        return;
      }
      for (const [childKey, childValue] of entries) walk(childValue, [...path, childKey]);
      return;
    }
    let label: string;
    const parentKey = path[path.length - 2];
    const grandparentKey = path[path.length - 3];
    if (
      (key === "before" || key === "after" || key === "old" || key === "new") &&
      parentKey &&
      grandparentKey === "changes"
    ) {
      label = `${humanizeKey(parentKey, lang)} ${ar ? (key === "before" || key === "old" ? "قبل التغيير" : "بعد التغيير") : key === "before" || key === "old" ? "before" : "after"}`;
    } else if (parentKey === "old" || parentKey === "new") {
      label = `${humanizeKey(key, lang)} ${ar ? (parentKey === "old" ? "قبل التغيير" : "بعد التغيير") : parentKey === "old" ? "before" : "after"}`;
    } else {
      label = humanizeKey(key, lang);
    }
    lines.push({ label, value: formatPlainValue(key, value, lang) });
  };
  walk(redactAudit(detail ?? {}), []);
  if (lines.length === 0) {
    return [
      {
        label: ar ? "التفاصيل" : "Details",
        value: ar ? "مفيش تفاصيل إضافية متسجلة." : "No extra details were recorded.",
      },
    ];
  }
  return lines;
}

const ACTION_LABELS: Record<string, [string, string]> = {
  "reservation.created": ["اتعمل حجز جديد", "Reservation created"],
  "reservation.updated": ["الحجز اتعدل", "Reservation updated"],
  "reservation.status_changed": ["حالة الحجز اتغيرت", "Reservation status changed"],
  "reservation.rescheduled": ["تواريخ الحجز اتغيرت", "Reservation dates changed"],
  "reservation.guest_details_updated": ["بيانات الضيف اتعدلت", "Guest details updated"],
  "reservation.room_assignment_updated": ["غرفة الحجز اتغيرت", "Assigned room changed"],
  "reservation.payment_deadline_set": ["اتحددت مهلة دفع", "Payment deadline set"],
  "reservation.payment_deadline_expired": [
    "مهلة الدفع خلصت والحجز انتهى",
    "Payment deadline expired",
  ],
  "reservation.offline_hold_expired": [
    "الحجز الأوفلاين المؤقت خلص واتلغى تلقائيا",
    "Offline temporary hold expired and was cancelled automatically",
  ],
  guest_cancel: ["الضيف لغى الحجز", "Guest cancelled the reservation"],
  "reservation.cancellation_requested": ["الضيف طلب إلغاء الحجز", "Guest requested cancellation"],
  "reservation.date_change_requested": [
    "الضيف طلب تعديل تواريخ الحجز",
    "Guest requested a date change",
  ],
  "hold.created": ["اتعمل حجز مؤقت", "Temporary hold created"],
  "hold.released": ["الحجز المؤقت اتحرر", "Temporary hold released"],
  "hold.expired": ["الحجز المؤقت انتهى", "Temporary hold expired"],
  "hold.converted": ["الحجز المؤقت بقى حجز فعلي", "Temporary hold converted"],
  "payment.payment_recorded": ["اتسجلت دفعة", "Payment recorded"],
  "payment.refund_recorded": ["اتسجل رد فلوس", "Refund recorded"],
  "payment.offline_recorded": ["اتسجلت دفعة يدوية", "Offline payment recorded"],
  "payment.balance_collected": ["اتحصّل باقي الحجز", "Remaining balance collected"],
  "payment.updated": ["الدفعة اتعدلت", "Payment updated"],
  "payment.tab_verified": ["دفع Tab اتأكد واتسجل", "Tab payment verified"],
  "payment.tab_manual_review": ["دفع Tab محتاج مراجعة يدوية", "Tab payment needs manual review"],
  "payment.tab_link_sent": ["اتبعت لينك دفع Tab", "Tab payment link sent"],
  "payment.tab_link_resent": ["اتبعت لينك دفع Tab تاني", "Tab payment link resent"],
  "payment.tab_link_account_seen": [
    "العميل شاف لينك دفع Tab في حسابه",
    "Guest viewed the Tab link",
  ],
  "tab_receipt.recorded": ["اتسجلت فلوس مستلمة من Tab", "Tab receipt recorded"],
  "tab_receipt.voided": ["تسجيل فلوس Tab اتلغى", "Tab receipt voided"],
  "contact_message.status_changed": ["حالة رسالة التواصل اتغيرت", "Contact message status changed"],
  "contact_message.deleted": ["رسالة التواصل اتحذفت", "Contact message deleted"],
  "inventory_block.created": ["أيام اتقفلت للحجز", "Room closure created"],
  "inventory_block.updated": ["قفل غرف اتعدل", "Room closure updated"],
  "inventory_block.deleted": ["أيام مقفولة اتفتحت تاني", "Closed days reopened"],
  "invitation.created": ["اتبعتت دعوة انضمام", "Invitation sent"],
  "invitation.email_sent": ["اتبعت إيميل الدعوة", "Invitation email sent"],
  "invitation.resent": ["اتبعتت الدعوة تاني", "Invitation resent"],
  "invitation.email_resent": ["اتبعت إيميل الدعوة تاني", "Invitation email resent"],
  "invitation.accepted": ["الدعوة اتقبلت", "Invitation accepted"],
  "invitation.revoked": ["الدعوة اتلغت", "Invitation revoked"],
  "invitation.expired": ["الدعوة انتهت", "Invitation expired"],
  "invitation.rejected": ["الدعوة اترفضت", "Invitation rejected"],
  "role.revoked": ["صلاحية اتشالت", "Role revoked"],
  "team_profile.updated": ["بروفايل عضو الفريق اتعدل", "Team profile updated"],
  "account.email_change_requested": [
    "اتطلب تغيير إيميل الحساب وبانتظار تأكيد الإيميل الجديد",
    "Account email change requested, awaiting new mailbox confirmation",
  ],
  "account.email_changed": ["إيميل الحساب اتغير واتأكد", "Account email changed and verified"],
  "account.email_change_rejected": ["طلب تغيير إيميل الحساب اترفض", "Account email change refused"],
  "admin.delete_user": ["مستخدم اتنقل للمهملات", "User moved to Trash"],
  "admin.delete_user_rejected_last_admin": [
    "نقل آخر أدمن مفعّل للمهملات اترفض",
    "Moving the last enabled admin to Trash was refused",
  ],
  "admin.restore_user": ["حساب اترجع من المهملات", "Account restored from Trash"],
  "admin.permanent_delete_user": [
    "حساب اتحذف نهائيا من المهملات",
    "Account permanently deleted from Trash",
  ],
  "admin.permanent_delete_rejected": [
    "حذف حساب نهائيا من المهملات اترفض",
    "Permanent deletion from Trash was refused",
  ],
  "admin.user_purged": [
    "حساب اتمسح نهائيا بعد انتهاء المهملات",
    "Account purged after Trash expiry",
  ],
  "sudo.opened": ["إدارة المستخدمين اتفتحت", "User management (Sudo Mode) opened"],
  "sudo.closed": ["إدارة المستخدمين اتقفلت", "User management (Sudo Mode) closed"],
  "sudo.open_failed": ["فتح إدارة المستخدمين فشل", "Opening user management failed"],
  "sudo.used": ["إدارة المستخدمين المفتوحة اتستخدمت", "Open user management was used"],
  "admin.disable_user": ["حساب مستخدم اتعطل", "User account disabled"],
  "admin.enable_user": ["حساب مستخدم اتفعّل تاني", "User account re-enabled"],
  "admin.disable_user_rejected_last_admin": [
    "تعطيل آخر أدمن مفعّل اترفض",
    "Disabling the last enabled admin was refused",
  ],
  "admin.revoke_user_sessions": ["جلسات مستخدم اتقفلت", "User sessions revoked"],
  "security.revoke_all_sessions": ["كل الجلسات اتقفلت", "All sessions revoked"],
  "bootstrap.claimed": ["الأدمن الأول اتسجل", "First admin claimed"],
  "bootstrap.rejected": ["محاولة تسجيل الأدمن الأول اترفضت", "First admin claim rejected"],
  "reauth.failed": ["محاولة تأكيد الهوية فشلت", "Identity confirmation failed"],
  "reauth.google_started": ["بدأ تأكيد الهوية بـ Google", "Google identity confirmation started"],
  "reauth.google_completed": [
    "تأكيد الهوية بـ Google اكتمل",
    "Google identity confirmation completed",
  ],
  "passkey.registered": ["مفتاح مرور مسؤول اتسجل", "Admin passkey registered"],
  "passkey.register_failed": ["تسجيل مفتاح مرور فشل", "Passkey registration failed"],
  "passkey.deleted": ["مفتاح مرور مسؤول اتحذف", "Admin passkey deleted"],
  "passkey.stepup_started": [
    "بدأ تأكيد الهوية بمفتاح المرور",
    "Passkey identity confirmation started",
  ],
  "passkey.stepup_completed": [
    "تأكيد الهوية بمفتاح المرور اكتمل",
    "Passkey identity confirmation completed",
  ],
  "passkey.stepup_failed": [
    "تأكيد الهوية بمفتاح المرور فشل",
    "Passkey identity confirmation failed",
  ],
  "auth.staging_dashboard_login_failed": [
    "محاولة دخول داشبورد Staging فشلت",
    "Staging dashboard sign-in failed",
  ],
  "auth.staging_dashboard_rate_limited": [
    "محاولات دخول Staging اتوقفت مؤقتًا",
    "Staging sign-in rate limited",
  ],
  "storage.uploaded": ["ملف اترفع", "File uploaded"],
  "storage.deleted": ["ملف اتحذف", "File deleted"],
  "storage.sweep_completed": ["تنضيف الملفات اكتمل", "Storage cleanup completed"],
  "maintenance.tick_completed": ["الصيانة الدورية اكتملت", "Scheduled maintenance completed"],
  "email_preview.sent": ["اتبعتت معاينة إيميل", "Email preview sent"],
  "email_preview.failed": ["معاينة الإيميل فشلت", "Email preview failed"],
  "email_outbox.retried": ["إعادة محاولة إرسال إيميل", "Email send retried"],
  "email_outbox.flushed": ["طابور الإيميلات اتبعت", "Email queue flushed"],
  "audit.exported": ["سجل التدقيق اتصدّر", "Audit log exported"],
};

export function plainAuditAction(action: string, lang = "en"): string {
  const known = ACTION_LABELS[action];
  if (known) return isArabic(lang) ? known[0] : known[1];
  const crud = action.match(/^(.+)\.(created|updated|deleted)$/);
  if (crud) {
    const entity = plainAuditEntity(crud[1] ?? "", lang);
    if (isArabic(lang))
      return crud[2] === "created"
        ? `اتعمل ${entity} جديد`
        : crud[2] === "updated"
          ? `${entity} اتعدل`
          : `${entity} اتحذف`;
    return `${entity} ${crud[2]}`;
  }
  return humanizeKey(action.replace(/\./g, "_"), lang);
}

const ENTITY_LABELS: Record<string, [string, string]> = {
  reservation: ["حجز", "Reservation"],
  payment: ["دفعة", "Payment"],
  hold: ["حجز مؤقت", "Temporary hold"],
  contact_message: ["رسالة تواصل", "Contact message"],
  invitation: ["دعوة", "Invitation"],
  role: ["صلاحية", "Role"],
  team_profile: ["بروفايل فريق", "Team profile"],
  account: ["الحساب", "Account"],
  admin: ["إدارة المستخدمين", "User administration"],
  security: ["الأمان", "Security"],
  auth: ["تسجيل الدخول", "Sign-in"],
  reauth: ["تأكيد الهوية", "Identity confirmation"],
  storage: ["الملفات", "Files"],
  maintenance: ["الصيانة", "Maintenance"],
  email_preview: ["معاينة إيميل", "Email preview"],
  email_outbox: ["طابور الإيميلات", "Email queue"],
  tab_receipt: ["فلوس Tab المستلمة", "Tab receipt"],
  audit: ["سجل التدقيق", "Audit log"],
  room_category: ["نوع غرفة", "Room type"],
  physical_room: ["غرفة", "Room"],
  rate_plan: ["خطة سعر", "Rate plan"],
  inventory_block: ["قفل غرف", "Inventory block"],
  site_content: ["محتوى الموقع", "Site content"],
  faq: ["سؤال شائع", "FAQ"],
  gallery_item: ["صورة في الجاليري", "Gallery item"],
  settings: ["الإعدادات", "Settings"],
  bootstrap: ["تسجيل الأدمن الأول", "First admin setup"],
};

export function plainAuditEntity(entity: string, lang = "en"): string {
  const known = ENTITY_LABELS[entity];
  if (known) return isArabic(lang) ? known[0] : known[1];
  return humanizeKey(entity, lang);
}
