import type { Pool } from "pg";
import type { EmailConfig } from "./config.js";
import { audit } from "./identity.js";
import { boundedLimit, parsePagination } from "./pagination.js";
import { renderBrandedEmail, type EmailDetail } from "./email-design.js";
import { normalizeEmailLocale, translateEmail } from "./email-locale.js";
import { signManageToken } from "./manage-link.js";

/**
 * Email outbox dispatcher.
 *
 * Booking writes enqueue intents in email_outbox; this dispatcher is the
 * only consumer. The default mailer is a fail-closed no-op (rows stay
 * pending, attempts are not consumed, nothing is marked sent), the mock
 * mailer exists for tests / local development only (config refuses it in
 * production), and Resend is used only when explicitly configured.
 */

export const EMAIL_MAX_ATTEMPTS = 5;
const STUCK_SENDING_MINUTES = 10;

export type OutboxStatus = "pending" | "sending" | "sent" | "failed" | "skipped";

export interface OutboxRow {
  id: string;
  reservation_id: string | null;
  kind: string;
  dedupe_key: string;
  to_email: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attempts: number;
  last_error: string;
  provider_message_id: string | null;
  next_attempt_at: Date;
  created_at: Date;
  sent_at: Date | null;
}

export interface OutboxMessage {
  /** Outbox row id; providers should use it as their idempotency key. */
  id: string;
  kind: string;
  to: string;
  from?: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}

export interface OutboxMailer {
  readonly provider: string;
  readonly configured: boolean;
  /** Machine-readable reason when configured is false. */
  readonly unavailableReason?: string;
  send(message: OutboxMessage): Promise<{ providerMessageId: string }>;
}

export class EmailNotConfiguredError extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

export class EmailOutboxError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** Fail-closed default: refuses every send, never pretends delivery. */
export class NoopOutboxMailer implements OutboxMailer {
  readonly provider = "none";
  readonly configured = false;
  constructor(readonly unavailableReason = "email_provider_not_configured") {}
  async send(_message: OutboxMessage): Promise<{ providerMessageId: string }> {
    throw new EmailNotConfiguredError(this.unavailableReason);
  }
}

/** In-memory mailer for tests/local dev. Never selected in production. */
export class MockOutboxMailer implements OutboxMailer {
  readonly provider = "mock";
  readonly configured = true;
  readonly sent: OutboxMessage[] = [];
  private failuresRemaining = 0;
  /** Make the next n sends throw, to exercise retry/backoff paths. */
  failNext(n = 1): void {
    this.failuresRemaining += n;
  }
  async send(message: OutboxMessage): Promise<{ providerMessageId: string }> {
    if (this.failuresRemaining > 0) {
      this.failuresRemaining -= 1;
      throw new Error("mock_provider_failure");
    }
    this.sent.push(message);
    return { providerMessageId: `mock-${message.id}` };
  }
}

export interface ResendMailerOptions {
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Resend transactional adapter. The outbox row id is the provider
 * idempotency key, so a retry after an uncertain response cannot create a
 * second logical send for the same row. Provider error bodies are never
 * copied into logs or last_error because they may echo request details.
 */
export class ResendOutboxMailer implements OutboxMailer {
  readonly provider = "resend";
  readonly configured = true;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs: number;

  constructor(
    private readonly apiKey: string,
    private readonly defaultFrom: string,
    options: ResendMailerOptions = {},
  ) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 10_000;
  }

  async send(message: OutboxMessage): Promise<{ providerMessageId: string }> {
    let response: Response;
    try {
      response = await this.fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": message.id,
        },
        body: JSON.stringify({
          from: message.from ?? this.defaultFrom,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          html: message.html,
          ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch {
      throw new Error("resend_unavailable");
    }
    const body = (await response.json().catch(() => null)) as { id?: unknown } | null;
    if (!response.ok || typeof body?.id !== "string" || !body.id) {
      throw new Error(`resend_http_${response.status}`);
    }
    return { providerMessageId: body.id };
  }
}

export function createOutboxMailer(
  config: EmailConfig | undefined,
  options: ResendMailerOptions = {},
): OutboxMailer {
  if (config?.provider === "mock") return new MockOutboxMailer();
  if (config?.provider === "resend") {
    if (!config.resendApiKey || !config.from) {
      return new NoopOutboxMailer("email_provider_not_configured");
    }
    return new ResendOutboxMailer(config.resendApiKey, config.from, options);
  }
  return new NoopOutboxMailer();
}

// --- Rendering ---------------------------------------------------------------

const SUBJECTS: Record<string, string> = {
  request_received: "We received your reservation request",
  confirmed: "Your stay is confirmed",
  rejected: "About your reservation request",
  cancelled: "Your reservation was cancelled",
  dates_changed: "Your reservation dates changed",
  staff_new_booking: "New booking request",
  staff_new_message: "New contact message",
  payment_received: "Payment received",
  tab_payment_link: "Complete your reservation payment",
  contact_message_reply: "Reply from Siwa Palace",
};

/** notification_settings flag per kind; staff alerts follow the master switch. */
const SETTING_FLAG: Record<string, string> = {
  request_received: "send_request_received",
  confirmed: "send_confirmed",
  rejected: "send_rejected",
  cancelled: "send_cancelled",
  dates_changed: "send_dates_changed",
};

export const DISPATCHABLE_KINDS = Object.keys(SUBJECTS);

const textField = (payload: Record<string, unknown>, key: string): string => {
  const value = payload[key];
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
};

const numberField = (payload: Record<string, unknown>, key: string): number | null => {
  const value = payload[key];
  const parsed =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
};

const roomName = (payload: Record<string, unknown>): string => {
  const value = payload["room_name"];
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const names = value as Record<string, unknown>;
    if (typeof names["en"] === "string" && names["en"]) return names["en"];
    if (typeof names["ar"] === "string" && names["ar"]) return names["ar"];
  }
  return "";
};

const formatDate = (value: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(date);
};

const formatMoney = (minor: number | null, currency: string): string => {
  if (minor === null) return "";
  try {
    return new Intl.NumberFormat("en-GB", {
      style: "currency",
      currency: "USD",
      minimumFractionDigits: 2,
    }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} USD`;
  }
};

const GUEST_COPY: Record<
  string,
  {
    eyebrow: string;
    title: string;
    intro: string;
    arabic: string;
    arabicTitle: string;
    status: string;
    next: string[];
  }
> = {
  request_received: {
    eyebrow: "Reservation request",
    title: "We received your request",
    intro:
      "Thank you for choosing Siwa Palace. Our team will review availability and confirm your stay shortly. No payment has been taken online.",
    arabic:
      "شكرًا لاختيارك سيوه بالاس. سيراجع فريقنا التوفر ويؤكد إقامتك قريبًا. لم يتم تحصيل أي مبلغ عبر الإنترنت.",
    arabicTitle: "استلمنا طلب الحجز",
    status: "Request received · awaiting confirmation",
    next: [
      "Our team reviews availability.",
      "You receive a confirmation email once approved.",
      "No online payment is taken before confirmation.",
    ],
  },
  confirmed: {
    eyebrow: "Reservation confirmed",
    title: "Your stay is confirmed",
    intro:
      "Good news. Your reservation at Siwa Palace is confirmed. We look forward to welcoming you to the oasis.",
    arabic: "خبر سعيد. تم تأكيد حجزك في سيوه بالاس، ونتطلع لاستقبالك في الواحة.",
    arabicTitle: "تم تأكيد إقامتك",
    status: "Confirmed",
    next: [
      "Keep this email and your booking reference.",
      "Bring the same email address details at check-in.",
      "Use Manage your booking if your plans change.",
    ],
  },
  rejected: {
    eyebrow: "Reservation request",
    title: "We could not confirm these dates",
    intro:
      "We are sorry. We are unable to confirm this request for the selected dates. Please contact us and we will help you find another option.",
    arabic:
      "نعتذر. لا يمكننا تأكيد هذا الطلب للتواريخ المختارة. تواصل معنا وسنساعدك في إيجاد بديل.",
    arabicTitle: "تعذر تأكيد هذه التواريخ",
    status: "Not confirmed",
    next: ["Contact us for alternative dates.", "No payment was taken for this request."],
  },
  cancelled: {
    eyebrow: "Reservation cancelled",
    title: "Your reservation was cancelled",
    intro:
      "Your reservation at Siwa Palace has been cancelled. If this was not expected, please contact us.",
    arabic: "تم إلغاء حجزك في سيوه بالاس. إذا لم يكن ذلك متوقعًا، يرجى التواصل معنا.",
    arabicTitle: "تم إلغاء الحجز",
    status: "Cancelled",
    next: [
      "This reservation is no longer active.",
      "Contact us if you need a new booking or a refund review.",
    ],
  },
  dates_changed: {
    eyebrow: "Reservation updated",
    title: "Your dates have changed",
    intro:
      "The dates of your reservation at Siwa Palace have been updated. Please review the new details below.",
    arabic: "تم تعديل تواريخ حجزك في سيوه بالاس. يرجى مراجعة التفاصيل الجديدة أدناه.",
    arabicTitle: "تم تعديل تواريخ الحجز",
    status: "Dates updated",
    next: ["Review the new dates and total below.", "Contact us if anything looks incorrect."],
  },
  tab_payment_link: {
    eyebrow: "Payment requested",
    title: "Complete your reservation payment",
    intro:
      "Your Tab payment link is ready and also appears in your Siwa Palace account. Payment is completed securely on Tab. Your reservation is not confirmed until Siwa Palace verifies the amount due now inside Tab. Any remaining balance is due at the property.",
    arabic:
      "رابط دفع Tab جاهز وظهر أيضا في حسابك على Siwa Palace. الدفع يتم بأمان داخل Tab، ولن يتأكد الحجز إلا بعد تحقق Siwa Palace من سداد المبلغ المستحق الآن داخل Tab. أي باقي يتدفع في الفندق.",
    arabicTitle: "أكمل دفع الحجز",
    status: "Awaiting payment · not confirmed yet",
    next: [
      "Open the secure Tab payment link before the deadline.",
      "Keep the Tab receipt after paying.",
      "Siwa Palace confirms after the amount due now is verified inside Tab; any remaining balance is due at the property.",
    ],
  },
  payment_received: {
    eyebrow: "Payment received",
    title: "Thank you, payment received",
    intro:
      "We received your payment for this Siwa Palace reservation. The amount paid and any remaining amount are shown clearly below.",
    arabic: "استلمنا دفعتك الخاصة بحجز سيوه بالاس. يظهر المبلغ المدفوع وأي مبلغ متبق بوضوح أدناه.",
    arabicTitle: "شكرًا لك، تم استلام الدفع",
    status: "Payment received",
    next: [
      "Keep this email as your payment receipt.",
      "Any remaining amount at the hotel is shown in the summary.",
      "Contact us if the amount does not match your records.",
    ],
  },
};

export interface RenderOutboxEmailOptions {
  senderName?: string;
  siteUrl?: string;
  /** Server secret used to sign the direct manage link; never stored. */
  manageLinkSecret?: string;
}

/**
 * Render a dispatchable kind from its stored payload. Unknown kinds return
 * null, including auth_* and staff_invitation audit rows: their token URL
 * is deliberately never stored, so they can never be dispatched or
 * retried from the outbox.
 * Only allowlisted payload fields are rendered; the payload is never dumped.
 */
export function renderOutboxEmail(
  kind: string,
  payload: Record<string, unknown>,
  senderNameOrOptions: string | RenderOutboxEmailOptions = "Siwa Palace",
): { subject: string; text: string; html: string } | null {
  const subject = SUBJECTS[kind];
  if (!subject) return null;
  const options =
    typeof senderNameOrOptions === "string"
      ? { senderName: senderNameOrOptions }
      : senderNameOrOptions;
  const senderName = options.senderName?.trim() || "Siwa Palace";
  const siteUrl = options.siteUrl || "https://siwapalace.com";
  const locale = normalizeEmailLocale(payload["locale"] ?? payload["language"]);
  const tr = (v: string) => translateEmail(locale, v);
  const guestName = textField(payload, "guest_name") || textField(payload, "name");
  const reference = textField(payload, "reference");
  const checkIn = textField(payload, "check_in");
  const checkOut = textField(payload, "check_out");
  const nights = textField(payload, "nights");
  const status = textField(payload, "status");
  const adults = numberField(payload, "adults");
  const children = numberField(payload, "children");
  const rooms = numberField(payload, "rooms");
  const currency = "USD";
  const total = formatMoney(numberField(payload, "total_minor"), currency);
  const details: EmailDetail[] = [];
  const add = (label: string, value: string) => {
    if (value) details.push({ label: tr(label), value });
  };

  if (kind === "staff_new_message") {
    const messageSubject = textField(payload, "subject");
    const message = textField(payload, "message").slice(0, 2000);
    add("From", guestName);
    add("Subject", messageSubject);
    const rendered = renderBrandedEmail({
      preheader: messageSubject || "A new contact message arrived for Siwa Palace.",
      eyebrow: "Staff alert",
      title: "New contact message",
      paragraphs: [message || "A new contact message is waiting in the owner workspace."],
      details,
      cta: { label: "Open messages", url: `${siteUrl}/admin/messages` },
      note: "Reply from the owner workspace so the conversation stays with the booking record.",
      senderName,
      siteUrl,
      locale,
      heroSubtitle: tr("A message from the heart of the oasis."),
    });
    return { subject: `${subject} — ${senderName}`, ...rendered };
  }

  if (kind === "contact_message_reply") {
    const messageSubject = textField(payload, "subject").slice(0, 200);
    const replyBody = textField(payload, "reply_body").slice(0, 2000);
    const accountLinked = payload["account_linked"] === true;
    add("Subject", messageSubject);
    add("Booking reference", reference);
    const rendered = renderBrandedEmail({
      preheader: messageSubject
        ? `Reply to: ${messageSubject}`
        : "A reply from the Siwa Palace team.",
      eyebrow: "Siwa Palace reply",
      title: messageSubject ? `Re: ${messageSubject}` : subject,
      paragraphs: [
        guestName ? `Dear ${guestName},` : "",
        ...replyBody
          .split(/\n+/)
          .map((line) => line.trim())
          .filter(Boolean),
      ].filter(Boolean),
      arabicTitle: "رد من سيوه بالاس",
      arabicParagraph: accountLinked
        ? "هذا الرد ظهر أيضا في شات حسابك على موقع سيوه بالاس، وتقدر ترد علينا من هناك."
        : "هذا رد من فريق سيوه بالاس على رسالتك.",
      details,
      cta: accountLinked
        ? { label: "Open your Siwa Palace account", url: `${siteUrl}/account` }
        : { label: "Visit Siwa Palace", url: siteUrl },
      note: accountLinked
        ? "This reply also appears in your Siwa Palace account chat. Please reply there so the conversation stays together. This email was sent from a no-reply address."
        : "Please use the contact form on our website if you need to reply. This email was sent from a no-reply address.",
      senderName,
      siteUrl,
      locale,
      heroSubtitle: tr("A message from the heart of the oasis."),
    });
    return {
      subject: `${messageSubject ? `Re: ${messageSubject}` : subject}${reference ? ` · ${reference}` : ""} — ${senderName}`,
      ...rendered,
    };
  }

  const copy = GUEST_COPY[kind];
  const isStaffBooking = kind === "staff_new_booking";
  const price =
    payload["price"] && typeof payload["price"] === "object"
      ? (payload["price"] as Record<string, unknown>)
      : {};
  const money = (key: string) =>
    formatMoney(numberField(payload, key) ?? numberField(price, key), currency);
  const snapshot =
    payload["rate_plan_snapshot"] && typeof payload["rate_plan_snapshot"] === "object"
      ? (payload["rate_plan_snapshot"] as Record<string, unknown>)
      : {};
  add("Booking reference", reference);
  add("Guest", guestName);
  add("Guest email", textField(payload, "guest_email"));
  add("Room", roomName(payload));
  add(
    "Rate plan",
    textField(payload, "rate_plan_name") ||
      (typeof snapshot["name"] === "string"
        ? snapshot["name"]
        : roomName({ room_name: snapshot["name"] })),
  );
  add("Check-in", formatDate(checkIn));
  add("Check-in time", textField(payload, "check_in_time"));
  add("Check-out", formatDate(checkOut));
  add("Check-out time", textField(payload, "check_out_time"));
  if (kind === "dates_changed") {
    const oldCheckIn = textField(payload, "old_check_in");
    const oldCheckOut = textField(payload, "old_check_out");
    if (oldCheckIn && oldCheckOut) {
      add("Previous dates", `${formatDate(oldCheckIn)} to ${formatDate(oldCheckOut)}`);
    }
  }
  add("Nights", nights);
  if (adults !== null) add("Adults", String(adults));
  if (children !== null) add("Children", String(children));
  if (rooms !== null) add("Rooms", String(rooms));
  if (adults !== null || children !== null) {
    add("Guests", String((adults ?? 0) + (children ?? 0)));
  }
  add("Status", copy?.status || status);
  add("Payment deadline", textField(payload, "payment_due_at"));
  const nightlyMinor =
    numberField(payload, "nightly_rate_minor") ??
    (Array.isArray(price["nightly"]) && price["nightly"].length
      ? Math.round(
          (price["nightly"] as Array<Record<string, unknown>>).reduce(
            (sum, n) => sum + (typeof n["rateMinor"] === "number" ? n["rateMinor"] : 0),
            0,
          ) / price["nightly"].length,
        )
      : null);
  add("Price per night", formatMoney(nightlyMinor, currency));
  add(
    "Subtotal",
    money("subtotal_minor") || formatMoney(numberField(price, "subtotalMinor"), currency),
  );
  add("Taxes", money("tax_minor") || formatMoney(numberField(price, "taxMinor"), currency));
  add(
    "Service fees",
    money("fees_minor") || formatMoney(numberField(price, "feesMinor"), currency),
  );
  add("Total", total || formatMoney(numberField(price, "totalMinor"), currency));
  // One amount breakdown, mirroring reservationPaymentState on the
  // confirmation page: paid + due now + remaining at the hotel = total.
  // The deposit is the due-now target, never a second row repeating it,
  // and the hotel remainder excludes the deposit still due now (so a
  // USD 34.20 booking with a USD 8.55 deposit and nothing paid reads
  // paid 0.00, deposit due now 8.55, remaining at the hotel 25.65).
  const totalMinor = numberField(payload, "total_minor") ?? numberField(price, "totalMinor");
  const depositMinor = numberField(payload, "deposit_minor") ?? numberField(price, "depositMinor");
  const inactive = kind === "cancelled" || kind === "rejected";
  const paidMinor =
    numberField(payload, "paid_minor") ?? (inactive || totalMinor === null ? null : 0);
  const paymentPolicy =
    typeof snapshot["payment"] === "string"
      ? snapshot["payment"]
      : snapshot["paymentChoice"] === "deposit"
        ? "deposit"
        : snapshot["paymentChoice"] === "full"
          ? "full_prepay"
          : depositMinor !== null &&
              totalMinor !== null &&
              depositMinor > 0 &&
              depositMinor < totalMinor
            ? "deposit"
            : depositMinor !== null &&
                totalMinor !== null &&
                totalMinor > 0 &&
                depositMinor >= totalMinor
              ? "full_prepay"
              : "pay_at_property";
  const targetMinor =
    paymentPolicy === "full_prepay" ? totalMinor : paymentPolicy === "deposit" ? depositMinor : 0;
  const outstandingMinor =
    totalMinor === null ? null : Math.max(0, totalMinor - Math.max(0, paidMinor ?? 0));
  const rawDueNowMinor =
    numberField(payload, "due_now_minor") ??
    (targetMinor === null ? null : Math.max(0, targetMinor - Math.max(0, paidMinor ?? 0)));
  const dueNowMinor = inactive
    ? 0
    : rawDueNowMinor === null
      ? null
      : outstandingMinor === null
        ? Math.max(0, rawDueNowMinor)
        : Math.min(Math.max(0, rawDueNowMinor), outstandingMinor);
  const remainingAtHotelMinor = inactive
    ? 0
    : outstandingMinor !== null && dueNowMinor !== null
      ? Math.max(0, outstandingMinor - dueNowMinor)
      : (numberField(payload, "balance_minor") ?? numberField(price, "balanceMinor"));
  add("Amount paid", formatMoney(paidMinor, currency));
  if (dueNowMinor !== null && dueNowMinor > 0) {
    add(
      paymentPolicy === "deposit" ? "Deposit due now" : "Due now",
      formatMoney(dueNowMinor, currency),
    );
  }
  if (remainingAtHotelMinor !== null && remainingAtHotelMinor > 0) {
    add("Remaining at the hotel", formatMoney(remainingAtHotelMinor, currency));
  }
  add("Payment method", textField(payload, "payment_method"));
  add("Payment status", textField(payload, "payment_status"));
  add(
    "Cancellation policy",
    textField(payload, "cancellation_policy") ||
      (snapshot["cancellation"] === "flexible"
        ? "Flexible cancellation according to the rate plan terms shown at booking."
        : snapshot["cancellation"] === "non_refundable"
          ? "Non-refundable rate plan."
          : ""),
  );
  add(
    "Hotel contact",
    [textField(payload, "contact_email"), textField(payload, "contact_phone")]
      .filter(Boolean)
      .join(" · ") || "no-reply@siwapalace.com",
  );
  add("Address", textField(payload, "hotel_address") || "Siwa Palace, Siwa Oasis, Egypt");
  if (kind === "dates_changed") {
    const oldTotal = formatMoney(numberField(payload, "old_total_minor"), currency);
    if (oldTotal && oldTotal !== total) add("Previous total", oldTotal);
  }
  if (isStaffBooking) add("Source", textField(payload, "source"));

  // Direct signed manage link: possession of this email opens the booking
  // without retyping reference + email. The token is minted at render time
  // from the server secret and expires 30 days after checkout; it is never
  // written to the outbox payload.
  const manageToken =
    !isStaffBooking && options.manageLinkSecret && reference
      ? signManageToken(options.manageLinkSecret, reference, checkOut)
      : null;
  const manageUrl = `${siteUrl}/manage${
    reference
      ? `?ref=${encodeURIComponent(reference)}${manageToken ? `&t=${encodeURIComponent(manageToken)}` : ""}`
      : ""
  }`;

  const rendered = renderBrandedEmail({
    preheader: reference ? `${subject} · ${reference}` : `${subject} at ${senderName}, Siwa Oasis.`,
    eyebrow: isStaffBooking ? "Staff alert" : (copy?.eyebrow ?? "Siwa Palace"),
    title: isStaffBooking ? "New booking request" : tr(copy?.title ?? subject),
    paragraphs: [
      guestName && !isStaffBooking ? `Dear ${guestName},` : "",
      isStaffBooking
        ? "A new reservation request is waiting for review in the owner workspace."
        : (copy?.intro ?? ""),
    ].filter(Boolean),
    ...(isStaffBooking || !copy
      ? {}
      : {
          arabicParagraph: copy.arabic,
          arabicTitle: copy.arabicTitle,
          statusLabel: copy.status,
          nextSteps: copy.next,
        }),
    details,
    cta: isStaffBooking
      ? { label: "Review reservation", url: `${siteUrl}/admin/reservations` }
      : kind === "tab_payment_link" && textField(payload, "payment_link_url")
        ? { label: "Complete payment on Tab", url: textField(payload, "payment_link_url") }
        : {
            label: tr("Manage your booking"),
            url: manageUrl,
          },
    note: isStaffBooking
      ? "Open the owner workspace to confirm, reject or message the guest."
      : manageToken
        ? "The Manage your booking link opens your reservation directly and expires 30 days after checkout. Keep this email private: anyone with the link can view or cancel the booking. You can also open Manage your booking and enter your reference with this email address, or with the last 4 digits of your booking phone to view it."
        : "To view or cancel, open the link and enter your booking reference and this email address. To view it without the email, enter your reference and the last 4 digits of your booking phone.",
    senderName,
    siteUrl,
    locale,
    heroSubtitle:
      locale === "ar"
        ? "بحيرات ملح ونخيل وضوء ذهبي. وقتك في الواحة يبدأ من هنا."
        : tr("Salt lakes, palm groves and golden light. Your time in the oasis begins here."),
  });
  return {
    subject: `${tr(subject)}${reference ? ` · ${reference}` : ""} — ${senderName}`,
    ...rendered,
  };
}

// --- Provider delivery events (bounce / complaint audit) --------------------

/**
 * Normalized provider delivery event. Only machine-readable fields survive
 * parsing: recipient addresses, raw bounce messages, and any token-bearing
 * payload are deliberately dropped before anything is persisted, so the
 * audit trail can never become a copy of guest PII or provider internals.
 */
export interface ProviderEmailEvent {
  type: "delivered" | "delivery_delayed" | "bounced" | "complained" | "failed";
  providerMessageId: string;
  /** Sanitized bounce classification code, e.g. "permanent" / "transient". */
  bounceType?: string;
  permanent: boolean;
}

const PROVIDER_EVENT_TYPES: Record<string, ProviderEmailEvent["type"]> = {
  "email.delivered": "delivered",
  "email.delivery_delayed": "delivery_delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
};

const codeField = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const code = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
  return code || undefined;
};

/**
 * Parse a Resend-shaped webhook payload ({ type, data: { email_id, bounce } })
 * into a sanitized event, or null for unknown/malformed payloads. Open/click
 * tracking events are intentionally not audited. This parser is transport
 * independent: the webhook route that feeds it must verify the provider
 * signature over the raw body before calling recordProviderEvent.
 */
export function parseProviderEmailEvent(payload: unknown): ProviderEmailEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;
  const type = typeof root.type === "string" ? PROVIDER_EVENT_TYPES[root.type] : undefined;
  if (!type) return null;
  const data =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : {};
  const rawId = data.email_id ?? data.id;
  if (typeof rawId !== "string" || !rawId.trim() || rawId.length > 256) return null;
  const bounce =
    data.bounce && typeof data.bounce === "object" ? (data.bounce as Record<string, unknown>) : {};
  const bounceType = codeField(bounce.type) ?? codeField(bounce.subType);
  return {
    type,
    providerMessageId: rawId.trim(),
    ...(bounceType ? { bounceType } : {}),
    permanent: type === "bounced" && /permanent|hard/.test(bounceType ?? ""),
  };
}

// --- Dispatcher --------------------------------------------------------------

export interface OutboxListOptions {
  status?: OutboxStatus;
  kind?: string;
  limit?: number;
  offset?: number;
}

export interface FlushOptions {
  limit?: number;
  dryRun?: boolean;
  actorId?: string;
}

export interface FlushSummary {
  provider: string;
  configured: boolean;
  reason?: string;
  dryRun: boolean;
  due: number;
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  pending: number;
}

/** Admin-facing row: payload is deliberately excluded (guest details). */
export function publicOutboxRow(row: OutboxRow) {
  return {
    id: row.id,
    reservationId: row.reservation_id,
    kind: row.kind,
    toEmail: row.to_email,
    status: row.status,
    attempts: row.attempts,
    lastError: row.last_error,
    providerMessageId: row.provider_message_id,
    nextAttemptAt: row.next_attempt_at,
    createdAt: row.created_at,
    sentAt: row.sent_at,
  };
}

export class EmailOutboxDispatcher {
  constructor(
    private readonly pool: Pool,
    readonly mailer: OutboxMailer,
    private readonly options: {
      from?: string;
      maxAttempts?: number;
      siteUrl?: string;
      manageLinkSecret?: string;
    } = {},
  ) {}

  status(): { provider: string; configured: boolean; reason?: string } {
    return {
      provider: this.mailer.provider,
      configured: this.mailer.configured,
      ...(this.mailer.configured ? {} : { reason: this.mailer.unavailableReason }),
    };
  }

  async list(options: OutboxListOptions = {}) {
    const { limit, offset } = parsePagination(options);
    const where: string[] = [];
    const params: unknown[] = [];
    if (options.status) {
      params.push(options.status);
      where.push(`status = $${params.length}`);
    }
    if (options.kind) {
      params.push(options.kind);
      where.push(`kind = $${params.length}`);
    }
    const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = await this.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM email_outbox ${clause}`,
      params,
    );
    const rows = await this.pool.query<OutboxRow>(
      `SELECT * FROM email_outbox ${clause}
        ORDER BY created_at DESC, id LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    );
    return {
      rows: rows.rows.map(publicOutboxRow),
      total: Number(total.rows[0]?.count ?? 0),
      limit,
      offset,
    };
  }

  /**
   * Operator retry: failed/skipped rows go back to pending with attempts
   * reset; a pending row is simply made due now. Sent/sending rows and
   * non-dispatchable kinds (auth/invitation audit rows hold no token)
   * are a 409.
   */
  async retry(id: string, actorId: string) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<OutboxRow>(
        `SELECT * FROM email_outbox WHERE id = $1 FOR UPDATE`,
        [id],
      );
      const row = found.rows[0];
      if (!row) throw new EmailOutboxError(404, "outbox_row_not_found");
      if (row.status === "sent" || row.status === "sending") {
        throw new EmailOutboxError(409, "outbox_row_not_retryable");
      }
      if (!DISPATCHABLE_KINDS.includes(row.kind)) {
        throw new EmailOutboxError(409, "outbox_kind_not_dispatchable");
      }
      const updated = await client.query<OutboxRow>(
        `UPDATE email_outbox
            SET status = 'pending', next_attempt_at = now(), last_error = '',
                attempts = CASE WHEN status = 'pending' THEN attempts ELSE 0 END,
                provider_message_id = NULL, sent_at = NULL
          WHERE id = $1 RETURNING *`,
        [id],
      );
      await audit(client, actorId, "email_outbox.retried", id, { kind: row.kind });
      await client.query("COMMIT");
      return publicOutboxRow(updated.rows[0] as OutboxRow);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Record a verified provider delivery event against its outbox row.
   * Bounce/complaint/failure move a sent row to failed with a sanitized
   * last_error (so admin retry and reporting see the truth instead of a
   * stale "sent"); delivered/delayed only audit. Idempotent per
   * (row, event type): provider webhook retries never duplicate the audit
   * row or re-transition the outbox row. Unmatched ids return
   * matched=false, never throw.
   */
  async recordProviderEvent(
    event: ProviderEmailEvent,
  ): Promise<{ matched: boolean; transitioned: boolean; duplicate: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<OutboxRow>(
        `SELECT * FROM email_outbox WHERE provider_message_id = $1
          ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
        [event.providerMessageId],
      );
      const row = found.rows[0];
      if (!row) {
        await client.query("COMMIT");
        return { matched: false, transitioned: false, duplicate: false };
      }
      const action = `email_outbox.${event.type}`;
      const existing = await client.query(
        `SELECT 1 FROM audit_events
          WHERE action = $1 AND subject_id = $2
            AND detail->>'providerMessageId' = $3 LIMIT 1`,
        [action, row.id, event.providerMessageId],
      );
      if (existing.rowCount) {
        await client.query("COMMIT");
        return { matched: true, transitioned: false, duplicate: true };
      }
      let transitioned = false;
      if (
        (event.type === "bounced" || event.type === "complained" || event.type === "failed") &&
        row.status === "sent"
      ) {
        await client.query(
          `UPDATE email_outbox SET status = 'failed', last_error = $2 WHERE id = $1`,
          [row.id, `provider_${event.type}`],
        );
        transitioned = true;
      }
      // A Tab link is only "delivered to the customer" when Resend confirms
      // delivery for the latest outbox row. Publish one staff realtime event
      // in this same transaction; webhook retries are deduped above, and a
      // stale resend can never mark the current link delivered or failed.
      if (row.kind === "tab_payment_link" && row.reservation_id) {
        const deliveryAction =
          event.type === "delivered"
            ? "delivered"
            : event.type === "bounced" || event.type === "complained" || event.type === "failed"
              ? "failed"
              : null;
        if (deliveryAction) {
          const column =
            deliveryAction === "delivered" ? "email_delivered_at" : "email_delivery_failed_at";
          const updated = await client.query(
            `UPDATE reservation_payment_links
                SET ${column} = now(), updated_at = now()
              WHERE reservation_id = $1 AND last_email_outbox_id = $2
                AND ${column} IS NULL
              RETURNING reservation_id`,
            [row.reservation_id, row.id],
          );
          if (updated.rowCount) {
            const staffEvent = await client.query<{ id: string }>(
              `INSERT INTO domain_events (audience, resource, action, subject_id)
               VALUES ('staff', 'tab_payment_link_delivery', $1, $2)
               RETURNING id::text AS id`,
              [deliveryAction, row.reservation_id],
            );
            await client.query(`SELECT pg_notify('siwa_domain_events', $1)`, [
              staffEvent.rows[0]?.id,
            ]);
          }
        }
      }
      await audit(client, null, action, row.id, {
        kind: row.kind,
        provider: this.mailer.provider,
        providerMessageId: event.providerMessageId,
        permanent: event.permanent,
        ...(event.bounceType ? { bounceType: event.bounceType } : {}),
      });
      await client.query("COMMIT");
      return { matched: true, transitioned, duplicate: false };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async dueCount(): Promise<number> {
    const result = await this.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM email_outbox
        WHERE status = 'pending' AND next_attempt_at <= now()
          AND kind = ANY($1::text[])`,
      [DISPATCHABLE_KINDS],
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  private async pendingCount(): Promise<number> {
    const result = await this.pool.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM email_outbox WHERE status = 'pending'`,
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  /**
   * Claim due rows (SKIP LOCKED, so concurrent flushes never double-send)
   * and dispatch them. Dry-run and unconfigured flushes mutate nothing:
   * rows stay pending and no attempt is consumed.
   */
  async flush(options: FlushOptions = {}): Promise<FlushSummary> {
    const limit = boundedLimit(options.limit, 10);
    const dryRun = options.dryRun ?? false;
    const base: FlushSummary = {
      provider: this.mailer.provider,
      configured: this.mailer.configured,
      ...(this.mailer.configured ? {} : { reason: this.mailer.unavailableReason }),
      dryRun,
      due: await this.dueCount(),
      claimed: 0,
      sent: 0,
      failed: 0,
      skipped: 0,
      pending: await this.pendingCount(),
    };
    if (dryRun || !this.mailer.configured) return base;

    // Recover rows a stopped worker left in 'sending'.
    await this.pool.query(
      `UPDATE email_outbox SET status = 'pending'
        WHERE status = 'sending'
          AND next_attempt_at < now() - ($1 || ' minutes')::interval`,
      [String(STUCK_SENDING_MINUTES)],
    );

    const settingsResult = await this.pool.query<Record<string, unknown>>(
      `SELECT n.enabled, n.send_request_received, n.send_confirmed,
              n.send_rejected, n.send_cancelled, n.send_dates_changed,
              n.sender_name, n.reply_to, b.contact_email
         FROM notification_settings n
         LEFT JOIN booking_settings b ON b.id = true
        WHERE n.id = true`,
    );
    const settings = settingsResult.rows[0];
    const senderName =
      typeof settings?.sender_name === "string" && settings.sender_name
        ? settings.sender_name
        : "Siwa Palace";
    const replyTo =
      (typeof settings?.reply_to === "string" && settings.reply_to) ||
      (typeof settings?.contact_email === "string" && settings.contact_email) ||
      undefined;

    const claimed = await this.pool.query<OutboxRow>(
      `UPDATE email_outbox SET status = 'sending', next_attempt_at = now()
        WHERE id IN (
          SELECT id FROM email_outbox
           WHERE status = 'pending' AND next_attempt_at <= now()
             AND kind = ANY($2::text[])
           ORDER BY created_at, id LIMIT $1
           FOR UPDATE SKIP LOCKED
        )
        RETURNING *`,
      [limit, DISPATCHABLE_KINDS],
    );

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    const maxAttempts = this.options.maxAttempts ?? EMAIL_MAX_ATTEMPTS;
    // UPDATE..RETURNING order is unspecified; dispatch oldest first.
    const claimedRows = [...claimed.rows].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
    );
    for (const row of claimedRows) {
      const flag = SETTING_FLAG[row.kind];
      const disabled =
        !settings || settings.enabled !== true || (flag !== undefined && settings[flag] !== true);
      const rendered = renderOutboxEmail(row.kind, row.payload ?? {}, {
        senderName,
        ...(this.options.siteUrl ? { siteUrl: this.options.siteUrl } : {}),
        ...(this.options.manageLinkSecret
          ? { manageLinkSecret: this.options.manageLinkSecret }
          : {}),
      });
      if (!rendered || disabled) {
        await this.pool.query(
          `UPDATE email_outbox SET status = 'skipped', last_error = $2 WHERE id = $1`,
          [row.id, rendered ? "disabled_in_notification_settings" : "kind_not_dispatchable"],
        );
        skipped += 1;
        continue;
      }
      try {
        const result = await this.mailer.send({
          id: row.id,
          kind: row.kind,
          to: row.to_email,
          ...(this.options.from ? { from: this.options.from } : {}),
          ...(replyTo ? { replyTo } : {}),
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
        });
        await this.pool.query(
          `UPDATE email_outbox
              SET status = 'sent', sent_at = now(), attempts = attempts + 1,
                  last_error = '', provider_message_id = $2
            WHERE id = $1`,
          [row.id, result.providerMessageId],
        );
        sent += 1;
      } catch (error) {
        const attempts = row.attempts + 1;
        const exhausted = attempts >= maxAttempts;
        const backoffMinutes = Math.min(2 ** attempts, 60);
        const message =
          error instanceof EmailNotConfiguredError
            ? error.reason
            : error instanceof Error
              ? error.message.slice(0, 500)
              : "send_failed";
        await this.pool.query(
          `UPDATE email_outbox
              SET status = $2, attempts = $3, last_error = $4,
                  next_attempt_at = now() + ($5 || ' minutes')::interval
            WHERE id = $1`,
          [row.id, exhausted ? "failed" : "pending", attempts, message, String(backoffMinutes)],
        );
        failed += 1;
      }
    }

    const summary: FlushSummary = {
      ...base,
      claimed: claimed.rows.length,
      sent,
      failed,
      skipped,
      pending: await this.pendingCount(),
    };
    if (options.actorId) {
      await audit(this.pool, options.actorId, "email_outbox.flushed", null, {
        claimed: summary.claimed,
        sent,
        failed,
        skipped,
        provider: this.mailer.provider,
      });
    }
    return summary;
  }
}

// --- Automatic worker --------------------------------------------------------

export interface EmailOutboxWorkerOptions {
  intervalMs?: number;
  batchSize?: number;
  maxBatchesPerTick?: number;
  onSummary?: (summary: FlushSummary) => void;
  onError?: (error: unknown) => void;
}

type FlushableOutbox = Pick<EmailOutboxDispatcher, "flush" | "status">;

/**
 * Polling consumer for booking/contact outbox rows.
 *
 * Booking writes only enqueue rows in their transaction. Without this
 * worker, a configured Resend provider still sends nothing until an admin
 * manually calls the flush endpoint. The worker runs once immediately at
 * startup (draining rows queued before a deploy/restart, including a
 * booking created just before the provider was enabled), then polls for
 * due rows and retries. Claims use SKIP LOCKED in the dispatcher, so
 * concurrent app replicas cannot double-send a row; the provider also
 * receives the row id as its idempotency key.
 */
export class EmailOutboxWorker {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private inFlight: Promise<void> | null = null;
  private stopped = true;
  private readonly intervalMs: number;
  private readonly batchSize: number;
  private readonly maxBatchesPerTick: number;

  constructor(
    private readonly dispatcher: FlushableOutbox,
    private readonly options: EmailOutboxWorkerOptions = {},
  ) {
    this.intervalMs = Math.min(
      Math.max(Math.floor(options.intervalMs ?? 15_000) || 15_000, 10),
      300_000,
    );
    this.batchSize = Math.min(Math.max(Math.floor(options.batchSize ?? 20) || 20, 1), 100);
    this.maxBatchesPerTick = Math.min(
      Math.max(Math.floor(options.maxBatchesPerTick ?? 5) || 5, 1),
      20,
    );
  }

  get running(): boolean {
    return !this.stopped;
  }

  /** Returns false when no provider is configured; rows remain pending. */
  start(): boolean {
    if (!this.dispatcher.status().configured) return false;
    if (!this.stopped) return true;
    this.stopped = false;
    this.schedule(0);
    return true;
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await this.inFlight?.catch(() => undefined);
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.inFlight = this.tick()
        .catch((error) => this.options.onError?.(error))
        .finally(() => {
          this.inFlight = null;
          this.schedule(this.intervalMs);
        });
    }, delayMs);
    this.timer.unref?.();
  }

  /** One bounded drain. Exposed for tests and operator diagnostics. */
  async tick(): Promise<void> {
    if (!this.dispatcher.status().configured) return;
    for (let batch = 0; batch < this.maxBatchesPerTick; batch += 1) {
      const summary = await this.dispatcher.flush({ limit: this.batchSize });
      if (summary.claimed > 0) this.options.onSummary?.(summary);
      if (summary.claimed < this.batchSize) return;
    }
  }
}
