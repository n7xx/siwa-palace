import { brandImageMetadata } from "@/lib/social-metadata";
import { createFileRoute } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { useSyncedForm } from "@/lib/admin-form-sync";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  AdminDataGate,
  FieldError,
  inputCls,
  btnOutline,
  btnPrimary,
  useToast,
  Toast,
} from "@/components/admin/AdminUI";
import { useOpsCopy, type OpsKey } from "@/lib/ops-copy";
import { useI18n } from "@/lib/i18n";
import { formatDateTime, formatNumber } from "@/lib/locales";
import {
  apiFlushEmailOutbox,
  apiGetSettings,
  apiListEmailOutbox,
  apiOpsStatus,
  apiPatchSettings,
  apiRetryEmailOutbox,
  apiSendEmailPreview,
} from "@/lib/api/contracts";
import { clientSaveError, showSaveErrorToast } from "@/lib/save-errors";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { PageHeader } from "@/components/admin/DashboardUI";
import { inExportRange } from "@/lib/admin-export";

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

type Settings = {
  enabled: boolean;
  send_request_received: boolean;
  send_confirmed: boolean;
  send_rejected: boolean;
  send_cancelled: boolean;
  send_dates_changed: boolean;
  sender_name: string;
  reply_to: string;
  staff_alert_email: string;
};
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
  const status = useQuery({
    queryKey: ["integration-status"],
    queryFn: async () => {
      const ops = await apiOpsStatus();
      return { email: ops.emailConfigured };
    },
  });
  const settingsQ = useQuery({
    queryKey: ["notification-settings"],
    queryFn: async (): Promise<Settings | null> => {
      const row = await apiGetSettings("notification-settings");
      if (!row) return null;
      return {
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
      };
    },
  });
  const log = useQuery({
    queryKey: ["email-outbox"],
    queryFn: async () => {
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
    },
  });
  // Dirty-aware sync: notification-settings realtime refetches must not
  // erase sender/reply-to edits in progress.
  const [form, setForm, , markClean] = useSyncedForm<Settings | null>(settingsQ.data ?? null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [previewTo, setPreviewTo] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || busyRef.current) return;
    const local: Record<string, string> = {};
    const emailOk = (value: string) =>
      !value.trim() || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
    if (!emailOk(form.reply_to)) {
      local["replyTo"] = clientSaveError(lang, "invalid_body", "replyTo").fieldErrors["replyTo"]!;
    }
    if (!emailOk(form.staff_alert_email)) {
      local["staffAlertEmail"] = clientSaveError(
        lang,
        "invalid_body",
        "staffAlertEmail",
      ).fieldErrors["staffAlertEmail"]!;
    }
    if (Object.keys(local).length) {
      setErrors(local);
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      await apiPatchSettings("notification-settings", {
        enabled: form.enabled,
        sendRequestReceived: form.send_request_received,
        sendConfirmed: form.send_confirmed,
        sendRejected: form.send_rejected,
        sendCancelled: form.send_cancelled,
        sendDatesChanged: form.send_dates_changed,
        senderName: form.sender_name.trim() || "Siwa Palace",
        replyTo: form.reply_to.trim(),
        staffAlertEmail: form.staff_alert_email.trim(),
      });
      markClean();
      setErrors({});
      show(o("saved"));
      await qc.invalidateQueries({ queryKey: ["notification-settings"] });
    } catch (error) {
      const info = showSaveErrorToast(error, lang, { context: "email-settings" });
      if (Object.keys(info.fieldErrors).length) setErrors(info.fieldErrors);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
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
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <PageHeader
        title={o("emails")}
        actions={
          <AdminExportButtons
            section="emails"
            title={o("emails")}
            filename="siwa-palace-emails"
            sheets={(range) => [
              {
                name: o("emails"),
                columns:
                  lang === "ar"
                    ? ["التاريخ", "النوع", "إلى", "الحالة", "المحاولات", "أرسل في", "آخر خطأ"]
                    : ["Created", "Kind", "To", "Status", "Attempts", "Sent", "Last error"],
                rows: (log.data ?? [])
                  .filter((row) => inExportRange(row.created_at, range))
                  .map((row) => [
                    row.created_at,
                    kindLabel(row.kind),
                    row.to_email,
                    row.status,
                    row.attempts,
                    row.sent_at ?? "",
                    row.last_error ?? "",
                  ]),
              },
              {
                name: o("emailSettings"),
                columns: [
                  lang === "ar" ? "الإعداد" : "Setting",
                  lang === "ar" ? "القيمة" : "Value",
                ],
                rows: form ? Object.entries(form).map(([key, value]) => [key, String(value)]) : [],
              },
            ]}
          />
        }
      />
      {status.data && !status.data.email && (
        <p
          role="status"
          className="rounded-[1.5rem] border border-amber-500/40 bg-gradient-to-br from-amber-500/15 via-card to-background px-5 py-4 text-sm font-bold leading-6 shadow-sm"
        >
          {o("providerMissing")}
        </p>
      )}

      {settingsQ.isLoading && <AdminDataGate state="loading" />}
      {settingsQ.isError && (
        <AdminDataGate state="error" onRetry={() => settingsQ.refetch()} error={settingsQ.error} />
      )}
      {form && (
        <form onSubmit={(e) => void save(e)} className="admin-card p-5 sm:p-6">
          <h2 className="text-xl font-extrabold">{o("emailSettings")}</h2>
          <label className="mt-5 flex min-h-14 cursor-pointer items-center gap-3 rounded-[1.25rem] border border-copper/25 bg-gradient-to-br from-copper/10 via-background/70 to-card px-4 py-3 text-sm font-extrabold shadow-sm transition hover:border-copper/50">
            <input
              type="checkbox"
              className="size-5 shrink-0 accent-copper"
              checked={form.enabled}
              onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
            />
            {o("emailsEnabled")}
          </label>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {TOGGLES.map((k) => (
              <label
                key={k}
                className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-border/80 bg-background/60 px-4 py-3 text-sm font-bold shadow-sm transition hover:border-copper/50 hover:bg-copper/10 has-[:checked]:border-copper/60 has-[:checked]:bg-copper/15"
              >
                <input
                  type="checkbox"
                  className="size-5 shrink-0 accent-copper"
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
                aria-invalid={errors["senderName"] ? true : undefined}
                aria-describedby={errors["senderName"] ? "email-sender-error" : undefined}
              />
              <FieldError id="email-sender-error" message={errors["senderName"]} />
            </label>
            <label className="text-sm">
              {o("replyTo")}
              <input
                type="email"
                autoComplete="off"
                className={inputCls + " mt-1"}
                maxLength={254}
                value={form.reply_to}
                onChange={(e) => setForm({ ...form, reply_to: e.target.value })}
                aria-invalid={errors["replyTo"] ? true : undefined}
                aria-describedby={errors["replyTo"] ? "email-reply-error" : undefined}
              />
              <FieldError id="email-reply-error" message={errors["replyTo"]} />
            </label>
            <label className="text-sm">
              {o("staffAlert")}
              <input
                type="email"
                autoComplete="off"
                className={inputCls + " mt-1"}
                maxLength={254}
                value={form.staff_alert_email}
                onChange={(e) => setForm({ ...form, staff_alert_email: e.target.value })}
                aria-invalid={errors["staffAlertEmail"] ? true : undefined}
                aria-describedby={errors["staffAlertEmail"] ? "email-staff-error" : undefined}
              />
              <FieldError id="email-staff-error" message={errors["staffAlertEmail"]} />
            </label>
          </div>
          <Button type="submit" variant="ghost" disabled={busy} className={btnPrimary + " mt-4"}>
            {o("save")}
          </Button>
        </form>
      )}

      <form
        className="admin-card p-5 sm:p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busyRef.current) return;
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(previewTo.trim())) {
            setErrors({
              previewEmail: clientSaveError(lang, "invalid_email_preview_request", "email")
                .fieldErrors["email"]!,
            });
            return;
          }
          busyRef.current = true;
          setBusy(true);
          try {
            await apiSendEmailPreview(previewTo.trim());
            setErrors((prev) => ({ ...prev, previewEmail: "" }));
            show(o("emailPreviewSent"));
            await after();
          } catch (error) {
            const info = showSaveErrorToast(error, lang, {
              context: "email-preview",
              fieldPath: "email",
            });
            setErrors((prev) => ({
              ...prev,
              previewEmail: info.fieldErrors["email"] ?? info.message,
            }));
          } finally {
            busyRef.current = false;
            setBusy(false);
          }
        }}
      >
        <h2 className="text-xl font-extrabold">{o("emailPreviewTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{o("emailPreviewHint")}</p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="min-w-64 flex-1 text-sm">
            {o("emailPreviewAddress")}
            <input
              type="email"
              required
              className={inputCls + " mt-1"}
              maxLength={254}
              value={previewTo}
              onChange={(e) => setPreviewTo(e.target.value)}
              placeholder="you@example.com"
              aria-invalid={errors["previewEmail"] ? true : undefined}
              aria-describedby={errors["previewEmail"] ? "email-preview-error" : undefined}
            />
            <FieldError id="email-preview-error" message={errors["previewEmail"]} />
          </label>
          <Button
            type="submit"
            variant="ghost"
            disabled={busy || !previewTo.trim()}
            className={btnPrimary}
          >
            {o("emailPreviewSend")}
          </Button>
        </div>
      </form>

      <div className="admin-card flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
        <h2 className="text-xl font-extrabold">{o("emailLog")}</h2>
        <Button
          variant="ghost"
          className={btnOutline}
          disabled={busy}
          onClick={async () => {
            if (busyRef.current) return;
            busyRef.current = true;
            setBusy(true);
            try {
              await apiFlushEmailOutbox();
            } catch (error) {
              showSaveErrorToast(error, lang, { context: "email-flush" });
            }
            busyRef.current = false;
            setBusy(false);
            await after();
          }}
        >
          {o("sendNow")}
        </Button>
      </div>
      {log.isLoading && <AdminDataGate state="loading" />}
      {log.isError && (
        <AdminDataGate state="error" onRetry={() => log.refetch()} error={log.error} />
      )}
      {log.isSuccess && log.data.length === 0 && (
        <p className="rounded-[1.75rem] border border-dashed border-copper/30 bg-gradient-to-br from-copper/10 via-card to-background px-6 py-12 text-center text-sm font-bold text-muted-foreground shadow-inner">
          {o("noEmails")}
        </p>
      )}
      {!!log.data?.length && (
        <div className="admin-card admin-scroll overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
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
                      {formatDateTime(lang, r.created_at)}
                    </span>
                  </td>
                  <td className="px-3 py-2 break-all">{r.to_email}</td>
                  <td className="px-3 py-2">
                    {o(`em_${r.status}` as OpsKey)}
                    {r.last_error && r.status !== "sent" && (
                      <span className="block text-xs text-muted-foreground">{r.last_error}</span>
                    )}
                  </td>
                  <td className="px-3 py-2">{formatNumber(lang, r.attempts)}</td>
                  <td className="px-3 py-2 text-end">
                    {(r.status === "failed" || r.status === "skipped") && (
                      <Button
                        variant="ghost"
                        className={btnOutline}
                        disabled={busy}
                        onClick={async () => {
                          if (busyRef.current) return;
                          busyRef.current = true;
                          setBusy(true);
                          try {
                            await apiRetryEmailOutbox(r.id);
                          } catch (error) {
                            showSaveErrorToast(error, lang, { context: "email-retry" });
                          } finally {
                            busyRef.current = false;
                            setBusy(false);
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
