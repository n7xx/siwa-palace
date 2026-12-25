import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  apiGetBookingMessages,
  apiSendBookingMessage,
  type ApiBookingMessageThread,
} from "@/lib/api/support-chat";
import { ApiError } from "@/lib/api/client";
import { formatDateTime } from "@/lib/locales";

/**
 * Message the guest of one booking inside their account. The message
 * lands in the guest support conversation tagged with this reservation,
 * so the guest sees it in chat and the notification bell counts it.
 */
export function BookingMessagePanel({
  reservationId,
  guestName,
  lang,
  canWrite,
}: {
  reservationId: string;
  guestName: string;
  lang: string;
  canWrite: boolean;
}) {
  const ar = lang === "ar";
  const t = {
    title: ar ? "رسالة للعميل على حسابه" : "Message guest in their account",
    hint: ar
      ? `الرسالة هتوصل ${guestName} في حسابه على الموقع، وهيقدر يرد من شات الدعم.`
      : `The message reaches ${guestName} in their website account, and they can reply from support chat.`,
    placeholder: ar ? "اكتب الرسالة هنا" : "Write the message here",
    send: ar ? "ابعت الرسالة" : "Send message",
    sending: ar ? "بيتبعت" : "Sending",
    sent: ar
      ? "الرسالة اتبعتت وظهرت في محادثة الحجز"
      : "Message sent and shown in the booking thread",
    empty: ar ? "لسه مفيش رسائل على الحجز ده" : "No messages on this booking yet",
    noAccount: ar
      ? "العميل ده مالوش حساب موثق على الموقع بنفس الإيميل، فمش هينفع توصله رسالة على حسابه. ابعتله إيميل أو واتساب."
      : "This guest has no verified website account with the booking email, so an account message cannot reach them. Use email or WhatsApp.",
    loadError: ar ? "ما قدرناش نجيب رسائل الحجز" : "Could not load booking messages",
    sendError: ar ? "الرسالة ما اتبعتتش، جرب تاني" : "Message was not sent, try again",
    you: ar ? "الفندق" : "Hotel",
    guest: ar ? "العميل" : "Guest",
    readOnly: ar ? "دورك للقراءة بس، فمش هتقدر تبعت" : "Your role is read only, so you cannot send",
  };
  const [thread, setThread] = useState<ApiBookingMessageThread | null>(null);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef<string | null>(null);

  const load = useCallback(async () => {
    try {
      setThread(await apiGetBookingMessages(reservationId));
    } catch {
      setError(t.loadError);
    }
    // t strings derive from lang only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservationId, lang]);

  useEffect(() => {
    void load();
  }, [load]);

  const send = async () => {
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    // One id per composed message: a retry after a network hiccup replays
    // instead of sending twice.
    requestId.current ??= crypto.randomUUID();
    try {
      await apiSendBookingMessage(reservationId, text, requestId.current);
      requestId.current = null;
      setBody("");
      setNotice(t.sent);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === "guest_account_not_found") {
        setThread((prev) => (prev ? { ...prev, accountLinked: false } : prev));
        setError(t.noAccount);
      } else {
        setError(t.sendError);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label={t.title}
      className="mt-3 rounded-xl border border-border bg-card px-4 py-3.5"
    >
      <h3 className="flex items-center gap-2 text-sm font-bold">
        <MessageCircle aria-hidden className="size-4" />
        {t.title}
      </h3>
      <p className="mt-1 text-sm leading-6 text-muted-foreground">{t.hint}</p>

      <div className="mt-3 grid max-h-64 gap-2 overflow-y-auto pe-1">
        {thread === null ? (
          <p className="text-sm text-muted-foreground">…</p>
        ) : thread.messages.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.empty}</p>
        ) : (
          thread.messages.map((m) => (
            <div
              key={m.id}
              className={
                m.senderRole === "staff"
                  ? "justify-self-end rounded-2xl rounded-ee-md bg-primary px-3.5 py-2.5 text-sm leading-6 text-primary-foreground sm:max-w-[85%]"
                  : "justify-self-start rounded-2xl rounded-es-md bg-secondary px-3.5 py-2.5 text-sm leading-6 sm:max-w-[85%]"
              }
            >
              <p className="whitespace-pre-wrap break-words" dir="auto">
                {m.body}
              </p>
              <p className="mt-1 text-[11px] opacity-75">
                {m.senderRole === "staff" ? t.you : t.guest} ·{" "}
                <bdi className="tabular-nums">{formatDateTime(ar ? "ar" : "en", m.createdAt)}</bdi>
              </p>
            </div>
          ))
        )}
      </div>

      {thread && !thread.accountLinked ? (
        <p role="alert" className="mt-3 rounded-lg bg-amber-500/10 px-3 py-2.5 text-sm leading-6">
          {t.noAccount}
        </p>
      ) : canWrite ? (
        <div className="mt-3 grid gap-2">
          <label className="sr-only" htmlFor={`booking-message-${reservationId}`}>
            {t.placeholder}
          </label>
          <textarea
            id={`booking-message-${reservationId}`}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              requestId.current = null;
            }}
            rows={4}
            maxLength={2000}
            placeholder={t.placeholder}
            dir="auto"
            className="w-full rounded-xl border border-border bg-background px-3.5 py-3 text-sm leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button
            type="button"
            disabled={busy || body.trim().length === 0}
            onClick={() => void send()}
            className="min-h-11 justify-self-stretch sm:justify-self-end"
          >
            <Send aria-hidden className="size-4 rtl:-scale-x-100" />
            {busy ? t.sending : t.send}
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">{t.readOnly}</p>
      )}

      {notice && (
        <p
          role="status"
          className="mt-2 text-sm font-medium text-emerald-700 dark:text-emerald-300"
        >
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
    </section>
  );
}
