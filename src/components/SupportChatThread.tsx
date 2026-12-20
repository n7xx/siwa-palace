import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCheck, MessageCircle, SendHorizonal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { formatDateTime } from "@/lib/locales";
import { useSupportChatCopy } from "@/lib/support-chat-copy";
import type { ApiSupportMessage, SupportSenderRole } from "@/lib/api/support-chat";

export const SUPPORT_MESSAGE_MAX_CHARS = 2000;

const CAIRO_TIME_ZONE = "Africa/Cairo";
const GROUP_GAP_MS = 5 * 60 * 1000;

function cairoDayKey(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: CAIRO_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function shiftedCairoDayKey(days: number): string {
  return cairoDayKey(new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString());
}

/**
 * Shared text-only thread + composer for the customer widget and the
 * staff inbox. Messages render as plain text (React escaping, pre-wrap);
 * there is deliberately no attachment, link-preview, or HTML path.
 */
export function SupportChatThread({
  messages,
  ownRole,
  onSend,
  sending,
  sendError,
  hasOlder,
  onLoadOlder,
  loadingOlder,
  placeholder,
  autoFocus = false,
  readOnly = false,
  customerName,
}: {
  messages: ApiSupportMessage[];
  ownRole: SupportSenderRole;
  onSend: (body: string) => Promise<boolean>;
  sending: boolean;
  sendError: string;
  hasOlder?: boolean;
  onLoadOlder?: () => void;
  loadingOlder?: boolean;
  placeholder: string;
  autoFocus?: boolean;
  /** Viewer role: thread stays readable, composer is not rendered. */
  readOnly?: boolean;
  /** Exact name the customer wrote when registering or starting as guest. */
  customerName?: string;
}) {
  const copy = useSupportChatCopy();
  const { lang } = useI18n();
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastSeq = messages.at(-1)?.seq ?? 0;
  const firstSeq = messages[0]?.seq ?? 0;
  const previousFirstSeq = useRef(firstSeq);

  const groupedMessages = useMemo(
    () =>
      messages.map((message, index) => {
        const previous = messages[index - 1];
        const next = messages[index + 1];
        const dayKey = cairoDayKey(message.createdAt);
        const previousDayKey = previous ? cairoDayKey(previous.createdAt) : null;
        const nextDayKey = next ? cairoDayKey(next.createdAt) : null;
        const messageTime = Date.parse(message.createdAt);
        const previousTime = previous ? Date.parse(previous.createdAt) : Number.NaN;
        const nextTime = next ? Date.parse(next.createdAt) : Number.NaN;
        const startsGroup =
          !previous ||
          previous.senderRole !== message.senderRole ||
          previousDayKey !== dayKey ||
          !Number.isFinite(messageTime) ||
          !Number.isFinite(previousTime) ||
          messageTime - previousTime > GROUP_GAP_MS;
        const endsGroup =
          !next ||
          next.senderRole !== message.senderRole ||
          nextDayKey !== dayKey ||
          !Number.isFinite(messageTime) ||
          !Number.isFinite(nextTime) ||
          nextTime - messageTime > GROUP_GAP_MS;
        return {
          message,
          dayKey,
          startsDay: previousDayKey !== dayKey,
          startsGroup,
          endsGroup,
        };
      }),
    [messages],
  );

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    // New message at the tail: keep the latest in view. Older page
    // prepended at the head: leave the scroll position alone.
    if (firstSeq === previousFirstSeq.current) {
      node.scrollTop = node.scrollHeight;
    }
    previousFirstSeq.current = firstSeq;
  }, [lastSeq, firstSeq, messages.length]);

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(node.scrollHeight, 144)}px`;
  }, [draft]);

  const trimmed = draft.trim();
  const tooLong = trimmed.length > SUPPORT_MESSAGE_MAX_CHARS;
  const submit = async () => {
    if (!trimmed || tooLong || sending) return;
    if (await onSend(trimmed)) setDraft("");
  };

  const dayLabel = (message: ApiSupportMessage, dayKey: string) => {
    if (dayKey === shiftedCairoDayKey(0)) return copy("today");
    if (dayKey === shiftedCairoDayKey(-1)) return copy("yesterday");
    return formatDateTime(lang, message.createdAt, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: CAIRO_TIME_ZONE,
    });
  };

  return (
    <div
      data-support-thread-premium="true"
      className="flex min-h-0 flex-1 flex-col bg-[radial-gradient(circle_at_top_right,hsl(var(--secondary)/0.75),transparent_52%),radial-gradient(circle_at_bottom_left,hsl(var(--accent)/0.35),transparent_48%)] bg-background/65"
    >
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain scroll-smooth px-3 py-4 sm:px-5"
        aria-live="polite"
        aria-label={copy("title")}
      >
        {hasOlder && onLoadOlder && (
          <div className="mb-4 text-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-10 rounded-full border-copper/35 bg-card px-4 font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:border-copper hover:bg-copper/10 focus-visible:ring-2 focus-visible:ring-copper"
              disabled={loadingOlder}
              onClick={onLoadOlder}
            >
              {copy("loadOlder")}
            </Button>
          </div>
        )}
        {messages.length === 0 && (
          <div className="grid h-full min-h-64 place-items-center text-center">
            <div className="max-w-xs">
              <span className="mx-auto grid size-16 place-items-center rounded-[1.35rem] border border-copper/25 bg-gradient-to-br from-copper/20 via-card to-background text-copper shadow-[0_22px_50px_-30px_rgba(0,0,0,0.85)]">
                <MessageCircle aria-hidden className="size-6" />
              </span>
              <p className="mt-4 text-base font-semibold text-foreground">{copy("empty")}</p>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                {copy("emptyHint")}
              </p>
            </div>
          </div>
        )}
        <div className="mx-auto flex w-full max-w-3xl flex-col">
          {groupedMessages.map(({ message, dayKey, startsDay, startsGroup, endsGroup }) => {
            const own = message.senderRole === ownRole;
            const exactCustomerName = customerName?.trim() ? customerName : undefined;
            const senderLabel =
              message.senderRole === "staff"
                ? copy("team")
                : ownRole === "customer"
                  ? copy("you")
                  : (exactCustomerName ?? copy("customer"));
            return (
              <div key={message.id}>
                {startsDay && (
                  <div className="sticky top-0 z-10 my-4 flex justify-center first:mt-0">
                    <time
                      dateTime={message.createdAt}
                      className="rounded-full border border-copper/25 bg-card/95 px-3.5 py-1.5 text-[11px] font-extrabold text-foreground shadow-[0_12px_30px_-20px_rgba(0,0,0,0.85)] backdrop-blur"
                    >
                      {dayLabel(message, dayKey)}
                    </time>
                  </div>
                )}
                <div
                  className={`flex items-end gap-2 ${own ? "justify-end" : "justify-start"} ${
                    startsGroup ? "mt-3 first:mt-0" : "mt-1"
                  }`}
                >
                  {!own && (
                    <span
                      aria-hidden
                      className={`grid size-10 shrink-0 place-items-center rounded-2xl text-xs font-extrabold text-white shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)] ring-2 ring-background ${
                        endsGroup ? "bg-primary" : "invisible"
                      }`}
                    >
                      {Array.from(senderLabel.trim())[0] ?? "?"}
                    </span>
                  )}
                  <article
                    aria-label={senderLabel}
                    className={`min-w-24 max-w-[min(82%,34rem)] px-4 py-3 text-[15px] leading-relaxed shadow-[0_18px_42px_-28px_rgba(0,0,0,0.85)] ring-1 sm:max-w-[68%] ${
                      own
                        ? "bg-gradient-to-br from-primary via-primary to-copper/80 text-primary-foreground ring-primary/30"
                        : "border border-border/70 bg-gradient-to-br from-card via-card to-background/80 text-card-foreground ring-foreground/5"
                    } ${
                      own
                        ? `rounded-[1.35rem] ${startsGroup ? "rounded-se-md" : ""} ${
                            endsGroup ? "rounded-ee-md" : ""
                          }`
                        : `rounded-[1.35rem] ${startsGroup ? "rounded-ss-md" : ""} ${
                            endsGroup ? "rounded-es-md" : ""
                          }`
                    }`}
                  >
                    {startsGroup && !own && (
                      <p dir="auto" className="mb-0.5 text-xs font-bold text-primary">
                        {senderLabel}
                      </p>
                    )}
                    <p
                      dir="auto"
                      className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                    >
                      {message.body}
                    </p>
                    {endsGroup && (
                      <span
                        className={`mt-1 flex items-center justify-end gap-1 text-[11px] font-medium ${
                          own ? "text-primary-foreground/80" : "text-muted-foreground"
                        }`}
                      >
                        <time dateTime={message.createdAt}>
                          {message.createdAt
                            ? formatDateTime(lang, message.createdAt, {
                                hour: "numeric",
                                minute: "2-digit",
                                timeZone: CAIRO_TIME_ZONE,
                              })
                            : ""}
                        </time>
                        {own && <CheckCheck aria-hidden className="size-3.5" />}
                      </span>
                    )}
                  </article>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {!readOnly && (
        <div className="shrink-0 border-t border-copper/20 bg-gradient-to-b from-card/95 to-background/90 px-3 py-3.5 shadow-[0_-18px_45px_-38px_rgba(0,0,0,0.9)] backdrop-blur sm:px-4">
          {(sendError || tooLong) && (
            <p
              role="alert"
              className="mx-auto mb-2 max-w-3xl rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive"
            >
              {tooLong ? copy("tooLong") : sendError}
            </p>
          )}
          <div className="mx-auto flex max-w-3xl items-end gap-2">
            <label className="sr-only" htmlFor={`support-chat-input-${ownRole}`}>
              {placeholder}
            </label>
            <div className="min-w-0 flex-1 rounded-[1.65rem] border border-border bg-background/95 shadow-[inset_0_2px_10px_rgba(0,0,0,0.06),0_16px_38px_-30px_rgba(0,0,0,0.85)] transition focus-within:-translate-y-0.5 focus-within:border-copper focus-within:ring-2 focus-within:ring-copper/35">
              <textarea
                ref={textareaRef}
                id={`support-chat-input-${ownRole}`}
                value={draft}
                autoFocus={autoFocus}
                rows={1}
                maxLength={SUPPORT_MESSAGE_MAX_CHARS + 200}
                placeholder={placeholder}
                className="max-h-36 min-h-11 w-full resize-none overflow-y-auto rounded-3xl bg-transparent px-4 py-3 text-[15px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground"
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void submit();
                  }
                }}
              />
            </div>
            <Button
              type="button"
              size="icon"
              className="size-12 shrink-0 rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-[0_16px_34px_-18px_rgba(0,0,0,0.9)] transition hover:-translate-y-0.5 hover:shadow-[0_20px_42px_-20px_rgba(0,0,0,0.9)] focus-visible:ring-2 focus-visible:ring-copper disabled:translate-y-0 disabled:shadow-none"
              disabled={!trimmed || tooLong || sending}
              aria-label={sending ? copy("sending") : copy("send")}
              title={sending ? copy("sending") : copy("send")}
              onClick={() => void submit()}
            >
              <SendHorizonal aria-hidden className="rtl:-scale-x-100" />
            </Button>
          </div>
          {trimmed.length > SUPPORT_MESSAGE_MAX_CHARS * 0.8 && (
            <p
              className={`mx-auto mt-1.5 max-w-3xl text-end text-[11px] font-medium ${
                tooLong ? "text-destructive" : "text-muted-foreground"
              }`}
              aria-live="polite"
            >
              {trimmed.length}/{SUPPORT_MESSAGE_MAX_CHARS}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
