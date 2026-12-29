import { brandImageMetadata } from "@/lib/social-metadata";
import { InboxTabs } from "@/components/admin/InboxTabs";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  Inbox,
  Mail,
  MessageSquare,
  Phone,
  RotateCcw,
  Search,
  Send,
  UserCheck,
  UserX,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminDataGate,
  ConfirmDialog,
  btnOutline,
  btnDanger,
  useToast,
  Toast,
} from "@/components/admin/AdminUI";
import { useOpsCopy } from "@/lib/ops-copy";
import { useI18n } from "@/lib/i18n";
import type { SiteLang } from "@/lib/locales";
import { formatDateTime, formatNumber } from "@/lib/locales";
import {
  apiDeleteContactMessage,
  apiListAllContactMessages,
  apiReplyContactMessage,
  apiSetContactMessageStatus,
  type ApiContactMessage,
} from "@/lib/api/contracts";
import { showSaveErrorToast } from "@/lib/save-errors";
import { useStaffRole } from "@/lib/backend/roles";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { inExportRange } from "@/lib/admin-export";

export const Route = createFileRoute("/_authenticated/admin/messages")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Messages — Siwa Palace owner workspace" },
      { name: "description", content: "Contact form messages sent to the Siwa Palace team." },
      { property: "og:title", content: "Messages — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Contact form messages sent to the Siwa Palace team.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MessagesPage,
});

type Status = "new" | "read" | "archived";

// Inline chip colours: admin CSS utilities for one-off hues have failed
// to appear live before, so status colours are explicit styles.
const statusChipStyle: Record<Status, CSSProperties> = {
  new: { backgroundColor: "#fef3c7", borderColor: "#f59e0b", color: "#92400e" },
  read: { backgroundColor: "#dcfce7", borderColor: "#16a34a", color: "#14532d" },
  archived: { backgroundColor: "#e5e7eb", borderColor: "#9ca3af", color: "#374151" },
};

function MessagesPage() {
  const { canWrite } = useStaffRole();
  const o = useOpsCopy();
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const qc = useQueryClient();
  const { msg, show } = useToast();
  const [filter, setFilter] = useState<Status | "">("new");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const q = useQuery({
    queryKey: ["contact-messages"],
    // Contact messages are an independent-backend surface: the legacy
    // Supabase branch was removed after list/status/delete were verified
    // against the Fastify API, so this page never loads the legacy client.
    queryFn: () => apiListAllContactMessages(),
  });
  const list = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase(lang);
    return (q.data ?? []).filter(
      (m) =>
        (!filter || m.status === filter) &&
        (!needle ||
          [m.name, m.email, m.phone, m.subject, m.message, ...m.replies.map((r) => r.body)]
            .join(" ")
            .toLocaleLowerCase(lang)
            .includes(needle)),
    );
  }, [q.data, filter, query, lang]);
  const selected = list.find((m) => m.id === open) ?? list[0] ?? null;
  const counts = useMemo(
    () =>
      Object.fromEntries(
        (["new", "read", "archived"] as const).map((s) => [
          s,
          (q.data ?? []).filter((m) => m.status === s).length,
        ]),
      ),
    [q.data],
  );
  const guarded = async (fn: () => Promise<void>, context: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      showSaveErrorToast(error, lang, { context, fieldPath: "status" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const setStatus = (id: string, status: Status) =>
    guarded(async () => {
      await apiSetContactMessageStatus(id, status);
      await qc.invalidateQueries({ queryKey: ["contact-messages"] });
      await qc.invalidateQueries({ queryKey: ["contact-messages-new-count"] });
    }, "message-status");
  const remove = (id: string) =>
    guarded(async () => {
      await apiDeleteContactMessage(id);
      setConfirmDelete(null);
      setOpen(null);
      await qc.invalidateQueries({ queryKey: ["contact-messages"] });
      await qc.invalidateQueries({ queryKey: ["contact-messages-new-count"] });
    }, "message-delete");
  const expand = (id: string, status: string) => {
    setOpen(id);
    if (canWrite && status === "new") void setStatus(id, "read");
  };

  return (
    <div
      data-deep-premium="messages"
      className="messages-compact-page mx-auto w-full max-w-[1320px] space-y-3"
    >
      <InboxTabs active="messages" />
      <header className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-[1.5rem] border border-copper/30 bg-gradient-to-br from-card via-card to-secondary/55 px-4 py-4 sm:px-5">
        <span
          aria-hidden
          className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-br from-copper/20 via-copper to-primary"
        />
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-foreground text-background">
            <Inbox size={19} aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.24em] text-copper">
              Siwa Palace
            </p>
            <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
              {o("messages")}
            </h1>
            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-muted-foreground">
              {(["new", "read", "archived"] as const).map((status) => (
                <span key={status} className="inline-flex items-center gap-2">
                  <span
                    aria-hidden
                    className="size-2 rounded-full"
                    style={{ backgroundColor: statusChipStyle[status].borderColor }}
                  />
                  {o(`msg_${status}`)}{" "}
                  <strong className="tabular-nums text-foreground">
                    {formatNumber(lang, counts[status] ?? 0)}
                  </strong>
                </span>
              ))}
            </div>
          </div>
        </div>
        <AdminExportButtons
          section="messages"
          title={o("messages")}
          filename="siwa-palace-messages"
          sheets={(range) => [
            {
              name: o("messages"),
              columns:
                lang === "ar"
                  ? ["التاريخ", "الحالة", "الاسم", "الإيميل", "الموبايل", "الموضوع", "الرسالة"]
                  : ["Date", "Status", "Name", "Email", "Phone", "Subject", "Message"],
              rows: list
                .filter((m) => inExportRange(m.created_at, range))
                .map((m) => [
                  m.created_at,
                  m.status,
                  m.name,
                  m.email,
                  m.phone,
                  m.subject,
                  m.message,
                ]),
            },
          ]}
        />
      </header>

      <div className="sticky top-3 z-20 flex flex-col gap-2 rounded-2xl border border-border bg-card/95 p-2 backdrop-blur lg:flex-row lg:items-center">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">{dc("search")}</span>
          <Search
            aria-hidden
            size={17}
            className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={lang === "ar" ? "ابحث في الرسائل بالاسم أو رقم الحجز" : dc("search")}
            className="h-10 w-full rounded-full border border-border bg-background ps-11 pe-4 text-sm font-semibold outline-none transition focus:border-copper focus:ring-2 focus:ring-copper/30"
          />
        </label>
        <div className="flex gap-1 overflow-x-auto" role="group" aria-label={o("messages")}>
          {(["new", "read", "archived", ""] as const).map((status) => {
            const active = filter === status;
            return (
              <button
                key={status || "all"}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setFilter(status);
                  setOpen(null);
                }}
                style={active ? { backgroundColor: "#111827", color: "#f8fafc" } : undefined}
                className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-extrabold transition hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper"
              >
                {status ? o(`msg_${status}`) : o("all")}
                {status && (
                  <span
                    style={
                      active
                        ? { backgroundColor: "#f59e0b", color: "#111827" }
                        : statusChipStyle[status]
                    }
                    className="rounded-full border px-2 py-0.5 text-xs tabular-nums"
                  >
                    {formatNumber(lang, counts[status] ?? 0)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {q.isLoading && <AdminDataGate state="loading" />}
      {q.isError && <AdminDataGate state="error" onRetry={() => q.refetch()} error={q.error} />}
      {q.isSuccess && (
        <div className="messages-workspace grid overflow-hidden rounded-[1.5rem] border border-border bg-card lg:grid-cols-[340px_minmax(0,1fr)]">
          <section
            aria-label={o("messages")}
            className="min-w-0 border-b border-border lg:border-b-0 lg:border-e"
          >
            {list.length === 0 ? (
              <div className="grid min-h-44 place-items-center p-6 text-center">
                <div>
                  <Inbox aria-hidden className="mx-auto text-copper" size={30} />
                  <p className="mt-3 text-sm font-semibold text-muted-foreground">
                    {query.trim()
                      ? lang === "ar"
                        ? `لا توجد نتائج لبحث «${query.trim()}»`
                        : o("noMessages")
                      : o("noMessages")}
                  </p>
                  {query.trim() && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      className="mt-3 min-h-11 rounded-full border border-border px-4 text-sm font-bold"
                    >
                      {lang === "ar" ? "امسح البحث" : "Clear search"}
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <ul className="max-h-[420px] divide-y divide-border/70 overflow-y-auto lg:max-h-[560px]">
                {list.map((m) => {
                  const active = selected?.id === m.id;
                  return (
                    <li key={m.id}>
                      <button
                        type="button"
                        aria-current={active}
                        onClick={() => expand(m.id, m.status)}
                        className={`relative flex w-full items-start gap-2.5 px-3.5 py-3 text-start transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-copper ${active ? "bg-copper/12" : "hover:bg-secondary/60"}`}
                      >
                        {active && (
                          <span
                            aria-hidden
                            className="absolute inset-y-3 start-0 w-1 rounded-full bg-copper"
                          />
                        )}
                        <span
                          aria-hidden
                          className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-foreground to-copper text-sm font-extrabold text-background"
                        >
                          {(m.name || m.email || "?").trim().charAt(0)}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline gap-2">
                            <span
                              dir="auto"
                              className={`min-w-0 flex-1 truncate text-[15px] ${m.status === "new" ? "font-extrabold" : "font-semibold"}`}
                            >
                              {m.name || m.email}
                            </span>
                            <time className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                              {formatDateTime(lang, m.created_at, {
                                day: "numeric",
                                month: "short",
                              })}
                            </time>
                          </span>
                          <span dir="auto" className="mt-0.5 block truncate text-sm font-bold">
                            <bdi dir="auto">{m.subject}</bdi>
                          </span>
                          <span
                            dir="auto"
                            className="mt-0.5 line-clamp-1 text-[13px] leading-5 text-muted-foreground"
                          >
                            {m.message}
                          </span>
                        </span>
                        {m.status === "new" && (
                          <span
                            aria-hidden
                            className="mt-2 size-2.5 shrink-0 rounded-full bg-amber-500 ring-4 ring-amber-500/15"
                          />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <article
            aria-label={selected?.subject}
            className="messages-detail min-w-0 bg-[radial-gradient(circle_at_top_right,hsl(var(--secondary)/0.5),transparent_42%)] p-4 sm:p-5"
          >
            {!selected ? (
              <div className="grid min-h-44 place-items-center text-center text-sm font-semibold text-muted-foreground">
                {list.length === 0 ? null : o("noMessages")}
              </div>
            ) : (
              <div className="mx-auto max-w-none">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    style={statusChipStyle[selected.status as Status]}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-extrabold"
                  >
                    {selected.status === "new" && (
                      <span aria-hidden className="size-1.5 rounded-full bg-current" />
                    )}
                    {o(`msg_${selected.status as Status}`)}
                  </span>
                  <time className="text-xs font-semibold tabular-nums text-muted-foreground">
                    {formatDateTime(lang, selected.created_at)}
                  </time>
                  {canWrite && (
                    <div className="ms-auto flex flex-wrap gap-1.5">
                      {selected.status !== "archived" ? (
                        <Button
                          variant="ghost"
                          className={`${btnOutline} min-h-10 rounded-full px-3.5 text-xs font-extrabold`}
                          onClick={() => void setStatus(selected.id, "archived")}
                        >
                          <Archive aria-hidden size={15} />
                          {o("archive")}
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          className={`${btnOutline} min-h-10 rounded-full px-3.5 text-xs font-extrabold`}
                          onClick={() => void setStatus(selected.id, "read")}
                        >
                          <ArchiveRestore aria-hidden size={15} />
                          {o("restore")}
                        </Button>
                      )}
                      {selected.status === "read" && (
                        <Button
                          variant="ghost"
                          className={`${btnOutline} min-h-10 rounded-full px-3.5 text-xs font-extrabold`}
                          onClick={() => void setStatus(selected.id, "new")}
                        >
                          <RotateCcw aria-hidden size={15} />
                          {o("msg_new")}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className={`${btnDanger} min-h-10 rounded-full px-3.5 text-xs font-extrabold`}
                        onClick={() => setConfirmDelete(selected.id)}
                      >
                        <Trash2 aria-hidden size={15} />
                        {o("remove")}
                      </Button>
                    </div>
                  )}
                </div>

                <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-background/45">
                  <div className="border-b border-border bg-gradient-to-br from-secondary/55 to-transparent px-4 py-3.5 sm:px-5">
                    <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-copper">
                      {o("messageSubject")}
                    </p>
                    <h2
                      dir="auto"
                      className="mt-1 text-xl font-extrabold leading-snug tracking-tight sm:text-2xl"
                    >
                      {selected.subject}
                    </h2>
                    <div className="mt-3 flex flex-wrap items-center gap-2.5">
                      <span
                        aria-hidden
                        className="grid size-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-primary to-copper text-base font-extrabold text-primary-foreground ring-2 ring-copper/20"
                      >
                        {(selected.name || selected.email || "?").trim().charAt(0)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p dir="auto" className="truncate text-sm font-extrabold">
                          {selected.name}
                        </p>
                        <p dir="ltr" className="truncate text-start text-xs text-muted-foreground">
                          {selected.email}
                          {selected.phone ? ` · ${selected.phone}` : ""}
                        </p>
                      </div>
                      {selected.phone && (
                        <Button
                          asChild
                          variant="outline"
                          className="min-h-10 rounded-full px-4 text-xs font-extrabold"
                        >
                          <a href={`tel:${selected.phone.replace(/[^+\d]/g, "")}`}>
                            <Phone />
                            {selected.phone}
                          </a>
                        </Button>
                      )}
                    </div>
                  </div>
                  <p
                    dir="auto"
                    className="min-h-24 whitespace-pre-wrap px-4 py-4 text-[15px] leading-7 text-foreground/90 sm:px-5"
                  >
                    {selected.message}
                  </p>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs font-bold">
                  <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-3">
                    {selected.account_linked ? (
                      <UserCheck aria-hidden size={15} />
                    ) : (
                      <UserX aria-hidden size={15} />
                    )}
                    {selected.account_linked
                      ? lang === "ar"
                        ? "عنده حساب، الرد هيظهر في شات حسابه ويتبعتله إيميل"
                        : "Has an account, reply appears in their account chat and by email"
                      : lang === "ar"
                        ? "مفيش حساب بالإيميل ده، الرد هيتبعت إيميل بس"
                        : "No account with this email, reply goes by email only"}
                  </span>
                  {selected.booking_reference && (
                    <span
                      dir="ltr"
                      className="inline-flex min-h-8 items-center rounded-full border border-copper/40 bg-copper/10 px-3 tabular-nums"
                    >
                      {selected.booking_reference}
                    </span>
                  )}
                  {selected.reply_count > 0 && (
                    <span className="inline-flex min-h-8 items-center rounded-full border border-emerald-600/40 bg-emerald-500/10 px-3">
                      {lang === "ar" ? "تم الرد" : "Replied"}
                      {selected.last_reply_at
                        ? ` · ${formatDateTime(lang, selected.last_reply_at)}`
                        : ""}
                    </span>
                  )}
                </div>
                <ConversationHistory message={selected} lang={lang} />
                {canWrite && (
                  <ContactReplyBox
                    key={selected.id}
                    message={selected}
                    lang={lang}
                    onSent={async (result) => {
                      show(
                        result.accountLinked
                          ? lang === "ar"
                            ? "اتبعت الرد في شات حسابه وعلى الإيميل"
                            : "Reply sent to their account chat and email"
                          : lang === "ar"
                            ? "اتبعت الرد على الإيميل"
                            : "Reply sent by email",
                      );
                      await qc.invalidateQueries({ queryKey: ["contact-messages"] });
                      await qc.invalidateQueries({ queryKey: ["contact-messages-new-count"] });
                      await qc.invalidateQueries({ queryKey: ["support-chat", "admin"] });
                    }}
                  />
                )}
              </div>
            )}
          </article>
        </div>
      )}
      {confirmDelete && (
        <ConfirmDialog
          message={o("confirmDelete")}
          busy={busy}
          onConfirm={() => void remove(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
      <Toast message={msg} />
    </div>
  );
}

/**
 * Full thread under the original message: the guest message first, then
 * every staff reply in chronological order with its exact text, sender,
 * date and time, and the channels it went through (account chat and
 * no-reply email). This is what "تم الرد" alone never showed.
 */
function ConversationHistory({ message, lang }: { message: ApiContactMessage; lang: SiteLang }) {
  const ar = lang === "ar";
  if (message.replies.length === 0) return null;
  const emailBadge = (status: string) => {
    if (status === "sent") return ar ? "إيميل اتبعت" : "Email sent";
    if (status === "failed") return ar ? "الإيميل فشل" : "Email failed";
    if (status === "skipped") return ar ? "الإيميل اتخطى" : "Email skipped";
    return ar ? "إيميل في الطريق" : "Email queued";
  };
  return (
    <section
      aria-label={ar ? "سجل المحادثة" : "Conversation history"}
      className="mt-3 rounded-2xl border border-border bg-background/45 p-3 sm:p-4"
    >
      <h3 className="flex items-center gap-2 text-sm font-extrabold">
        <MessageSquare aria-hidden size={16} className="text-copper" />
        {ar ? "سجل المحادثة" : "Conversation history"}
        <span className="text-xs font-bold tabular-nums text-muted-foreground">
          {formatNumber(lang, message.replies.length + 1)}
        </span>
      </h3>
      <ol className="mt-3 space-y-3">
        <li className="flex justify-start">
          <div className="max-w-[92%] rounded-2xl rounded-ss-md border border-border bg-card px-3.5 py-3 sm:max-w-[85%]">
            <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span dir="auto" className="text-[13px] font-extrabold">
                {message.name || message.email}
              </span>
              <time className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                {formatDateTime(lang, message.created_at)}
              </time>
            </p>
            <p
              dir="auto"
              className="mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-7 text-foreground/90"
            >
              {message.message}
            </p>
          </div>
        </li>
        {message.replies.map((reply) => (
          <li key={reply.id || reply.created_at} className="flex justify-end">
            <div className="max-w-[92%] rounded-2xl rounded-se-md border border-copper/40 bg-copper/10 px-3.5 py-3 sm:max-w-[85%]">
              <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span dir="auto" className="text-[13px] font-extrabold">
                  {reply.sender_name || (ar ? "فريق سيوه بالاس" : "Siwa Palace team")}
                </span>
                <time className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                  {formatDateTime(lang, reply.created_at)}
                </time>
              </p>
              <p
                dir="auto"
                className="mt-1.5 whitespace-pre-wrap break-words text-[15px] leading-7 text-foreground/95"
              >
                {reply.body}
              </p>
              <p className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-extrabold">
                {reply.account_linked && (
                  <span className="inline-flex min-h-6 items-center gap-1 rounded-full border border-emerald-600/40 bg-emerald-500/10 px-2">
                    <MessageSquare aria-hidden size={12} />
                    {ar ? "شات الحساب" : "Account chat"}
                  </span>
                )}
                <span className="inline-flex min-h-6 items-center gap-1 rounded-full border border-border bg-card px-2">
                  <Mail aria-hidden size={12} />
                  {emailBadge(reply.email_status)}
                </span>
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ContactReplyBox({
  message,
  lang,
  onSent,
}: {
  message: ApiContactMessage;
  lang: SiteLang;
  onSent: (result: { accountLinked: boolean }) => Promise<void>;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const requestId = useRef<string | null>(null);
  const ar = lang === "ar";
  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      requestId.current ??= crypto.randomUUID();
      const result = await apiReplyContactMessage(message.id, body, requestId.current);
      requestId.current = null;
      setText("");
      await onSent(result);
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "message-reply", fieldPath: "body" });
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="mt-3 rounded-2xl border border-copper/35 bg-card p-3 sm:p-4">
      <label htmlFor={`reply-${message.id}`} className="text-sm font-extrabold">
        {ar ? "اكتب ردك هنا" : "Write your reply"}
      </label>
      <p className="mt-1 text-xs font-semibold leading-5 text-muted-foreground">
        {message.account_linked
          ? ar
            ? "هيوصل في شات حسابه مع إشعار، ونفس النص هيتبعت من no-reply@siwapalace.com على إيميله."
            : "It will appear in their account chat with a notification, and the same text will be emailed from no-reply@siwapalace.com."
          : ar
            ? "هيتبعت من no-reply@siwapalace.com على إيميله، لأنه مفيش حساب مرتبط بالإيميل ده."
            : "It will be emailed from no-reply@siwapalace.com, as no account is linked to this email."}
      </p>
      <textarea
        id={`reply-${message.id}`}
        dir="auto"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={2000}
        rows={5}
        placeholder={ar ? "اكتب الرد..." : "Write the reply..."}
        className="mt-3 w-full resize-y rounded-xl border border-border bg-background px-3.5 py-3 text-[15px] leading-7 outline-none transition focus:border-copper focus:ring-2 focus:ring-copper/30"
      />
      <div className="mt-2.5 flex flex-wrap items-center gap-3">
        <Button
          type="button"
          disabled={!text.trim() || sending}
          onClick={() => void send()}
          className="min-h-11 rounded-full px-5 text-sm font-extrabold"
        >
          <Send aria-hidden size={16} className={ar ? "-scale-x-100" : undefined} />
          {sending
            ? ar
              ? "بيتبعت..."
              : "Sending..."
            : message.account_linked
              ? ar
                ? "ابعت في الشات والإيميل"
                : "Send to chat and email"
              : ar
                ? "ابعت بالإيميل"
                : "Send by email"}
        </Button>
        <span className="text-xs font-semibold tabular-nums text-muted-foreground">
          {formatNumber(lang, text.length)} / {formatNumber(lang, 2000)}
        </span>
      </div>
    </div>
  );
}
