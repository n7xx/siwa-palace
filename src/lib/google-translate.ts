/**
 * Automatic translation of owner-entered dashboard text.
 *
 * The browser CSP pins connect-src to this origin plus Turnstile, so
 * calling Google Translate straight from the dashboard was blocked and
 * every field reported "Automatic translation failed". The dashboard now
 * posts to the same-origin backend proxy (`POST /api/admin/translate`,
 * staff/admin only), which calls ordinary Google Translate server-side
 * with an endpoint fallback and a retry. One client retry covers a
 * transient proxy or network failure before the field reports an error.
 */
export type GoogleTranslateResult = {
  translations: Record<string, string>;
  /** Languages no endpoint answered for. */
  failed: string[];
  rateLimited: boolean;
};

function readResult(body: unknown, targets: string[]): GoogleTranslateResult | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  if (!record["translations"] || typeof record["translations"] !== "object") return null;
  const translations: Record<string, string> = {};
  for (const [code, value] of Object.entries(record["translations"] as Record<string, unknown>)) {
    if (typeof value === "string" && value.trim()) translations[code] = value.trim();
  }
  const failed = targets.filter((code) => !translations[code]);
  return { translations, failed, rateLimited: record["rateLimited"] === true };
}

export async function translateWithGoogle(
  text: string,
  source: string,
  targets: string[],
  fetcher: typeof fetch = fetch,
): Promise<GoogleTranslateResult> {
  let rateLimited = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetcher("/api/admin/translate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, source, targets }),
      });
      if (res.status === 429) rateLimited = true;
      if (res.ok) {
        const result = readResult(await res.json().catch(() => null), targets);
        // A partial answer is still useful: keep what arrived and let the
        // field name the languages that stayed empty.
        if (result) return result;
      }
    } catch {
      // Network blip: one retry, then report every language as failed.
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 600));
  }
  return { translations: {}, failed: [...targets], rateLimited };
}
