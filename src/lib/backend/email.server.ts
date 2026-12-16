// Outbox sender: claims pending rows, sends through Resend, records every attempt.
// Booking records are never touched here, so provider failures cannot corrupt them.
import { renderEmail, type EmailKind, type EmailPayload } from "./email-templates";

const MAX_ATTEMPTS = 5;
const SETTING: Partial<Record<EmailKind, string>> = {
  request_received: "send_request_received",
  confirmed: "send_confirmed",
  rejected: "send_rejected",
  cancelled: "send_cancelled",
  dates_changed: "send_dates_changed",
};

export function emailProviderConfigured() {
  return !!process.env["RESEND_API_KEY"] && !!process.env["EMAIL_FROM"];
}

export async function processEmailOutbox(
  siteUrl: string,
  limit = 10,
): Promise<{ sent: number; failed: number; pending: number; configured: boolean }> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const configured = emailProviderConfigured();
  // Recover rows stuck in "sending" (e.g. the worker stopped mid-request).
  await db
    .from("email_outbox")
    .update({ status: "pending" })
    .eq("status", "sending")
    .lt("next_attempt_at", new Date(Date.now() - 10 * 60_000).toISOString());
  if (!configured) {
    await db
      .from("email_outbox")
      .update({ last_error: "Email provider not configured (RESEND_API_KEY, EMAIL_FROM)" })
      .eq("status", "pending")
      .eq("attempts", 0);
    const { count } = await db
      .from("email_outbox")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending");
    return { sent: 0, failed: 0, pending: count ?? 0, configured };
  }
  const [{ data: settings }, { data: booking }, { data: site }] = await Promise.all([
    db.from("notification_settings").select("*").maybeSingle(),
    db.from("booking_settings").select("contact_email, contact_phone").maybeSingle(),
    db.from("site_settings").select("contact_address").maybeSingle(),
  ]);
  const hotel = {
    email: booking?.contact_email ?? "",
    phone: booking?.contact_phone ?? "",
    address: site?.contact_address ?? "",
    siteUrl,
  };
  const { data: rows } = await db
    .from("email_outbox")
    .select("*")
    .eq("status", "pending")
    .lte("next_attempt_at", new Date().toISOString())
    .order("created_at")
    .limit(limit);
  let sent = 0,
    failed = 0;
  for (const row of rows ?? []) {
    // Claim atomically so two workers never send the same email.
    const claim = await db
      .from("email_outbox")
      .update({ status: "sending", next_attempt_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id");
    if (!claim.data?.length) continue;
    const kind = row.kind as EmailKind;
    const flag = SETTING[kind];
    if (!settings?.enabled || (flag && !(settings as Record<string, unknown>)[flag])) {
      await db
        .from("email_outbox")
        .update({ status: "skipped", last_error: "Disabled in notification settings" })
        .eq("id", row.id);
      continue;
    }
    const mail = renderEmail(kind, row.payload as EmailPayload, hotel);
    const from = `${settings.sender_name || "Siwa Palace"} <${process.env["EMAIL_FROM"]}>`;
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env["RESEND_API_KEY"]}`,
          "Content-Type": "application/json",
          "Idempotency-Key": row.id,
        },
        body: JSON.stringify({
          from,
          to: [row.to_email],
          subject: mail.subject,
          html: mail.html,
          text: mail.text,
          ...(settings.reply_to || hotel.email
            ? { reply_to: settings.reply_to || hotel.email }
            : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (!res.ok || !body.id)
        throw new Error(`${res.status} ${body.message ?? "send failed"}`.slice(0, 500));
      await db
        .from("email_outbox")
        .update({
          status: "sent",
          sent_at: new Date().toISOString(),
          provider_message_id: body.id,
          attempts: row.attempts + 1,
          last_error: "",
        })
        .eq("id", row.id);
      sent++;
    } catch (e) {
      const attempts = row.attempts + 1;
      const message = e instanceof Error ? e.message : String(e);
      console.error("Email delivery failed", row.id, message);
      await db
        .from("email_outbox")
        .update({
          status: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
          attempts,
          last_error: message,
          next_attempt_at: new Date(Date.now() + 2 ** attempts * 60_000).toISOString(),
        })
        .eq("id", row.id);
      failed++;
    }
  }
  const { count } = await db
    .from("email_outbox")
    .select("id", { count: "exact", head: true })
    .eq("status", "pending");
  return { sent, failed, pending: count ?? 0, configured };
}

/** Public origin for links in emails. */
export function siteOrigin(requestUrl: string | undefined): string {
  const configured = process.env["PUBLIC_SITE_URL"];
  if (configured) return configured.replace(/\/+$/, "");
  try {
    return requestUrl ? new URL(requestUrl).origin : "";
  } catch {
    return "";
  }
}
