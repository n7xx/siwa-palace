import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { formatDateTime } from "@/lib/locales";
import { useSupportChatCopy } from "@/lib/support-chat-copy";
import type { ApiSupportMessage, SupportSenderRole } from "@/lib/api/support-chat";

export const SUPPORT_MESSAGE_MAX_CHARS = 2000;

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
}) {
  const copy = useSupportChatCopy();
  const { lang } = useI18n();
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastSeq = messages.at(-1)?.seq ?? 0;
  const firstSeq = messages[0]?.seq ?? 0;
  const previousFirstSeq = useRef(firstSeq);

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

  const trimmed = draft.trim();
  const tooLong = trimmed.length > SUPPORT_MESSAGE_MAX_CHARS;
  const submit = async () => {
    if (!trimmed || tooLong || sending) return;
    if (await onSend(trimmed)) setDraft("");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4"
        aria-live="polite"
        aria-label={copy("title")}
      >
        {hasOlder && onLoadOlder && (
          <div className="text-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loadingOlder}
              onClick={onLoadOlder}
            >
              {copy("loadOlder")}
            </Button>
          </div>
        )}
        {messages.length === 0 && (
          <div className="grid h-full place-items-center text-center">
            <div>
              <p className="text-sm font-medium">{copy("empty")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{copy("emptyHint")}</p>
            </div>
          </div>
        )}
        {messages.map((message) => {
          const own = message.senderRole === ownRole;
          return (
            <div key={message.id} className={`flex ${own ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  own
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-secondary-foreground"
                }`}
              >
                <p className="text-[11px] font-semibold opacity-80">
                  {message.senderRole === "staff"
                    ? copy("team")
                    : ownRole === "customer"
                      ? copy("you")
                      : copy("customer")}
                </p>
                <p className="whitespace-pre-wrap break-words">{message.body}</p>
                <time dateTime={message.createdAt} className="mt-1 block text-[11px] opacity-70">
                  {message.createdAt
                    ? formatDateTime(lang, message.createdAt, {
                        day: "numeric",
                        month: "short",
                        hour: "numeric",
                        minute: "2-digit",
                        timeZone: "Africa/Cairo",
                      })
                    : ""}
                </time>
              </div>
            </div>
          );
        })}
      </div>
      {!readOnly && (
        <div className="shrink-0 border-t border-border p-3">
          {(sendError || tooLong) && (
            <p role="alert" className="mb-2 text-sm text-destructive">
              {tooLong ? copy("tooLong") : sendError}
            </p>
          )}
          <div className="flex items-end gap-2">
            <label className="sr-only" htmlFor={`support-chat-input-${ownRole}`}>
              {placeholder}
            </label>
            <textarea
              id={`support-chat-input-${ownRole}`}
              value={draft}
              autoFocus={autoFocus}
              rows={2}
              maxLength={SUPPORT_MESSAGE_MAX_CHARS + 200}
              placeholder={placeholder}
              className="min-h-11 flex-1 resize-none rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void submit();
                }
              }}
            />
            <Button
              type="button"
              disabled={!trimmed || tooLong || sending}
              aria-label={copy("send")}
              onClick={() => void submit()}
            >
              <Send aria-hidden />
              <span className="hidden sm:inline">{sending ? copy("sending") : copy("send")}</span>
            </Button>
          </div>
          <p className="mt-1.5 text-end text-[11px] text-muted-foreground" aria-hidden>
            {trimmed.length}/{SUPPORT_MESSAGE_MAX_CHARS}
          </p>
        </div>
      )}
    </div>
  );
}
