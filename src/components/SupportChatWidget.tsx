import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageCircle, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SupportChatThread } from "@/components/SupportChatThread";
import { ApiError } from "@/lib/api/client";
import {
  apiGetMySupportChat,
  apiMarkMySupportChatRead,
  apiMySupportUnreadCount,
  apiSendMySupportMessage,
  apiGetGuestSupportChat,
  apiMarkGuestSupportChatRead,
  apiSendGuestSupportMessage,
  type ApiSupportMessage,
} from "@/lib/api/support-chat";
import { useTableChanges } from "@/lib/backend/realtime";
import { useSupportChatCopy } from "@/lib/support-chat-copy";
import { SUPPORT_CHAT_OPEN_EVENT } from "@/lib/support-chat-entry";
import { Captcha, useCaptchaConfig } from "@/components/booking/Captcha";
import { CountryPicker } from "@/components/CountryPicker";
import { useI18n } from "@/lib/i18n";

const UNREAD_KEY = ["support-chat", "me", "unread"] as const;
const THREAD_KEY = ["support-chat", "me", "thread"] as const;

/**
 * Floating support chat for verified customers. Mounted lazily from the
 * root only when a verified non-staff session exists, so anonymous
 * visitors never download it. Live updates ride the recipient-bound
 * customer SSE stream (support_chat) with the shared polling fallback;
 * a bounded 60s unread poll covers a silently dead stream.
 */
export function SupportChatWidget({ guest = false }: { guest?: boolean }) {
  const copy = useSupportChatCopy();
  const { lang } = useI18n();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [older, setOlder] = useState<ApiSupportMessage[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [sendError, setSendError] = useState("");
  const pendingRequest = useRef<{ body: string; id: string } | null>(null);
  const [guestToken, setGuestToken] = useState(() => {
    try {
      return localStorage.getItem("siwapalace.supportGuestToken") ?? "";
    } catch {
      return "";
    }
  });
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestNationality, setGuestNationality] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);
  const captchaConfig = useCaptchaConfig();
  const previousUnread = useRef<number | null>(null);

  const unreadQuery = useQuery({
    queryKey: [...UNREAD_KEY, guest ? "guest" : "customer", guestToken],
    queryFn: async () =>
      guest
        ? guestToken
          ? (await apiGetGuestSupportChat(guestToken, { limit: 1 })).unreadCount
          : 0
        : apiMySupportUnreadCount(),
    refetchInterval: 60_000,
  });
  const unread = unreadQuery.data ?? 0;

  // If staff deleted the guest conversation, its token is scrubbed on the
  // server. Drop the stale local token so the guest can start a fresh,
  // captcha-checked conversation instead of being stuck on a 404.
  useEffect(() => {
    const error = unreadQuery.error;
    if (!guest || !guestToken || !(error instanceof ApiError) || error.status !== 404) return;
    setGuestToken("");
    setOlder([]);
    try {
      localStorage.removeItem("siwapalace.supportGuestToken");
    } catch {
      /* ignore */
    }
  }, [guest, guestToken, unreadQuery.error]);

  // The Contact page card and the post-sign-in return (?support=open)
  // open this same floating chat instead of a second thread surface.
  useEffect(() => {
    const openChat = () => setOpen(true);
    window.addEventListener(SUPPORT_CHAT_OPEN_EVENT, openChat);
    const params = new URLSearchParams(window.location.search);
    if (params.get("support") === "open") {
      openChat();
      params.delete("support");
      const query = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
      );
    }
    return () => window.removeEventListener(SUPPORT_CHAT_OPEN_EVENT, openChat);
  }, []);

  const threadQuery = useQuery({
    queryKey: [...THREAD_KEY, guest ? "guest" : "customer", guestToken],
    queryFn: () =>
      guest && guestToken
        ? apiGetGuestSupportChat(guestToken, { limit: 50 })
        : guest
          ? Promise.resolve({ conversation: null, messages: [], unreadCount: 0, hasMore: false })
          : apiGetMySupportChat({ limit: 50 }),
    enabled: open,
    refetchInterval: open ? 30_000 : false,
  });

  // The customer SSE stream (/api/me/events) requires a signed-in
  // session; guests poll unread/thread instead. Subscribing as a
  // guest produced a repeating 401 in the console.
  useTableChanges(
    ["support_chat"],
    () => {
      void qc.invalidateQueries({ queryKey: UNREAD_KEY });
      void qc.invalidateQueries({ queryKey: THREAD_KEY });
    },
    !guest,
  );

  // Notify on a staff reply arriving while the panel is closed: toast in
  // page, plus a browser notification only when permission was already
  // granted elsewhere (never prompt from here).
  useEffect(() => {
    if (previousUnread.current !== null && unread > previousUnread.current && !open) {
      toast(copy("newReply"));
      if (
        document.visibilityState === "hidden" &&
        "Notification" in window &&
        Notification.permission === "granted"
      ) {
        new Notification(copy("newReply"), { body: "Siwa Palace", tag: "siwa-support-chat" });
      }
    }
    previousUnread.current = unread;
  }, [unread, open, copy]);

  const threadUnread = threadQuery.data?.unreadCount ?? 0;
  useEffect(() => {
    if (!open || threadUnread === 0) return;
    void (
      guest && guestToken ? apiMarkGuestSupportChatRead(guestToken) : apiMarkMySupportChatRead()
    )
      .then(() => {
        void qc.invalidateQueries({ queryKey: UNREAD_KEY });
        void qc.invalidateQueries({ queryKey: THREAD_KEY });
      })
      .catch(() => undefined);
  }, [open, threadUnread, qc, guest, guestToken]);

  const sendMutation = useMutation({
    mutationFn: (body: string) => {
      if (pendingRequest.current?.body !== body) {
        pendingRequest.current = { body, id: crypto.randomUUID() };
      }
      if (!guest) return apiSendMySupportMessage(body, pendingRequest.current.id);
      return apiSendGuestSupportMessage({
        body,
        clientRequestId: pendingRequest.current.id,
        token: guestToken || undefined,
        name: guestName.trim() || undefined,
        email: guestEmail.trim() || undefined,
        nationality: guestNationality || undefined,
        captchaToken: guestToken ? undefined : captchaToken || undefined,
      }).then((result) => {
        if (result.guestToken) {
          setGuestToken(result.guestToken);
          try {
            localStorage.setItem("siwapalace.supportGuestToken", result.guestToken);
          } catch {
            /* ignore */
          }
        }
        return result.message;
      });
    },
  });

  const messages = useMemo(() => {
    const latest = threadQuery.data?.messages ?? [];
    const seen = new Set(latest.map((m) => m.id));
    return [...older.filter((m) => !seen.has(m.id)), ...latest].sort((a, b) => a.seq - b.seq);
  }, [older, threadQuery.data]);

  const loadOlder = async () => {
    const first = messages[0];
    if (!first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page =
        guest && guestToken
          ? await apiGetGuestSupportChat(guestToken, { limit: 50, beforeSeq: first.seq })
          : await apiGetMySupportChat({ limit: 50, beforeSeq: first.seq });
      setOlderHasMore(page.hasMore);
      setOlder((current) => {
        const seen = new Set(current.map((m) => m.id));
        return [...page.messages.filter((m) => !seen.has(m.id)), ...current];
      });
    } catch {
      setSendError(copy("loadError"));
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSend = async (body: string): Promise<boolean> => {
    setSendError("");
    try {
      await sendMutation.mutateAsync(body);
      pendingRequest.current = null;
      await qc.invalidateQueries({ queryKey: THREAD_KEY });
      await qc.invalidateQueries({ queryKey: UNREAD_KEY });
      return true;
    } catch (error) {
      if (guest && !guestToken) {
        setCaptchaToken("");
        setCaptchaReset((v) => v + 1);
      }
      setSendError(
        error instanceof ApiError && error.status === 429 ? copy("rateLimited") : copy("sendError"),
      );
      return false;
    }
  };

  return (
    <div className="support-floating fixed end-4 z-[60] flex flex-col items-end gap-3">
      {open && (
        <section
          role="dialog"
          aria-label={copy("title")}
          className="premium-support-dialog relative flex h-[min(560px,calc(100dvh-7rem))] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden rounded-[1.75rem] border border-copper/35 bg-gradient-to-br from-card via-background to-secondary/60 text-card-foreground shadow-[0_34px_90px_-34px_rgba(0,0,0,0.95)] ring-1 ring-foreground/10 backdrop-blur-xl"
        >
          <span
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-1 bg-gradient-to-r from-copper via-amber-400 to-primary"
          />
          <header className="flex shrink-0 items-center justify-between gap-3 border-b border-copper/25 bg-gradient-to-br from-copper/20 via-card to-secondary/70 px-4 py-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden
                className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg"
              >
                <MessageCircle className="size-5" />
              </span>
              <h2 className="truncate text-lg font-extrabold">{copy("title")}</h2>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={copy("close")}
              onClick={() => setOpen(false)}
            >
              <X aria-hidden />
            </Button>
          </header>
          {threadQuery.isLoading ? (
            <p
              role="status"
              className="grid flex-1 place-items-center text-sm text-muted-foreground"
            >
              …
            </p>
          ) : threadQuery.isError ? (
            <div className="grid flex-1 place-items-center p-6 text-center">
              <div>
                <p role="alert" className="text-sm text-destructive">
                  {copy("loadError")}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  onClick={() => void threadQuery.refetch()}
                >
                  {copy("retry")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              {guest && !guestToken && (
                <div className="grid gap-2 border-b border-border p-3">
                  <input
                    aria-label={copy("guestName")}
                    placeholder={copy("guestName")}
                    maxLength={100}
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    className="min-h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  />
                  <input
                    aria-label={copy("guestEmail")}
                    placeholder={copy("guestEmail")}
                    type="email"
                    maxLength={254}
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    className="min-h-10 rounded-lg border border-border bg-background px-3 text-sm"
                  />
                  <label className="text-sm">
                    {lang === "ar" ? "الجنسية" : "Nationality"}
                    <CountryPicker
                      id="support-guest-nationality"
                      value={guestNationality}
                      onChange={setGuestNationality}
                    />
                  </label>
                  {captchaConfig.data?.siteKey ? (
                    <Captcha
                      siteKey={captchaConfig.data.siteKey}
                      action="contact"
                      resetKey={captchaReset}
                      onToken={setCaptchaToken}
                    />
                  ) : null}
                </div>
              )}
              <SupportChatThread
                messages={messages}
                ownRole="customer"
                onSend={handleSend}
                sending={sendMutation.isPending}
                sendError={sendError}
                hasOlder={olderHasMore ?? threadQuery.data?.hasMore ?? false}
                onLoadOlder={() => void loadOlder()}
                loadingOlder={loadingOlder}
                placeholder={copy("placeholder")}
                autoFocus
              />
            </div>
          )}
        </section>
      )}
      <Button
        type="button"
        size="lg"
        // Compact floating entry: icon-only on small screens so it
        // covers as little content, footer and form fields as possible,
        // labelled pill from sm up. The accessible name always carries
        // the full label.
        className="support-compact relative size-12 rounded-full border border-copper/40 bg-gradient-to-br from-primary to-copper p-0 font-extrabold text-primary-foreground shadow-[0_20px_44px_-20px_rgba(0,0,0,0.9)] transition hover:-translate-y-0.5 hover:from-primary hover:to-copper focus-visible:ring-4 focus-visible:ring-copper/30 "
        aria-expanded={open}
        aria-label={unread > 0 ? `${copy("open")}: ${unread} ${copy("unread")}` : copy("open")}
        title={copy("title")}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X aria-hidden /> : <MessageCircle aria-hidden />}
        <span className="hidden">{copy("title")}</span>
        {unread > 0 && (
          <span
            aria-hidden
            className="absolute -end-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full border-2 border-background bg-gradient-to-br from-destructive to-amber-500 px-1 text-[10px] font-extrabold text-white shadow-md"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Button>
    </div>
  );
}
