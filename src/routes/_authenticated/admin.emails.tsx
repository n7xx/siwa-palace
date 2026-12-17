import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { loadLegacySupabase } from "@/lib/backend/supabase-config";
import { Button } from "@/components/ui/button";
import { inputCls, btnOutline, btnPrimary, useToast, Toast } from "@/components/admin/AdminUI";
import { useOpsCopy, type OpsKey } from "@/lib/ops-copy";
import { useI18n } from "@/lib/i18n";
import { flushEmailOutbox, getIntegrationStatus, retryEmail } from "@/lib/booking/staff.functions";
import type { Database } from "@/integrations/supabase/types";
import { independentApiEnabled } from "@/lib/api/config";
import {
  apiFlushEmailOutbox,
  apiGetSettings,
  apiListEmailOutbox,
  apiOpsStatus,
  apiPatchSettings,
  apiRetryEmailOutbox,
} from "@/lib/api/contracts";

export const Route = createFileRoute("/_authenticated/admin/emails")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Emails — Siwa Palace owner workspace" },
      {
        name: "description",
        content: "Guest email notification settings and delivery log for Siwa Palace.",
      },
      { property: "og:title", content: "Emails — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Guest email notification settings and delivery log for Siwa Palace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: EmailsPage,
});

type Settings = Database["public"]["Tables"]["notification_settings"]["Row"];
const TOGGLES = [
  "send_request_received",
  "send_confirmed",
  "send_rejected",
  "send_cancelled",
  "send_dates_changed",
] as const;

function EmailsPage() {
  const o = useOpsCopy();
  const { lang } = useI18n();
  const qc = useQueryClient();
  const { msg, show } = useToast();
  const apiMode = independentApiEnabled();
  const status = useQuery({
    queryKey: ["integration-status", apiMode ? "api" : "legacy"],
    queryFn: async () => {
      if (apiMode) {
        const ops = await apiOpsStatus();
        return { email: ops.emailConfigured };
      }
      return getIntegrationStatus();
    },
  });
  const settingsQ = useQuery({
    queryKey: ["notification-settings", apiMode ? "api" : "legacy"],
    queryFn: async (): Promise<Settings | null> => {
      if (apiMode) {
        const row = await apiGetSettings("notification-settings");
        if (!row) return null;
        return {
          id: true,
          enabled: row["enabled"] !== false,
          send_request_received: row["send_request_received"] !== false,
          send_confirmed: row["send_confirmed"] !== false,
          send_rejected: row["send_rejected"] !== false,
          send_cancelled: row["send_cancelled"] !== false,
          send_dates_changed: row["send_dates_changed"] !== false,
          sender_name: typeof row["sender_name"] === "string" ? row["sender_name"] : "",
          reply_to: typeof row["reply_to"] === "string" ? row["reply_to"] : "",
          staff_alert_email:
            typeof row["staff_alert_email"] === "string" ? row["staff_alert_email"] : "",
          updated_at: typeof row["updated_at"] === "string" ? row["updated_at"] : "",
        } as Settings;
      }
      const r = await (
        await loadLegacySupabase()
      )
        .from("notification_settings")
        .select("*")
        .maybeSingle();
      if (r.error) throw r.error;
      return r.data;
    },
  });
  const log = useQuery({
    queryKey: ["email-outbox", apiMode ? "api" : "legacy"],
    queryFn: async () => {
      if (apiMode) {
        const rows = await apiListEmailOutbox(100);
        return rows.map((r) => ({
          id: r.id,
          kind: r.kind,
          to_email: r.toEmail,
          status: r.status,
          attempts: r.attempts,
          last_error: r.lastError,
          created_at: r.createdAt,
          sent_at: r.sentAt,
          payload: {} as { reference?: string },
        }));
      }
      const r = await (
        await loadLegacySupabase()
      )
        .from("email_outbox")
        .select("id, kind, to_email, status, attempts, last_error, created_at, sent_at, payload")
        .order("created_at", { ascending: false })
        .limit(200);
      if (r.error) throw r.error;
      return r.data;
    },
  });
  const [form, setForm] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (settingsQ.data) setForm(settingsQ.data);
  }, [settingsQ.data]);
  const flush = useServerFn(flushEmailOutbox);
  const retry = useServerFn(retryEmail);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    const { id: _id, updated_at: _u, ...patch } = form;
    if (apiMode) {
      try {
        await apiPatchSettings("notification-settings", {
          enabled: patch.enabled,
          sendRequestReceived: patch.send_request_received,
          sendConfirmed: patch.send_confirmed,
          sendRejected: patch.send_rejected,
          sendCancelled: patch.send_cancelled,
          sendDatesChanged: patch.send_dates_changed,
          senderName: patch.sender_name.trim() || "Siwa Palace",
          replyTo: patch.reply_to.trim(),
          staffAlertEmail: patch.staff_alert_email.trim(),
        });
        show(o("saved"));
        await qc.invalidateQueries({ queryKey: ["notification-settings"] });
      } catch {
        show(o("failedSave"));
      } finally {
        setBusy(false);
      }
      return;
    }
    const { error } = await (
      await loadLegacySupabase()
    )
      .from("notification_settings")
      .update({
        ...patch,
        sender_name: patch.sender_name.trim() || "Siwa Palace",
        reply_to: patch.reply_to.trim(),
        staff_alert_email: patch.staff_alert_email.trim(),
      })
      .eq("id", true);
    setBusy(false);
    show(error ? o("failedSave") : o("saved"));
    if (!error) await qc.invalidateQueries({ queryKey: ["notification-settings"] });
  };
  const KNOWN_KINDS = new Set([
    "request_received",
    "confirmed",
    "rejected",
    "cancelled",
    "dates_changed",
    "staff_new_booking",
    "staff_new_message",
  ]);
  const kindLabel = (kind: string) => (KNOWN_KINDS.has(kind) ? o(`kind_${kind}` as OpsKey) : kind);
  const after = async () => {
    await qc.invalidateQueries({ queryKey: ["email-outbox"] });
  };

  return (
    <div className="max-w-5xl">
      <h1 className="font-display text-3xl font-semibold">{o("emails")}</h1>
      {status.data && !status.data.email && (
        <p role="status" className="mt-4 rounded-md border border-border bg-muted/40 p-4 text-sm">
          {o("providerMissing")}
        </p>
      )}

      {form && (
        <form
          onSubmit={(e) => void save(e)}
          className="mt-6 rounded-md border border-border bg-card p-5"
        >
          <h2 className="text-base font-semibold">{o("emailSettings")}</h2>
          <label className="mt-4 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            {o("emailsEnabled")}
          </label>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {TOGGLES.map((k) => (
              <label key={k} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  disabled={!form.enabled}
                  checked={form[k]}
                  onChange={(e) => setForm({ ...form, [k]: e.target.checked })}
                />
                {o(`kind_${k.slice(5)}` as OpsKey)}
              </label>
            ))}
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <label className="text-sm">
              {o("senderName")}
              <input
                className={inputCls + " mt-1"}
                maxLength={80}
                value={form.sender_name}
                onChange={(e) => setForm({ ...form, sender_name: e.target.value })}
              />
            </label>
            <label className="text-sm">
              {o("replyTo")}
              <input
                type="email"
                className={inputCls + " mt-1"}
                maxLength={254}
                value={form.reply_to}
                onChange={(e) => setForm({ ...form, reply_to: e.target.value })}
              />
            </label>
            <label className="text-sm">
              {o("staffAlert")}
              <input
                type="email"
                className={inputCls + " mt-1"}
                maxLength={254}
                value={form.staff_alert_email}
                onChange={(e) => setForm({ ...form, staff_alert_email: e.target.value })}
              />
            </label>
          </div>
          <Button type="submit" variant="ghost" disabled={busy} className={btnPrimary + " mt-4"}>
            {o("save")}
          </Button>
        </form>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{o("emailLog")}</h2>
        <Button
          variant="ghost"
          className={btnOutline}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              if (apiMode) await apiFlushEmailOutbox();
              else await flush();
            } catch {
              show(o("failedSave"));
            }
            setBusy(false);
            await after();
          }}
        >
          {o("sendNow")}
        </Button>
      </div>
      {log.isError && (
        <p role="alert" className="mt-3 rounded-md border border-border bg-muted/40 p-4 text-sm">
          {o("failedSave")}
        </p>
      )}
      {log.isSuccess && log.data.length === 0 && (
        <p className="mt-3 rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
          {o("noEmails")}
        </p>
      )}
      {!!log.data?.length && (
        <div className="mt-3 overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
            <thead className="bg-secondary">
              <tr>
                <th className="px-3 py-2 text-start">{o("emails")}</th>
                <th className="px-3 py-2 text-start">{o("guestEmail")}</th>
                <th className="px-3 py-2 text-start">{o("status")}</th>
                <th className="px-3 py-2 text-start">{o("attempts")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {log.data.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="px-3 py-2">
                    {kindLabel(r.kind)}
                    <span className="block font-mono text-xs text-muted-foreground">
                      {(r.payload as { reference?: string })?.reference ?? ""} ·{" "}
                      {new Date(r.created_at).toLocaleString(lang)}
                    </span>
                  </td>
                  <td className="px-3 py-2 break-all">{r.to_email}</td>
                  <td className="px-3 py-2">
                    {o(`em_${r.status}` as OpsKey)}
                    {r.last_error && r.status !== "sent" && (
                      <span className="block text-xs text-muted-foreground">{r.last_error}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">{r.attempts}</td>
                  <td className="px-3 py-2 text-end">
                    {(r.status === "failed" || r.status === "skipped") && (
                      <Button
                        variant="ghost"
                        className={btnOutline}
                        onClick={async () => {
                          try {
                            if (apiMode) await apiRetryEmailOutbox(r.id);
                            else await retry({ data: { id: r.id } });
                          } catch {
                            show(o("failedSave"));
                          }
                          await after();
                        }}
                      >
                        {o("retry")}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Toast message={msg} />
    </div>
  );
}
