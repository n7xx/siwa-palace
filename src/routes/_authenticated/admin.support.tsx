import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  LockKeyhole,
  LockKeyholeOpen,
  MessagesSquare,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminDataGate,
  ConfirmDialog,
  btnDanger,
  useToast,
  Toast,
} from "@/components/admin/AdminUI";
import { SupportChatThread } from "@/components/SupportChatThread";
import { useI18n } from "@/lib/i18n";
import { formatDateTime } from "@/lib/locales";
import { useSupportChatCopy } from "@/lib/support-chat-copy";
import { ApiError } from "@/lib/api/client";
import {
  apiGetSupportConversation,
  apiListSupportConversations,
  apiMarkSupportConversationRead,
  apiSendStaffSupportMessage,
  apiDeleteSupportConversation,
  apiSetSupportConversationStatus,
  type ApiSupportConversationSummary,
  type ApiSupportMessage,
  type SupportConversationStatus,
} from "@/lib/api/support-chat";
import { useStaffRole } from "@/lib/backend/roles";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { inExportRange } from "@/lib/admin-export";

export const Route = createFileRoute("/_authenticated/admin/support")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Support chat — Siwa Palace owner workspace" },
      { name: "description", content: "Text support chat with verified Siwa Palace customers." },
      { property: "og:title", content: "Support chat — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Text support chat with verified Siwa Palace customers.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SupportInboxPage,
});

const LIST_KEY = ["support-chat", "admin", "conversations"] as const;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? "")
    .join("");
}

function avatarColor(name: string): string {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const hues = [16, 36, 82, 145, 174, 205, 238, 278, 322];
  return `hsl(${hues[hash % hues.length]} 52% 38%)`;
}

/**
 * Staff inbox for the text-only support chat. Live updates arrive via
 * the staff SSE stream (support_inbox, wired in the admin layout) with
 * polling fallback; bounded refetch intervals keep list and open thread
 * current even if the stream is silently down.
 */
function SupportInboxPage() {
  const { canWrite } = useStaffRole();
  const copy = useSupportChatCopy();
  const { lang } = useI18n();
  const qc = useQueryClient();
  const { msg, show } = useToast();
  const [filter, setFilter] = useState<SupportConversationStatus | "">("open");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [older, setOlder] = useState<ApiSupportMessage[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sendError, setSendError] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [search, setSearch] = useState("");
  const [deleting, setDeleting] = useState(false);
  const pendingRequest = useRef<{ body: string; id: string } | null>(null);

  const listQuery = useQuery({
    queryKey: [...LIST_KEY, filter],
    queryFn: () =>
      apiListSupportConversations({ ...(filter ? { status: filter } : {}), limit: 100 }),
    refetchInterval: 30_000,
  });
  const [extraConversations, setExtraConversations] = useState<ApiSupportConversationSummary[]>([]);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => {
    setExtraConversations([]);
  }, [filter]);
  const conversations = useMemo(() => {
    const first = listQuery.data?.conversations ?? [];
    const seen = new Set(first.map((c) => c.id));
    return [...first, ...extraConversations.filter((c) => !seen.has(c.id))];
  }, [listQuery.data, extraConversations]);
  const loadMoreConversations = async () => {
    if (loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await apiListSupportConversations({
        ...(filter ? { status: filter } : {}),
        limit: 100,
        offset: conversations.length,
      });
      setExtraConversations((current) => [...current, ...page.conversations]);
    } catch {
      setSendError(copy("loadError"));
    } finally {
      setLoadingMore(false);
    }
  };
  const selectedSummary = conversations.find((c) => c.id === selectedId) ?? null;

  const threadQuery = useQuery({
    queryKey: ["support-chat", "admin", "thread", selectedId],
    queryFn: () => apiGetSupportConversation(selectedId as string, { limit: 50 }),
    enabled: selectedId !== null,
    refetchInterval: selectedId !== null ? 30_000 : false,
  });
  const thread = threadQuery.data;
  const threadUnread = thread?.unreadCount ?? 0;

  useEffect(() => {
    setOlder([]);
    setOlderHasMore(null);
    setSendError("");
    pendingRequest.current = null;
  }, [selectedId]);

  // Opening (or receiving into) a thread marks it read for this staff
  // member only; other staff keep their own unread counts.
  useEffect(() => {
    if (!canWrite || !selectedId || threadUnread === 0) return;
    void apiMarkSupportConversationRead(selectedId)
      .then(() => {
        void qc.invalidateQueries({ queryKey: LIST_KEY });
        void qc.invalidateQueries({ queryKey: ["support-chat", "admin", "unread"] });
        void qc.invalidateQueries({
          queryKey: ["support-chat", "admin", "thread", selectedId],
        });
      })
      .catch(() => undefined);
  }, [canWrite, selectedId, threadUnread, qc]);

  const messages = useMemo(() => {
    const latest = thread?.messages ?? [];
    const seen = new Set(latest.map((m) => m.id));
    return [...older.filter((m) => !seen.has(m.id)), ...latest].sort((a, b) => a.seq - b.seq);
  }, [older, thread]);

  const sendMutation = useMutation({
    mutationFn: (body: string) => {
      if (pendingRequest.current?.body !== body) {
        pendingRequest.current = { body, id: crypto.randomUUID() };
      }
      return apiSendStaffSupportMessage(selectedId as string, body, pendingRequest.current.id);
    },
  });

  const handleSend = async (body: string): Promise<boolean> => {
    if (!selectedId) return false;
    setSendError("");
    try {
      await sendMutation.mutateAsync(body);
      pendingRequest.current = null;
      await qc.invalidateQueries({ queryKey: ["support-chat", "admin", "thread", selectedId] });
      await qc.invalidateQueries({ queryKey: LIST_KEY });
      return true;
    } catch (error) {
      setSendError(
        error instanceof ApiError && error.status === 429 ? copy("rateLimited") : copy("sendError"),
      );
      return false;
    }
  };

  const loadOlder = async () => {
    const first = messages[0];
    if (!selectedId || !first || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await apiGetSupportConversation(selectedId, {
        limit: 50,
        beforeSeq: first.seq,
      });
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

  const toggleStatus = async () => {
    if (!selectedId || !thread?.conversation) return;
    const next: SupportConversationStatus =
      thread.conversation.status === "open" ? "closed" : "open";
    try {
      await apiSetSupportConversationStatus(selectedId, next);
      show(copy("statusUpdated"));
      await qc.invalidateQueries({ queryKey: LIST_KEY });
      await qc.invalidateQueries({ queryKey: ["support-chat", "admin", "thread", selectedId] });
    } catch {
      setSendError(copy("sendError"));
    }
  };

  const deleteConversation = async () => {
    if (!selectedId || deleting) return;
    setDeleting(true);
    try {
      await apiDeleteSupportConversation(selectedId);
      setConfirmDelete(false);
      setSelectedId(null);
      setExtraConversations((current) => current.filter((c) => c.id !== selectedId));
      show(copy("conversationDeleted"));
      await qc.invalidateQueries({ queryKey: LIST_KEY });
      await qc.invalidateQueries({ queryKey: ["support-chat", "admin", "unread"] });
      qc.removeQueries({ queryKey: ["support-chat", "admin", "thread", selectedId] });
    } catch {
      setSendError(copy("deleteError"));
    } finally {
      setDeleting(false);
    }
  };

  const visibleConversations = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(lang);
    if (!query) return conversations;
    return conversations.filter((conversation) =>
      [conversation.customerName, conversation.customerEmail, conversation.lastMessageBody]
        .join(" ")
        .toLocaleLowerCase(lang)
        .includes(query),
    );
  }, [conversations, lang, search]);
  const totalUnread = conversations.reduce(
    (sum, conversation) => sum + conversation.unreadCount,
    0,
  );
  const selectedName =
    thread?.conversation?.customerName ||
    selectedSummary?.customerName ||
    thread?.conversation?.customerEmail ||
    selectedSummary?.customerEmail ||
    copy("customer");
  const selectedEmail = thread?.conversation?.customerEmail ?? selectedSummary?.customerEmail ?? "";

  return (
    <div className="mx-auto w-full max-w-[1500px]">
      <div
        data-support-premium="true"
        className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[1.75rem] border border-copper/25 bg-gradient-to-br from-copper/15 via-card to-background/80 px-5 py-5 shadow-[0_24px_70px_-42px_rgba(0,0,0,0.85)] sm:px-6"
      >
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-copper via-amber-400 to-primary"
        />
        <div className="flex min-w-0 items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-[1.15rem] border border-copper/25 bg-gradient-to-br from-copper/25 via-secondary to-background text-copper shadow-inner">
            <MessagesSquare aria-hidden className="size-7" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-3xl font-extrabold tracking-tight">{copy("inbox")}</h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm font-semibold text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/90 px-2.5 py-1 text-xs font-extrabold text-foreground shadow-sm">
                <span aria-hidden className="size-2 rounded-full bg-emerald-500" />
                {conversations.length} {copy("conversations")}
              </span>
              {totalUnread > 0 && (
                <span className="inline-flex items-center rounded-full bg-primary px-2.5 py-1 text-xs font-extrabold text-primary-foreground shadow-sm">
                  {totalUnread} {copy("unread")}
                </span>
              )}
            </p>
          </div>
        </div>
        <AdminExportButtons
          section="support"
          title={copy("inbox")}
          filename="siwa-palace-support"
          sheets={(range) => [
            {
              name: copy("inbox"),
              columns:
                lang === "ar"
                  ? ["آخر رسالة", "الحالة", "العميل", "الإيميل", "غير المقروء", "آخر نص"]
                  : ["Last message", "Status", "Customer", "Email", "Unread", "Last message text"],
              rows: conversations
                .filter((c) => inExportRange(c.lastMessageAt ?? c.createdAt, range))
                .map((c) => [
                  c.lastMessageAt ?? "",
                  c.status,
                  c.customerName,
                  c.customerEmail,
                  c.unreadCount,
                  c.lastMessageBody,
                ]),
            },
            ...(selectedSummary
              ? [
                  {
                    name: lang === "ar" ? "المحادثة المفتوحة" : "Open conversation",
                    columns:
                      lang === "ar" ? ["التاريخ", "المرسل", "النص"] : ["Date", "Sender", "Message"],
                    rows: messages
                      .filter((m) => inExportRange(m.createdAt, range))
                      .map((m) => [m.createdAt, m.senderRole, m.body]),
                  },
                ]
              : []),
          ]}
        />
      </div>

      {listQuery.isLoading && <AdminDataGate state="loading" />}
      {listQuery.isError && (
        <AdminDataGate
          state="error"
          onRetry={() => void listQuery.refetch()}
          error={listQuery.error}
        />
      )}

      {listQuery.isSuccess && (
        <div className="mt-4 grid h-[calc(100dvh-15rem)] min-h-[560px] overflow-hidden rounded-[1.75rem] border border-copper/25 bg-card shadow-[0_30px_90px_-48px_rgba(0,0,0,0.9)] ring-1 ring-foreground/5 lg:grid-cols-[390px_minmax(0,1fr)]">
          <aside
            className={`min-h-0 flex-col border-border bg-card lg:flex lg:border-e ${
              selectedId ? "hidden lg:flex" : "flex"
            }`}
            aria-label={copy("conversations")}
          >
            <div className="shrink-0 space-y-3 border-b border-copper/20 bg-gradient-to-b from-copper/10 via-card to-card px-4 py-4">
              <label className="relative block">
                <span className="sr-only">{copy("searchConversations")}</span>
                <Search
                  aria-hidden
                  className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={copy("searchConversations")}
                  className="h-12 w-full rounded-2xl border border-border bg-background/90 ps-11 pe-4 text-sm font-semibold text-foreground shadow-inner outline-none transition placeholder:font-medium placeholder:text-muted-foreground hover:border-copper/45 focus:border-copper focus:ring-2 focus:ring-copper/35"
                />
              </label>
              <div
                className="grid grid-cols-3 rounded-2xl border border-border bg-background/80 p-1 shadow-inner"
                role="group"
                aria-label={copy("inbox")}
              >
                {(["open", "closed", ""] as const).map((status) => (
                  <button
                    key={status || "all"}
                    type="button"
                    aria-pressed={filter === status}
                    className={`min-h-10 rounded-xl px-2 text-sm font-extrabold transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper ${
                      filter === status
                        ? "bg-gradient-to-br from-primary to-primary/85 text-primary-foreground shadow-[0_12px_28px_-16px_rgba(0,0,0,0.85)]"
                        : "text-muted-foreground hover:bg-card hover:text-foreground hover:shadow-sm"
                    }`}
                    onClick={() => setFilter(status)}
                  >
                    {status === "open"
                      ? copy("openStatus")
                      : status === "closed"
                        ? copy("closedStatus")
                        : copy("all")}
                  </button>
                ))}
              </div>
            </div>

            <ul
              className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2"
              aria-label={copy("inbox")}
            >
              {visibleConversations.length === 0 && (
                <li className="grid h-full min-h-56 place-items-center px-6 text-center">
                  <div>
                    <span className="mx-auto grid size-12 place-items-center rounded-full bg-secondary text-secondary-foreground">
                      <MessagesSquare aria-hidden className="size-5" />
                    </span>
                    <p className="mt-3 text-sm font-medium text-foreground">
                      {search.trim() ? copy("noSearchResults") : copy("noConversations")}
                    </p>
                  </div>
                </li>
              )}
              {visibleConversations.map((conversation) => {
                const name = conversation.customerName || conversation.customerEmail;
                const selected = selectedId === conversation.id;
                const unread = conversation.unreadCount > 0;
                return (
                  <li key={conversation.id}>
                    <button
                      type="button"
                      aria-current={selected}
                      className={`relative flex w-full items-start gap-3 rounded-[1.35rem] border px-3.5 py-3.5 text-start transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper ${
                        selected
                          ? "border-copper/45 bg-gradient-to-br from-copper/15 via-secondary to-card text-secondary-foreground shadow-[0_18px_42px_-28px_rgba(0,0,0,0.85)]"
                          : "border-transparent hover:-translate-y-0.5 hover:border-border hover:bg-secondary/60 hover:shadow-sm"
                      }`}
                      onClick={() => setSelectedId(conversation.id)}
                    >
                      <span className="relative shrink-0">
                        <span
                          aria-hidden
                          className="grid size-12 place-items-center rounded-2xl text-sm font-extrabold text-white shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)] ring-2 ring-card"
                          style={{ backgroundColor: avatarColor(name) }}
                        >
                          {initials(name)}
                        </span>
                        <span
                          aria-hidden
                          className={`absolute bottom-0 end-0 size-3.5 rounded-full border-2 border-card ${
                            conversation.status === "open" ? "bg-emerald-500" : "bg-zinc-400"
                          }`}
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span
                            dir="auto"
                            className={`min-w-0 flex-1 truncate text-[15px] text-foreground ${
                              unread ? "font-bold" : "font-semibold"
                            }`}
                          >
                            {name}
                          </span>
                          {conversation.lastMessageAt && (
                            <time
                              dateTime={conversation.lastMessageAt}
                              className={`shrink-0 text-[11px] font-medium ${
                                unread ? "text-primary" : "text-muted-foreground"
                              }`}
                            >
                              {formatDateTime(lang, conversation.lastMessageAt, {
                                day: "numeric",
                                month: "short",
                                hour: "numeric",
                                minute: "2-digit",
                                timeZone: "Africa/Cairo",
                              })}
                            </time>
                          )}
                        </span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span
                            dir="auto"
                            className={`min-w-0 flex-1 truncate text-sm ${
                              unread ? "font-semibold text-foreground" : "text-muted-foreground"
                            }`}
                          >
                            {conversation.lastMessageSenderRole === "staff"
                              ? `${copy("lastMessageFromYou")}: `
                              : ""}
                            {conversation.lastMessageBody}
                          </span>
                          {unread && (
                            <span
                              aria-label={`${conversation.unreadCount} ${copy("unread")}`}
                              className="grid min-h-5 min-w-5 shrink-0 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground shadow-sm"
                            >
                              {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
                            </span>
                          )}
                        </span>
                        <span className="mt-1 block truncate text-xs text-muted-foreground">
                          {conversation.customerEmail} ·{" "}
                          {conversation.status === "open"
                            ? copy("openStatus")
                            : copy("closedStatus")}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
              {(listQuery.data?.total ?? 0) > conversations.length && !search.trim() && (
                <li className="p-3 text-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    disabled={loadingMore}
                    onClick={() => void loadMoreConversations()}
                  >
                    {copy("loadOlder")}
                  </Button>
                </li>
              )}
            </ul>
          </aside>

          <section
            className={`min-h-0 min-w-0 flex-col lg:flex ${selectedId ? "flex" : "hidden lg:flex"}`}
            aria-label={copy("title")}
          >
            {!selectedId ? (
              <div className="grid flex-1 place-items-center bg-[radial-gradient(circle_at_top,hsl(var(--secondary)/0.7),transparent_58%)] bg-background/55 p-8 text-center">
                <div className="max-w-sm">
                  <span className="mx-auto grid size-20 place-items-center rounded-[1.5rem] border border-copper/25 bg-gradient-to-br from-copper/20 via-card to-background text-copper shadow-[0_24px_55px_-30px_rgba(0,0,0,0.85)]">
                    <MessagesSquare aria-hidden className="size-9" />
                  </span>
                  <p className="mt-5 text-lg font-extrabold text-foreground">
                    {copy("selectConversation")}
                  </p>
                </div>
              </div>
            ) : threadQuery.isLoading ? (
              <AdminDataGate state="loading" />
            ) : threadQuery.isError || !thread?.conversation ? (
              <AdminDataGate
                state="error"
                onRetry={() => void threadQuery.refetch()}
                error={threadQuery.error}
              />
            ) : (
              <>
                <header className="flex shrink-0 items-center gap-3 border-b border-copper/20 bg-gradient-to-r from-copper/10 via-card to-card px-3 py-3.5 shadow-[0_12px_34px_-28px_rgba(0,0,0,0.85)] sm:px-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0 rounded-full lg:hidden"
                    aria-label={copy("back")}
                    title={copy("back")}
                    onClick={() => setSelectedId(null)}
                  >
                    <ArrowLeft aria-hidden className="rtl:rotate-180" />
                  </Button>
                  <span className="relative shrink-0">
                    <span
                      aria-hidden
                      className="grid size-12 place-items-center rounded-2xl text-sm font-extrabold text-white shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)] ring-2 ring-card"
                      style={{ backgroundColor: avatarColor(selectedName) }}
                    >
                      {initials(selectedName)}
                    </span>
                    <span
                      aria-hidden
                      className={`absolute bottom-0 end-0 size-3 rounded-full border-2 border-card ${
                        thread.conversation.status === "open" ? "bg-emerald-500" : "bg-zinc-400"
                      }`}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="truncate text-[15px] font-bold text-foreground">
                      {selectedName}
                    </p>
                    <p className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${
                          thread.conversation.status === "open"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : "bg-secondary text-secondary-foreground"
                        }`}
                      >
                        <span
                          aria-hidden
                          className={`size-1.5 rounded-full ${
                            thread.conversation.status === "open" ? "bg-emerald-500" : "bg-zinc-400"
                          }`}
                        />
                        {thread.conversation.status === "open"
                          ? copy("openStatus")
                          : copy("closedStatus")}
                      </span>
                      {selectedEmail && <span className="truncate">{selectedEmail}</span>}
                    </p>
                  </div>
                  {canWrite && (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-11 rounded-full border-copper/35 bg-card px-4 font-extrabold shadow-sm transition hover:-translate-y-0.5 hover:border-copper hover:bg-copper/10 focus-visible:ring-2 focus-visible:ring-copper"
                        onClick={() => void toggleStatus()}
                      >
                        {thread.conversation.status === "open" ? (
                          <LockKeyhole aria-hidden />
                        ) : (
                          <LockKeyholeOpen aria-hidden />
                        )}
                        <span className="hidden xl:inline">
                          {thread.conversation.status === "open"
                            ? copy("closeConversation")
                            : copy("reopenConversation")}
                        </span>
                        <span className="sr-only xl:hidden">
                          {thread.conversation.status === "open"
                            ? copy("closeConversation")
                            : copy("reopenConversation")}
                        </span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className={`${btnDanger} rounded-full`}
                        aria-label={`${copy("deleteConversation")}: ${selectedName}`}
                        title={copy("deleteConversation")}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  )}
                </header>
                <SupportChatThread
                  messages={messages}
                  ownRole="staff"
                  onSend={handleSend}
                  sending={sendMutation.isPending}
                  sendError={sendError}
                  hasOlder={olderHasMore ?? thread.hasMore}
                  onLoadOlder={() => void loadOlder()}
                  loadingOlder={loadingOlder}
                  placeholder={copy("replyPlaceholder")}
                  readOnly={!canWrite}
                  customerName={selectedName}
                />
              </>
            )}
          </section>
        </div>
      )}
      {confirmDelete && (
        <ConfirmDialog
          message={copy("confirmDeleteConversation")}
          confirmLabel={copy("deleteConversation")}
          busy={deleting}
          onConfirm={() => void deleteConversation()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
      <Toast message={msg} />
    </div>
  );
}
