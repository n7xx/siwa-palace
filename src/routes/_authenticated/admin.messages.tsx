import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AdminDataGate,
  ConfirmDialog,
  btnOutline,
  btnDanger,
  btnPrimary,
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
import { Badge, Initials, PageHeader, Segmented } from "@/components/admin/DashboardUI";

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
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <PageHeader
        title={o("messages")}
        actions={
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
        }
      />
      <div className="admin-card flex justify-center overflow-x-auto p-3 sm:p-4">
        <Segmented
          label={o("messages")}
          value={filter || "all"}
          onChange={(value) => setFilter(value === "all" ? "" : value)}
          options={
            [
              { value: "new", label: o("msg_new"), count: counts["new"] ?? 0, tone: "attention" },
              { value: "read", label: o("msg_read"), count: counts["read"] ?? 0 },
              { value: "archived", label: o("msg_archived"), count: counts["archived"] ?? 0 },
              { value: "all", label: o("all"), count: q.data?.length ?? 0 },
            ] as const
          }
        />
      </div>
      {q.isLoading && <AdminDataGate state="loading" />}
      {q.isError && <AdminDataGate state="error" onRetry={() => q.refetch()} error={q.error} />}
      {q.isSuccess && list.length === 0 && (
        <p className="rounded-[1.75rem] border border-dashed border-copper/30 bg-gradient-to-br from-copper/10 via-card to-background px-6 py-14 text-center text-sm font-bold text-muted-foreground shadow-inner">
          {o("noMessages")}
        </p>
      )}
      <ul className="space-y-3">
        {list.map((m) => (
          <li
            key={m.id}
            className="admin-card overflow-hidden p-4 transition duration-300 hover:-translate-y-0.5 hover:border-copper/45 sm:p-5"
          >
            <button
              type="button"
              className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl text-start outline-none transition focus-visible:ring-2 focus-visible:ring-copper"
              aria-expanded={open === m.id}
              onClick={() => expand(m.id, m.status)}
            >
              <span className="flex min-w-0 flex-1 items-center gap-3">
                <Initials name={m.name || m.email} />
                <span className="min-w-0">
                  <span
                    className={`block truncate text-base ${m.status === "new" ? "font-extrabold" : "font-bold"}`}
                  >
                    {o("messageSubject")}: <bdi dir="auto">{m.subject}</bdi>
                  </span>
                  <span className="mt-0.5 block truncate text-xs font-semibold text-muted-foreground">
                    {m.name} · {m.email}
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  {formatDateTime(lang, m.created_at)}
                </span>
                <Badge
                  tone={m.status === "new" ? "copper" : m.status === "read" ? "success" : "neutral"}
                  dot
                >
                  {o(`msg_${m.status as Status}`)}
                </Badge>
              </span>
            </button>
            {open === m.id && (
              <div className="mt-3">
                <p className="whitespace-pre-wrap rounded-[1.25rem] border border-border/80 bg-gradient-to-br from-background/80 to-secondary/40 px-4 py-3.5 text-sm font-medium leading-7 shadow-inner">
                  {m.message}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild variant="ghost" className={btnPrimary}>
                    <a
                      href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent((lang === "ar" ? "رد: " : "Re: ") + m.subject)}`}
                    >
                      <Mail />
                      {o("reply")}
                    </a>
                  </Button>
                  {m.phone && (
                    <Button asChild variant="ghost" className={btnOutline}>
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
                          className={btnOutline}
                          onClick={() => void setStatus(m.id, "archived")}
                        >
                          {o("archive")}
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          className={btnOutline}
                          onClick={() => void setStatus(m.id, "read")}
                        >
                          {o("restore")}
                        </Button>
                      )}
                      {m.status === "read" && (
                        <Button
                          variant="ghost"
                          className={btnOutline}
                          onClick={() => void setStatus(m.id, "new")}
                        >
                          {o("msg_new")}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        className={btnDanger}
                        onClick={() => setConfirmDelete(m.id)}
                      >
                        {o("remove")}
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
