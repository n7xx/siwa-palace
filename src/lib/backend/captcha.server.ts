// Cloudflare Turnstile verification. Fails closed: without keys, or when Cloudflare
// cannot be reached, protected forms are refused rather than silently accepted.
export type CaptchaResult =
  "ok" | "not_configured" | "missing" | "invalid" | "expired" | "reused" | "unavailable";

async function sha256(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyCaptcha(
  token: string | undefined,
  ip: string,
  expectedAction?: string,
): Promise<CaptchaResult> {
  const secret = process.env["TURNSTILE_SECRET_KEY"];
  if (!secret || !process.env["TURNSTILE_SITE_KEY"]) return "not_configured";
  if (!token || token.length > 4096) return "missing";
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Single use: a token that was already accepted can never be accepted again.
  const hash = await sha256(token);
  const used = await supabaseAdmin.from("used_captcha_tokens").insert({ token_hash: hash });
  if (used.error) return used.error.code === "23505" ? "reused" : "unavailable";
  let json: { success?: boolean; "error-codes"?: string[]; action?: string } | null = null;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({
        secret,
        response: token,
        remoteip: ip,
        idempotency_key: crypto.randomUUID(),
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return "unavailable";
    json = await res.json();
  } catch {
    return "unavailable";
  }
  if (json?.success === true) {
    if (expectedAction && json.action && json.action !== expectedAction) return "invalid";
    // Opportunistic cleanup: tokens expire after 5 minutes, keep a day of history.
    void supabaseAdmin
      .from("used_captcha_tokens")
      .delete()
      .lt("used_at", new Date(Date.now() - 864e5).toISOString());
    return "ok";
  }
  const codes = json?.["error-codes"] ?? [];
  if (codes.includes("timeout-or-duplicate")) return "expired";
  if (codes.some((c) => c.startsWith("internal"))) return "unavailable";
  return "invalid";
}
