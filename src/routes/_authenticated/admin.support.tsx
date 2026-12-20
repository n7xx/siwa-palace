import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Trash2 } from "lucide-react";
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

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-3xl font-semibold">{copy("inbox")}</h1>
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
      <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={copy("inbox")}>
        {(["open", "closed", ""] as const).map((status) => (
          <Button
            key={status || "all"}
            type="button"
            aria-pressed={filter === status}
            variant={filter === status ? "default" : "outline"}
            size="sm"
            onClick={() => setFilter(status)}
          >
            {status === "open"
              ? copy("openStatus")
              : status === "closed"
                ? copy("closedStatus")
                : copy("all")}
          </Button>
        ))}
      </div>

      {listQuery.isLoading && <AdminDataGate state="loading" />}
      {listQuery.isError && (
        <AdminDataGate
          state="error"
          onRetry={() => void listQuery.refetch()}
          error={listQuery.error}
        />
      )}
      {listQuery.isSuccess && conversations.length === 0 && (
        <p className="mt-8 rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          {copy("noConversations")}
        </p>
      )}

      {conversations.length > 0 && (
        <div className="mt-4 grid overflow-hidden rounded-md border border-border bg-card lg:grid-cols-[340px_minmax(0,1fr)]">
          <ul
            className={`max-h-[70dvh] divide-y divide-border overflow-y-auto overscroll-contain lg:border-e lg:border-border ${
              selectedId ? "hidden lg:block" : ""
            }`}
            aria-label={copy("inbox")}
          >
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <button
                  type="button"
                  aria-current={selectedId === conversation.id}
                  className={`block w-full px-4 py-3 text-start transition-colors hover:bg-secondary/60 ${
                    selectedId === conversation.id ? "bg-secondary" : ""
                  }`}
                  onClick={() => setSelectedId(conversation.id)}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span
                      className={`min-w-0 truncate text-sm ${
                        conversation.unreadCount > 0 ? "font-semibold" : "font-medium"
                      }`}
                    >
                      {conversation.customerName || conversation.customerEmail}
                    </span>
                    {conversation.unreadCount > 0 && (
                      <span
                        aria-label={`${conversation.unreadCount} ${copy("unread")}`}
                        className="grid min-h-5 min-w-5 shrink-0 place-items-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground"
                      >
                        {conversation.unreadCount > 99 ? "99+" : conversation.unreadCount}
                      </span>
                    )}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                    {conversation.customerEmail} ·{" "}
                    {conversation.status === "open" ? copy("openStatus") : copy("closedStatus")}
                  </span>
                  <span className="mt-1 block truncate text-sm text-muted-foreground">
                    {conversation.lastMessageBody}
                  </span>
                  {conversation.lastMessageAt && (
                    <time
                      dateTime={conversation.lastMessageAt}
                      className="mt-0.5 block text-[11px] text-muted-foreground"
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
                </button>
              </li>
            ))}
            {(listQuery.data?.total ?? 0) > conversations.length && (
              <li className="p-3 text-center">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={loadingMore}
                  onClick={() => void loadMoreConversations()}
                >
                  {copy("loadOlder")}
                </Button>
              </li>
            )}
          </ul>

          <section
            className={`min-h-[480px] flex-col lg:flex ${selectedId ? "flex" : "hidden lg:flex"}`}
            aria-label={copy("title")}
          >
            {!selectedId ? (
              <p className="grid flex-1 place-items-center p-8 text-center text-sm text-muted-foreground">
                {copy("selectConversation")}
              </p>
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
                <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border px-4 py-3">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="lg:hidden"
                    aria-label={copy("back")}
                    onClick={() => setSelectedId(null)}
                  >
                    <ArrowLeft aria-hidden className="rtl:rotate-180" />
                    {copy("back")}
                  </Button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">
                      {thread.conversation.customerName ||
                        selectedSummary?.customerName ||
                        thread.conversation.customerEmail ||
                        selectedSummary?.customerEmail}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {thread.conversation.customerEmail ?? selectedSummary?.customerEmail} ·{" "}
                      {thread.conversation.status === "open"
                        ? copy("openStatus")
                        : copy("closedStatus")}
                    </p>
                  </div>
                  {canWrite && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => void toggleStatus()}
                      >
                        {thread.conversation.status === "open"
                          ? copy("closeConversation")
                          : copy("reopenConversation")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className={btnDanger}
                        aria-label={`${copy("deleteConversation")}: ${
                          thread.conversation.customerName ||
                          selectedSummary?.customerName ||
                          thread.conversation.customerEmail ||
                          selectedSummary?.customerEmail ||
                          copy("customer")
                        }`}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 aria-hidden />
                        {copy("deleteConversation")}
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
