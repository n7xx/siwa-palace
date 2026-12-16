/**
 * Ordinary Google Translate (no AI), called straight from the owner's browser.
 * The service needs no key; requests come from each owner's own connection, so there is
 * nothing to configure on the hosting server.
 */
const ENDPOINT = "https://clients5.google.com/translate_a/t";
const PARALLEL = 6;

export type GoogleTranslateResult = {
  translations: Record<string, string>;
  /** Languages Google did not answer for. */
  failed: string[];
  rateLimited: boolean;
};

export function googleTranslateUrl(text: string, source: string, target: string): string {
  const params = new URLSearchParams({ client: "dict-chrome-ex", sl: source, tl: target, q: text });
  return `${ENDPOINT}?${params.toString()}`;
}

/** The service answers `["text"]` for a known source, or `[["text","xx"]]` when detecting. */
export function readGoogleAnswer(body: unknown): string {
  if (!Array.isArray(body) || body.length === 0) return "";
  const first = body[0];
  if (typeof first === "string") return first.trim();
  if (Array.isArray(first) && typeof first[0] === "string") return first[0].trim();
  return "";
}

export async function translateWithGoogle(
  text: string,
  source: string,
  targets: string[],
  fetcher: typeof fetch = fetch,
): Promise<GoogleTranslateResult> {
  const result: GoogleTranslateResult = { translations: {}, failed: [], rateLimited: false };
  const queue = [...targets];
  const worker = async () => {
    for (let target = queue.shift(); target; target = queue.shift()) {
      if (result.rateLimited) {
        result.failed.push(target);
        continue;
      }
      try {
        const res = await fetcher(googleTranslateUrl(text, source, target));
        if (res.status === 429) {
          result.rateLimited = true;
          result.failed.push(target);
          continue;
        }
        const value = res.ok ? readGoogleAnswer(await res.json()) : "";
        if (value) result.translations[target] = value;
        else result.failed.push(target);
      } catch {
        result.failed.push(target);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
  return result;
}
