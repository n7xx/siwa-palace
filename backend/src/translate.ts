/**
 * Automatic translation for owner-entered dashboard text, proxied by the
 * backend.
 *
 * The browser CSP pins connect-src to this origin plus Turnstile, so the
 * dashboard must never call Google Translate directly: the browser blocked
 * every request and the field reported "Automatic translation failed".
 * The backend calls ordinary Google Translate server-side (no key, no AI),
 * tries the second public endpoint when the first refuses, retries a
 * rate-limited or failing endpoint once after a short pause, and splits
 * long policies into chunks so the request URL stays bounded. A language
 * that still fails is reported in `failed` instead of being guessed.
 */

/** Every website language code the dashboard may ask for. */
export const TRANSLATE_LANGS = [
  "ar",
  "en",
  "fr",
  "de",
  "it",
  "es",
  "ru",
  "en-GB",
  "nl",
  "es-AR",
  "es-MX",
  "pt-PT",
  "pt-BR",
  "no",
  "fi",
  "sv",
  "da",
  "cs",
  "hu",
  "ro",
  "ja",
  "zh-CN",
  "zh-TW",
  "pl",
  "el",
  "tr",
  "bg",
  "ko",
  "lv",
  "uk",
  "hi",
  "id",
  "ms",
  "th",
  "et",
  "hr",
  "lt",
  "sk",
  "sr",
  "sl",
  "vi",
  "tl",
  "is",
] as const;

export type TranslateLang = (typeof TRANSLATE_LANGS)[number];

const LANG_SET = new Set<string>(TRANSLATE_LANGS);
export function isTranslateLang(value: string): value is TranslateLang {
  return LANG_SET.has(value);
}

/** Site code -> the code Google Translate expects. */
const GOOGLE_CODE: Partial<Record<TranslateLang, string>> = {
  "en-GB": "en",
  "es-AR": "es",
  "es-MX": "es",
  tl: "fil",
};

export function googleLangCode(code: TranslateLang): string {
  return GOOGLE_CODE[code] ?? code;
}

export type TranslateResult = {
  translations: Record<string, string>;
  /** Languages no endpoint answered for. */
  failed: string[];
  rateLimited: boolean;
};

type FetchFn = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

const PARALLEL = 6;
/** Keep each upstream request URL comfortably bounded. */
const CHUNK_CHARS = 1200;
const TIMEOUT_MS = 4_000;
const RETRY_PAUSE_MS = 600;

export function googleTranslateUrls(text: string, source: string, target: string): string[] {
  const clients5 = new URLSearchParams({
    client: "dict-chrome-ex",
    sl: source,
    tl: target,
    q: text,
  });
  const gtx = new URLSearchParams({ client: "gtx", dt: "t", sl: source, tl: target, q: text });
  return [
    `https://clients5.google.com/translate_a/t?${clients5.toString()}`,
    `https://translate.googleapis.com/translate_a/single?${gtx.toString()}`,
  ];
}

/**
 * clients5 answers `["text"]` or `[["text","en"]]`;
 * gtx answers `[[["text","source",...],...],...]` with one row per segment.
 */
export function readTranslateAnswer(body: unknown): string {
  if (!Array.isArray(body) || body.length === 0) return "";
  const first = body[0];
  if (typeof first === "string") return first.trim();
  if (!Array.isArray(first) || first.length === 0) return "";
  if (typeof first[0] === "string") return first[0].trim();
  const segments = first
    .map((row) => (Array.isArray(row) && typeof row[0] === "string" ? row[0] : ""))
    .join("");
  return segments.trim();
}

/** Split long text on paragraph, sentence, then word boundaries. */
export function chunkText(text: string, max = CHUNK_CHARS): string[] {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed ? [trimmed] : [];
  const chunks: string[] = [];
  let rest = trimmed;
  while (rest.length > max) {
    const window = rest.slice(0, max);
    const cut = Math.max(
      window.lastIndexOf("\n"),
      window.lastIndexOf(". "),
      window.lastIndexOf("! "),
      window.lastIndexOf("? "),
      window.lastIndexOf(" "),
    );
    const at = cut > max / 3 ? cut + 1 : max;
    chunks.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) chunks.push(rest);
  return chunks.filter(Boolean);
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function translateChunk(
  text: string,
  source: string,
  target: string,
  fetchFn: FetchFn,
  pause: (ms: number) => Promise<unknown>,
): Promise<{ value: string; rateLimited: boolean }> {
  let rateLimited = false;
  // Two rounds: both endpoints, then one retry round after a pause, so a
  // single 403/429/5xx or network blip does not fail the whole field.
  for (let round = 0; round < 2; round++) {
    for (const url of googleTranslateUrls(text, source, target)) {
      try {
        const res = await fetchFn(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (res.status === 429) {
          rateLimited = true;
          continue;
        }
        if (!res.ok) continue;
        const value = readTranslateAnswer(await res.json().catch(() => null));
        if (value) return { value, rateLimited: false };
      } catch {
        // Network error or timeout: fall through to the next endpoint.
      }
    }
    if (round === 0) await pause(RETRY_PAUSE_MS);
  }
  return { value: "", rateLimited };
}

export async function translateText(
  text: string,
  source: TranslateLang,
  targets: TranslateLang[],
  fetchFn: FetchFn = (url, init) => fetch(url, init),
  pause: (ms: number) => Promise<unknown> = sleep,
): Promise<TranslateResult> {
  const result: TranslateResult = { translations: {}, failed: [], rateLimited: false };
  const chunks = chunkText(text);
  if (!chunks.length) return { ...result, failed: [...targets] };
  const queue = [...targets];
  // Circuit breaker: if every early language fails on both endpoints and
  // the retry, the provider is down; fail the rest fast instead of making
  // the owner wait through 42 doomed requests.
  let successes = 0;
  let failures = 0;
  const worker = async () => {
    for (let target = queue.shift(); target; target = queue.shift()) {
      if (successes === 0 && failures >= 12) {
        result.failed.push(target);
        continue;
      }
      const parts: string[] = [];
      let failed = false;
      for (const chunk of chunks) {
        const answer = await translateChunk(
          chunk,
          googleLangCode(source),
          googleLangCode(target),
          fetchFn,
          pause,
        );
        if (answer.rateLimited) result.rateLimited = true;
        if (!answer.value) {
          failed = true;
          break;
        }
        parts.push(answer.value);
      }
      if (failed) {
        failures++;
        result.failed.push(target);
      } else {
        successes++;
        result.translations[target] = parts.join(" ");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
  return result;
}
