import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail, Phone } from "lucide-react";
import { loadLegacySupabase } from "@/lib/backend/supabase-config";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, btnOutline, btnDanger, useToast, Toast } from "@/components/admin/AdminUI";
import { useOpsCopy } from "@/lib/ops-copy";
import { useI18n } from "@/lib/i18n";
import { independentApiEnabled } from "@/lib/api/config";
import {
  apiDeleteContactMessage,
  apiListAllContactMessages,
  apiSetContactMessageStatus,
} from "@/lib/api/contracts";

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
  const o = useOpsCopy();
  const { lang } = useI18n();
  const qc = useQueryClient();
  const { msg, show } = useToast();
  const [filter, setFilter] = useState<Status | "">("new");
  const [open, setOpen] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["contact-messages"],
    queryFn: async () => {
      if (independentApiEnabled()) return apiListAllContactMessages();
      const res = await (
        await loadLegacySupabase()
      )
        .from("contact_messages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(500);
      if (res.error) throw res.error;
      return res.data;
    },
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
  const setStatus = async (id: string, status: Status) => {
    try {
      if (independentApiEnabled()) {
        await apiSetContactMessageStatus(id, status);
      } else {
        const { error } = await (
          await loadLegacySupabase()
        )
          .from("contact_messages")
          .update({ status })
          .eq("id", id);
        if (error) throw error;
      }
      await qc.invalidateQueries({ queryKey: ["contact-messages"] });
      await qc.invalidateQueries({ queryKey: ["contact-messages-new-count"] });
    } catch {
      show(o("failedSave"));
    }
  };
  const remove = async (id: string) => {
    setConfirmDelete(null);
    try {
      if (independentApiEnabled()) {
        await apiDeleteContactMessage(id);
      } else {
        const { error } = await (
          await loadLegacySupabase()
        )
          .from("contact_messages")
          .delete()
          .eq("id", id);
        if (error) throw error;
      }
      setOpen(null);
      await qc.invalidateQueries({ queryKey: ["contact-messages"] });
      await qc.invalidateQueries({ queryKey: ["contact-messages-new-count"] });
    } catch {
      show(o("failedSave"));
    }
  };
  const expand = (id: string, status: string) => {
    setOpen(open === id ? null : id);
    if (status === "new") void setStatus(id, "read");
  };

  return (
    <div className="max-w-4xl">
      <h1 className="font-display text-3xl font-semibold">{o("messages")}</h1>
      <div className="mt-4 flex flex-wrap gap-2" role="tablist">
        {(["new", "read", "archived", ""] as const).map((s) => (
          <Button
            key={s || "all"}
            role="tab"
            aria-selected={filter === s}
            variant={filter === s ? "default" : "outline"}
            size="sm"
            onClick={() => setFilter(s)}
          >
            {s ? o(`msg_${s}`) : o("all")}
            {s ? ` (${counts[s] ?? 0})` : ""}
          </Button>
        ))}
      </div>
      {q.isError && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {o("failedSave")}
        </p>
      )}
      {q.isSuccess && list.length === 0 && (
        <p className="mt-8 rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          {o("noMessages")}
        </p>
      )}
      <ul className="mt-4 divide-y divide-border rounded-md border border-border bg-card">
        {list.map((m) => (
          <li key={m.id} className="p-4">
            <button
              type="button"
              className="flex w-full flex-wrap items-baseline justify-between gap-2 text-start"
              aria-expanded={open === m.id}
              onClick={() => expand(m.id, m.status)}
            >
              <span className="min-w-0">
                <span className={`block truncate ${m.status === "new" ? "font-semibold" : ""}`}>
                  {m.subject}
                </span>
                <span className="text-xs text-muted-foreground">
                  {m.name} · {m.email}
                </span>
              </span>
              <span className="text-xs text-muted-foreground">
                {new Date(m.created_at).toLocaleString(lang)} · {o(`msg_${m.status as Status}`)}
              </span>
            </button>
            {open === m.id && (
              <div className="mt-3">
                <p className="whitespace-pre-wrap rounded-md bg-secondary/40 p-3 text-sm">
                  {m.message}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button asChild size="sm">
                    <a
                      href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent("Re: " + m.subject)}`}
                    >
                      <Mail />
                      {o("reply")}
                    </a>
                  </Button>
                  {m.phone && (
                    <Button asChild size="sm" variant="outline">
                      <a href={`tel:${m.phone.replace(/[^+\d]/g, "")}`}>
                        <Phone />
                        {m.phone}
                      </a>
                    </Button>
                  )}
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
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {confirmDelete && (
        <ConfirmDialog
          message={o("confirmDelete")}
          onConfirm={() => void remove(confirmDelete)}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
      <Toast message={msg} />
    </div>
  );
}
