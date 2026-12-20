import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState, type CSSProperties } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  Inbox,
  Mail,
  Phone,
  RotateCcw,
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
import { formatDateTime, formatNumber } from "@/lib/locales";
import {
  apiDeleteContactMessage,
  apiListAllContactMessages,
  apiSetContactMessageStatus,
} from "@/lib/api/contracts";
import { showSaveErrorToast } from "@/lib/save-errors";
import { useStaffRole } from "@/lib/backend/roles";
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
  const { lang } = useI18n();
  const qc = useQueryClient();
  const { msg, show } = useToast();
  const [filter, setFilter] = useState<Status | "">("new");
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
  const list = useMemo(
    () => (q.data ?? []).filter((m) => !filter || m.status === filter),
    [q.data, filter],
  );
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
    setOpen(open === id ? null : id);
    if (canWrite && status === "new") void setStatus(id, "read");
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5">
      <div className="relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-card p-5 shadow-[0_22px_60px_-34px_rgba(0,0,0,0.65)] sm:p-7">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-copper/20 via-transparent to-secondary/60"
        />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-primary-foreground shadow-lg">
              <Inbox size={26} aria-hidden />
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-copper">
                Siwa Palace
              </p>
              <h1 className="mt-1 font-display text-3xl font-semibold">{o("messages")}</h1>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(["new", "read", "archived"] as const).map((status) => (
                  <span
                    key={status}
                    style={statusChipStyle[status]}
                    className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                  >
                    {o(`msg_${status}`)} · {formatNumber(lang, counts[status] ?? 0)}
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
        </div>
      </div>
      <div
        className="flex flex-wrap gap-1.5 rounded-full border border-border/80 bg-secondary/50 p-1.5 shadow-inner"
        role="group"
      >
        {(["new", "read", "archived", ""] as const).map((status) => {
          const active = filter === status;
          return (
            <button
              key={status || "all"}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(status)}
              style={
                active
                  ? {
                      backgroundColor: "#111827",
                      color: "#f8fafc",
                      boxShadow: "0 10px 24px -12px rgba(0,0,0,0.7)",
                    }
                  : undefined
              }
              className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-sm font-bold transition hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active ? "" : "text-foreground hover:bg-card"
              }`}
            >
              {status ? o(`msg_${status}`) : o("all")}
              {status && (
                <span
                  style={
                    active
                      ? { backgroundColor: "#f59e0b", color: "#111827" }
                      : statusChipStyle[status]
                  }
                  className="rounded-full border px-2 py-0.5 text-xs font-extrabold tabular-nums"
                >
                  {formatNumber(lang, counts[status] ?? 0)}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {q.isLoading && <AdminDataGate state="loading" />}
      {q.isError && <AdminDataGate state="error" onRetry={() => q.refetch()} error={q.error} />}
      {q.isSuccess && list.length === 0 && (
        <div className="rounded-[1.75rem] border border-dashed border-border bg-card/60 p-10 text-center shadow-sm">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-secondary to-card text-copper shadow">
            <Inbox size={26} aria-hidden />
          </span>
          <p className="mt-4 text-sm font-medium text-muted-foreground">{o("noMessages")}</p>
        </div>
      )}
      <ul className="space-y-3">
        {list.map((m) => (
          <li
            key={m.id}
            className={`overflow-hidden rounded-[1.5rem] border bg-card shadow-[0_18px_45px_-30px_rgba(0,0,0,0.65)] transition hover:-translate-y-px hover:shadow-[0_24px_55px_-30px_rgba(0,0,0,0.7)] ${
              m.status === "new" ? "border-amber-500/60" : "border-border/80"
            }`}
          >
            <button
              type="button"
              className="flex w-full flex-wrap items-center gap-3 p-4 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-5"
              aria-expanded={open === m.id}
              onClick={() => expand(m.id, m.status)}
            >
              <span
                aria-hidden
                className="grid size-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-primary to-copper text-base font-extrabold text-primary-foreground shadow"
              >
                {(m.name || m.email || "?").trim().charAt(0)}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`block truncate text-[15px] ${m.status === "new" ? "font-extrabold" : "font-semibold"}`}
                >
                  {o("messageSubject")}: <bdi dir="auto">{m.subject}</bdi>
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  <bdi dir="auto">{m.name}</bdi> · <bdi dir="ltr">{m.email}</bdi>
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1.5">
                <span
                  style={statusChipStyle[m.status as Status]}
                  className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold"
                >
                  {m.status === "new" && (
                    <span aria-hidden className="size-1.5 rounded-full bg-current" />
                  )}
                  {o(`msg_${m.status as Status}`)}
                </span>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {formatDateTime(lang, m.created_at)}
                </span>
              </span>
              <ChevronDown
                aria-hidden
                size={18}
                className={`shrink-0 text-copper transition-transform ${open === m.id ? "rotate-180" : ""}`}
              />
            </button>
            {open === m.id && (
              <div className="border-t border-border/70 bg-secondary/30 p-4 sm:p-5">
                <p
                  className="whitespace-pre-wrap rounded-2xl border border-border/70 bg-card p-4 text-sm leading-7 shadow-sm"
                  dir="auto"
                >
                  {m.message}
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button asChild className="min-h-11 rounded-full px-5 font-bold shadow">
                    <a
                      href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent((lang === "ar" ? "رد: " : "Re: ") + m.subject)}`}
                    >
                      <Mail />
                      {o("reply")}
                    </a>
                  </Button>
                  {m.phone && (
                    <Button
                      asChild
                      variant="outline"
                      className="min-h-11 rounded-full px-5 font-bold"
                    >
                      <a href={`tel:${m.phone.replace(/[^+\d]/g, "")}`}>
                        <Phone />
                        {m.phone}
                      </a>
                    </Button>
                  )}
                  {canWrite && (
                    <>
                      {m.status !== "archived" ? (
                        <Button
                          variant="ghost"
                          className={`${btnOutline} min-h-11 rounded-full px-4 font-bold`}
                          onClick={() => void setStatus(m.id, "archived")}
                        >
                          <Archive aria-hidden size={16} /> {o("archive")}
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          className={`${btnOutline} min-h-11 rounded-full px-4 font-bold`}
                          onClick={() => void setStatus(m.id, "read")}
                        >
                          <ArchiveRestore aria-hidden size={16} /> {o("restore")}
                        </Button>
                      )}
                      {m.status === "read" && (
                        <Button
                          variant="ghost"
                          className={`${btnOutline} min-h-11 rounded-full px-4 font-bold`}
                          onClick={() => void setStatus(m.id, "new")}
                        >
                          <RotateCcw aria-hidden size={16} /> {o("msg_new")}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className={`${btnDanger} min-h-11 rounded-full px-4 font-bold`}
                        onClick={() => setConfirmDelete(m.id)}
                      >
                        <Trash2 aria-hidden size={16} /> {o("remove")}
                      </Button>
                    </>
                  )}
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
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
