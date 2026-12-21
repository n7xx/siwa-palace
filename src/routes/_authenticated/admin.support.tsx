import { brandImageMetadata } from "@/lib/social-metadata";
import { InboxTabs } from "@/components/admin/InboxTabs";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CalendarDays,
  Clock,
  Hash,
  Inbox,
  LockKeyhole,
  LockKeyholeOpen,
  Mail,
  MessageCircle,
  MessagesSquare,
  Reply,
  Search,
  Trash2,
  User,
  X,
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
import { formatDateTime, formatNumber } from "@/lib/locales";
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
  const selectedNationality =
    thread?.conversation?.customerNationality ?? selectedSummary?.customerNationality ?? "";

  // Local labels follow the support copy rule: Arabic authored, every
  // other dashboard language falls back to English so nothing is blank.
  const label = (arabic: string, english: string) => (lang === "ar" ? arabic : english);
  const totalInFilter = listQuery.data?.total ?? conversations.length;
  const openLoaded = conversations.filter((c) => c.status === "open").length;
  const closedLoaded = conversations.length - openLoaded;
  const latestActivity = conversations.reduce<string | null>(
    (latest, c) =>
      c.lastMessageAt && (!latest || c.lastMessageAt > latest) ? c.lastMessageAt : latest,
    null,
  );
  const customerMessageCount = messages.filter((m) => m.senderRole === "customer").length;
  const staffMessageCount = messages.length - customerMessageCount;
  const contextConversation = thread?.conversation ?? selectedSummary;
  const formatStamp = (value?: string | null) =>
    value
      ? formatDateTime(lang, value, {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "numeric",
          minute: "2-digit",
          timeZone: "Africa/Cairo",
        })
      : label("مش متاح", "Not available");
  const statusPill = (status: SupportConversationStatus) => (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
        status === "open"
          ? "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200"
          : "bg-secondary text-secondary-foreground"
      }`}
    >
      {status === "open" ? (
        <LockKeyholeOpen aria-hidden className="size-3.5" />
      ) : (
        <LockKeyhole aria-hidden className="size-3.5" />
      )}
      {status === "open" ? copy("openStatus") : copy("closedStatus")}
    </span>
  );
  const contextFields = contextConversation
    ? [
        {
          icon: Mail,
          name: label("الإيميل", "Email"),
          value: selectedEmail || label("مش متاح", "Not available"),
          dir: "ltr" as const,
        },
        {
          icon: CalendarDays,
          name: label("بدأت المحادثة", "Conversation started"),
          value: formatStamp(contextConversation.createdAt),
          dir: undefined,
        },
        {
          icon: Clock,
          name: label("آخر نشاط", "Last activity"),
          value: formatStamp(contextConversation.lastMessageAt ?? contextConversation.updatedAt),
          dir: undefined,
        },
        {
          icon: Hash,
          name: label("رقم المحادثة", "Conversation ID"),
          value: contextConversation.id,
          dir: "ltr" as const,
        },
      ]
    : [];
  // One real-data context body, shown as the third desktop zone and as a
  // collapsed panel on smaller screens. No presence or invented facts:
  // every value comes from the conversation, thread, or loaded list.
  const contextBody = contextConversation ? (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-14 shrink-0 place-items-center rounded-[1.15rem] text-base font-extrabold text-white shadow-[0_16px_34px_-18px_rgba(0,0,0,0.85)] ring-2 ring-card"
          style={{ backgroundColor: avatarColor(selectedName) }}
        >
          {initials(selectedName)}
        </span>
        <div className="min-w-0">
          <p dir="auto" className="truncate text-base font-extrabold text-foreground">
            {selectedName}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-1.5">
            {statusPill(contextConversation.status)}
            <span className="text-[11px] font-semibold text-muted-foreground">
              {label("حالة المحادثة", "Conversation status")}
            </span>
          </p>
        </div>
      </div>
      <dl className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-background/70">
        {contextFields.map((field) => (
          <div key={field.name} className="flex items-start gap-3 px-3.5 py-3">
            <field.icon aria-hidden className="mt-0.5 size-4 shrink-0 text-copper" />
            <div className="min-w-0">
              <dt className="text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
                {field.name}
              </dt>
              <dd
                dir={field.dir}
                title={field.value}
                className="mt-0.5 break-all text-sm font-semibold text-foreground"
              >
                {field.value}
              </dd>
            </div>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-border bg-background/70 px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
            <MessageCircle aria-hidden className="size-3.5 text-copper" />
            {label("رسائل العميل", "Customer messages")}
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-foreground">
            {formatNumber(lang, customerMessageCount)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-background/70 px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
            <Reply aria-hidden className="size-3.5 text-copper" />
            {label("ردود الفريق", "Team replies")}
          </p>
          <p className="mt-1 text-2xl font-extrabold tabular-nums text-foreground">
            {formatNumber(lang, staffMessageCount)}
          </p>
        </div>
      </div>
      <p className="text-xs font-medium leading-5 text-muted-foreground">
        {label(
          "الأعداد دي من الرسائل المحملة في الثريد المفتوح دلوقتي.",
          "These counts cover the messages loaded in the open thread.",
        )}
        {selectedSummary && (
          <>
            {" "}
            {label("آخر رسالة من", "Last message from")}{" "}
            {selectedSummary.lastMessageSenderRole === "staff"
              ? copy("team")
              : selectedSummary.lastMessageSenderRole === "customer"
                ? selectedName
                : label("مش متاح", "not available")}
            .
          </>
        )}
      </p>
    </div>
  ) : (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        {[
          { name: copy("conversations"), value: totalInFilter },
          { name: copy("unread"), value: totalUnread },
          { name: copy("openStatus"), value: openLoaded },
          { name: copy("closedStatus"), value: closedLoaded },
        ].map((stat) => (
          <div
            key={stat.name}
            className="rounded-2xl border border-border bg-background/70 px-3.5 py-3"
          >
            <p className="truncate text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
              {stat.name}
            </p>
            <p className="mt-1 text-2xl font-extrabold tabular-nums text-foreground">
              {formatNumber(lang, stat.value)}
            </p>
          </div>
        ))}
      </div>
      <dl className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border bg-background/70">
        <div className="flex items-start gap-3 px-3.5 py-3">
          <Clock aria-hidden className="mt-0.5 size-4 shrink-0 text-copper" />
          <div className="min-w-0">
            <dt className="text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
              {label("آخر نشاط في القائمة", "Latest list activity")}
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-foreground">
              {formatStamp(latestActivity)}
            </dd>
          </div>
        </div>
        <div className="flex items-start gap-3 px-3.5 py-3">
          <Inbox aria-hidden className="mt-0.5 size-4 shrink-0 text-copper" />
          <div className="min-w-0">
            <dt className="text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">
              {label("المحمل في العرض الحالي", "Loaded in this view")}
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-foreground">
              {formatNumber(lang, conversations.length)} / {formatNumber(lang, totalInFilter)}
            </dd>
          </div>
        </div>
      </dl>
      <p className="text-xs font-medium leading-5 text-muted-foreground">
        {label(
          "أعداد المفتوحة والمقفولة من المحادثات المحملة في الفلتر الحالي، واختار محادثة عشان تشوف بيانات عميلها هنا.",
          "Open and closed counts cover the conversations loaded in the current filter. Select a conversation to see its customer details here.",
        )}
      </p>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-[1500px]">
      <InboxTabs active="support" />
      <div
        data-support-premium="true"
        data-support-command-header="true"
        className="relative flex flex-wrap items-center justify-between gap-x-4 gap-y-3 overflow-hidden rounded-[1.4rem] border border-copper/25 bg-gradient-to-br from-copper/15 via-card to-background/80 px-4 py-3 shadow-[0_20px_55px_-38px_rgba(0,0,0,0.85)] sm:px-5"
      >
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-copper via-amber-400 to-primary rtl:bg-gradient-to-l"
        />
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-copper/25 bg-gradient-to-br from-copper/25 via-secondary to-background text-copper shadow-inner">
            <MessagesSquare aria-hidden className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-extrabold tracking-tight sm:text-2xl">
              {copy("inbox")}
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/90 px-2.5 py-1 font-extrabold text-foreground shadow-sm">
                <Inbox aria-hidden className="size-3.5 text-copper" />
                {formatNumber(lang, totalInFilter)} {copy("conversations")}
              </span>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-1 font-extrabold shadow-sm ${
                  totalUnread > 0
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card/90 text-muted-foreground"
                }`}
              >
                {formatNumber(lang, totalUnread)} {copy("unread")}
              </span>
              {search.trim() && (
                <span className="inline-flex items-center rounded-full border border-copper/35 bg-copper/10 px-2.5 py-1 font-extrabold text-foreground">
                  {label("نتائج البحث", "Search results")}:{" "}
                  {formatNumber(lang, visibleConversations.length)}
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
        <div
          data-support-workspace="three-zone"
          className="mt-3 grid h-[calc(100dvh-13rem)] min-h-[540px] overflow-hidden rounded-[1.5rem] border border-copper/25 bg-card shadow-[0_30px_90px_-48px_rgba(0,0,0,0.9)] ring-1 ring-foreground/5 lg:grid-cols-[340px_minmax(0,1fr)] xl:grid-cols-[360px_minmax(0,1fr)_300px] 2xl:grid-cols-[380px_minmax(0,1fr)_320px]"
        >
          <aside
            className={`min-h-0 flex-col border-border bg-card lg:flex lg:border-e ${
              selectedId ? "hidden lg:flex" : "flex"
            }`}
            aria-label={copy("conversations")}
          >
            <div className="shrink-0 space-y-3 border-b border-copper/20 bg-gradient-to-b from-copper/10 via-card to-card px-4 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
                  <Inbox aria-hidden className="size-4 text-copper" />
                  {copy("conversations")}
                </h2>
                <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-extrabold tabular-nums text-secondary-foreground">
                  {formatNumber(lang, visibleConversations.length)} /{" "}
                  {formatNumber(lang, totalInFilter)}
                </span>
              </div>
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
                  className="h-11 w-full rounded-2xl border border-border bg-background/90 ps-11 pe-11 text-sm font-semibold text-foreground shadow-inner outline-none transition placeholder:font-medium placeholder:text-muted-foreground hover:border-copper/45 focus:border-copper focus:ring-2 focus:ring-copper/35"
                />
                {search && (
                  <button
                    type="button"
                    aria-label={label("امسح البحث", "Clear search")}
                    title={label("امسح البحث", "Clear search")}
                    className="absolute end-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper"
                    onClick={() => setSearch("")}
                  >
                    <X aria-hidden className="size-4" />
                  </button>
                )}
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
                    className={`flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-2 text-sm font-extrabold transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-1 focus-visible:ring-offset-background ${
                      filter === status
                        ? "bg-gradient-to-br from-primary to-primary/85 text-primary-foreground shadow-[0_12px_28px_-16px_rgba(0,0,0,0.85)]"
                        : "text-muted-foreground hover:bg-card hover:text-foreground hover:shadow-sm"
                    }`}
                    onClick={() => setFilter(status)}
                  >
                    {status === "open" ? (
                      <LockKeyholeOpen aria-hidden className="size-4 shrink-0" />
                    ) : status === "closed" ? (
                      <LockKeyhole aria-hidden className="size-4 shrink-0" />
                    ) : (
                      <MessagesSquare aria-hidden className="size-4 shrink-0" />
                    )}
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
                    <p className="mt-3 text-sm font-semibold text-foreground">
                      {search.trim() ? copy("noSearchResults") : copy("noConversations")}
                    </p>
                    {search.trim() && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-4 min-h-10 rounded-full border-copper/40 px-4 font-extrabold hover:bg-copper/10 focus-visible:ring-2 focus-visible:ring-copper"
                        onClick={() => setSearch("")}
                      >
                        {label("امسح البحث", "Clear search")}
                      </Button>
                    )}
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
                      aria-label={`${name}, ${
                        conversation.status === "open" ? copy("openStatus") : copy("closedStatus")
                      }${unread ? `, ${conversation.unreadCount} ${copy("unread")}` : ""}`}
                      data-support-conversation-selected={selected || undefined}
                      className={`group relative flex w-full items-start gap-3 overflow-hidden rounded-[1.25rem] border px-3.5 py-3.5 text-start transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper focus-visible:ring-offset-2 focus-visible:ring-offset-card ${
                        selected
                          ? "border-copper/55 bg-gradient-to-br from-copper/20 via-secondary to-card text-secondary-foreground shadow-[0_18px_42px_-26px_rgba(0,0,0,0.9)] ring-1 ring-copper/30"
                          : unread
                            ? "border-primary/25 bg-primary/5 hover:border-copper/45 hover:bg-secondary/70 hover:shadow-md"
                            : "border-transparent hover:border-border hover:bg-secondary/60 hover:shadow-md"
                      }`}
                      onClick={() => setSelectedId(conversation.id)}
                    >
                      <span
                        aria-hidden
                        className={`absolute inset-y-3 start-0 w-1 rounded-full transition ${
                          selected
                            ? "bg-copper"
                            : unread
                              ? "bg-primary"
                              : "bg-transparent group-hover:bg-copper/50"
                        }`}
                      />
                      <span
                        aria-hidden
                        className="grid size-12 shrink-0 place-items-center rounded-2xl text-sm font-extrabold text-white shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)] ring-2 ring-card transition group-hover:scale-[1.03]"
                        style={{ backgroundColor: avatarColor(name) }}
                      >
                        {initials(name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span
                            dir="auto"
                            className={`min-w-0 flex-1 truncate text-[15px] text-foreground ${
                              unread || selected ? "font-extrabold" : "font-semibold"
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
                        <span className="mt-1.5 flex min-w-0 items-center gap-2">
                          {statusPill(conversation.status)}
                          <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">
                            {conversation.customerEmail}
                          </span>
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
                  <p className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-xs font-extrabold">
                    <span className="rounded-full border border-border bg-card px-3 py-1.5 text-foreground shadow-sm">
                      {formatNumber(lang, totalInFilter)} {copy("conversations")}
                    </span>
                    <span
                      className={`rounded-full px-3 py-1.5 shadow-sm ${
                        totalUnread > 0
                          ? "bg-primary text-primary-foreground"
                          : "border border-border bg-card text-muted-foreground"
                      }`}
                    >
                      {formatNumber(lang, totalUnread)} {copy("unread")}
                    </span>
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
                <header className="flex shrink-0 items-center gap-3 border-b border-copper/20 bg-gradient-to-r from-copper/10 via-card to-card px-3 py-3 shadow-[0_12px_34px_-28px_rgba(0,0,0,0.85)] rtl:bg-gradient-to-l sm:px-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="min-h-11 min-w-11 shrink-0 rounded-full hover:bg-secondary focus-visible:ring-2 focus-visible:ring-copper lg:hidden"
                    aria-label={copy("back")}
                    title={copy("back")}
                    onClick={() => setSelectedId(null)}
                  >
                    <ArrowLeft aria-hidden className="rtl:rotate-180" />
                  </Button>
                  <span
                    aria-hidden
                    className="grid size-12 shrink-0 place-items-center rounded-2xl text-sm font-extrabold text-white shadow-[0_14px_30px_-16px_rgba(0,0,0,0.85)] ring-2 ring-card"
                    style={{ backgroundColor: avatarColor(selectedName) }}
                  >
                    {initials(selectedName)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p dir="auto" className="truncate text-[15px] font-extrabold text-foreground">
                      {selectedName}
                    </p>
                    <p className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                      {statusPill(thread.conversation.status)}
                      {selectedEmail && (
                        <span dir="ltr" className="min-w-0 truncate font-medium">
                          {selectedEmail}
                        </span>
                      )}
                      {selectedNationality && (
                        <span className="min-w-0 truncate font-medium">
                          {lang === "ar" ? "الجنسية" : "Nationality"}: {selectedNationality}
                        </span>
                      )}
                      <span className="hidden shrink-0 items-center gap-1 font-medium md:inline-flex">
                        <Clock aria-hidden className="size-3.5" />
                        {formatStamp(
                          thread.conversation.lastMessageAt ?? thread.conversation.updatedAt,
                        )}
                      </span>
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
                        className={`${btnDanger} min-h-11 min-w-11 rounded-full focus-visible:ring-2 focus-visible:ring-destructive`}
                        aria-label={`${copy("deleteConversation")}: ${selectedName}`}
                        title={copy("deleteConversation")}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    </div>
                  )}
                </header>
                <details
                  data-support-context-collapsed="true"
                  className="group shrink-0 border-b border-copper/20 bg-gradient-to-b from-copper/5 via-card to-card xl:hidden"
                >
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 py-2 text-sm font-extrabold text-foreground transition hover:bg-secondary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-copper [&::-webkit-details-marker]:hidden">
                    <User aria-hidden className="size-4 shrink-0 text-copper" />
                    {label("بيانات العميل", "Customer details")}
                    <span
                      dir="auto"
                      className="min-w-0 flex-1 truncate font-semibold text-muted-foreground"
                    >
                      {selectedName}
                    </span>
                    <span
                      aria-hidden
                      className="shrink-0 text-xs font-extrabold text-copper transition group-open:rotate-180"
                    >
                      ▾
                    </span>
                  </summary>
                  <div className="max-h-[42dvh] overflow-y-auto overscroll-contain px-4 pb-4 pt-1">
                    {contextBody}
                  </div>
                </details>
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

          <aside
            data-support-context-zone="true"
            className="hidden min-h-0 flex-col border-s border-copper/20 bg-gradient-to-b from-copper/10 via-card to-background/70 xl:flex"
            aria-label={
              contextConversation
                ? label("بيانات العميل", "Customer details")
                : label("ملخص قائمة الدعم", "Support queue summary")
            }
          >
            <div className="flex shrink-0 items-center gap-2 border-b border-copper/20 px-4 py-3.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-copper/25 bg-copper/10 text-copper">
                {contextConversation ? (
                  <User aria-hidden className="size-4" />
                ) : (
                  <Inbox aria-hidden className="size-4" />
                )}
              </span>
              <h2 className="min-w-0 truncate text-sm font-extrabold text-foreground">
                {contextConversation
                  ? label("بيانات العميل", "Customer details")
                  : label("ملخص قائمة الدعم", "Support queue summary")}
              </h2>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              {contextBody}
            </div>
          </aside>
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
