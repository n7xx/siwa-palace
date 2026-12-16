import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader, getRequestUrl, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { contactMessageSchema } from "./contact-message";

const submitSchema = contactMessageSchema.extend({
  clientRequestId: z.string().uuid(),
  captchaToken: z.string().max(4096).optional(),
  website: z.string().max(200).optional(), // honeypot
});

export type ContactSubmitError =
  "invalid" | "captcha" | "captcha_unavailable" | "rate_limited" | "server";

async function sha256(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 32);
}

/** Public contact form: validated, spam-checked and saved for the staff inbox. Never claims email delivery. */
export const submitContactMessage = createServerFn({ method: "POST" })
  .validator((input: unknown) => submitSchema.parse(input))
  .handler(async ({ data }): Promise<{ ok: true } | { ok: false; error: ContactSubmitError }> => {
    setResponseHeader("Cache-Control", "no-store");
    if (data.website) return { ok: true }; // silently drop bots
    const ip =
      getRequestHeader("cf-connecting-ip") ??
      getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ??
      "unknown";
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    for (const [bucket, limit, windowSeconds] of [
      [`contact:ip:${ip}`, 5, 600],
      [`contact:email:${data.email.toLowerCase()}`, 3, 3600],
    ] as const) {
      const { data: allowed, error } = await db.rpc("consume_rate_limit", {
        p_bucket: await sha256(bucket),
        p_limit: limit,
        p_window_seconds: windowSeconds,
      });
      if (error) {
        console.error("Rate limiter unavailable", error.message);
        return { ok: false, error: "server" };
      }
      if (allowed !== true) return { ok: false, error: "rate_limited" };
    }
    const { verifyCaptcha } = await import("@/lib/backend/captcha.server");
    const captcha = await verifyCaptcha(data.captchaToken, ip, "contact");
    if (captcha === "not_configured" || captcha === "unavailable")
      return { ok: false, error: "captcha_unavailable" };
    if (captcha !== "ok") return { ok: false, error: "captcha" };
    const row = {
      name: data.name,
      email: data.email.toLowerCase(),
      phone: data.phone,
      subject: data.subject,
      message: data.message,
      client_request_id: data.clientRequestId,
    };
    const { data: saved, error } = await db
      .from("contact_messages")
      .insert(row)
      .select("id")
      .maybeSingle();
    if (error && error.code !== "23505") {
      console.error("Contact message failed", error.message);
      return { ok: false, error: "server" };
    }
    if (saved) {
      try {
        const { data: settings } = await db
          .from("notification_settings")
          .select("staff_alert_email")
          .maybeSingle();
        if (settings?.staff_alert_email) {
          await db.from("email_outbox").insert({
            kind: "staff_new_message",
            dedupe_key: `message:${saved.id}`,
            to_email: settings.staff_alert_email,
            payload: {
              name: row.name,
              email: row.email,
              subject: row.subject,
              message: row.message,
            },
          });
          const { processEmailOutbox, siteOrigin } = await import("@/lib/backend/email.server");
          await processEmailOutbox(siteOrigin(getRequestUrl().href), 3);
        }
      } catch (e) {
        console.error("Staff alert failed", e instanceof Error ? e.message : e);
      }
    }
    return { ok: true };
  });
