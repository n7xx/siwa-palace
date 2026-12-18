// Read-time normalization for media URLs persisted before the move to
// independent infrastructure. Rows in Supabase may still point at the
// retired hosted CDN; those photographs were intentionally abandoned, so
// any such URL resolves to the local placeholder instead of being rendered.
// Known listing photo identifiers keep their per-photo placeholder fragment
// so ordering, cover selection, and owner-edit bookkeeping are preserved.
// Owner-uploaded and other current URLs pass through unchanged. Nothing is
// written back to the database by this module.
import { bookingPhotoAssets } from "./booking-photo-assets";
import { PLACEHOLDER_IMAGE } from "./placeholder-image";

/** Caption/alt used wherever a retired photograph is now a placeholder. */
export const PLACEHOLDER_CAPTION = {
  en: "Placeholder image — awaiting hotel photography",
  ar: "صورة مؤقتة — بانتظار صور الفندق",
  fr: "Image provisoire — en attente des photos de l'hôtel",
  de: "Platzhalterbild — Hotelfotos folgen",
  it: "Immagine segnaposto — in attesa delle foto dell'hotel",
  es: "Imagen provisional — a la espera de fotos del hotel",
  ru: "Временное изображение — ожидаются фотографии отеля",
} as const;

type ParsedMediaUrl = { url: URL; pathname: string } | null;

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseMediaUrl(value: string | null | undefined): ParsedMediaUrl {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed, "https://media.invalid/");
    return { url, pathname: safeDecode(url.pathname).toLowerCase() };
  } catch {
    return null;
  }
}

/**
 * True when the URL is the local placeholder in relative or absolute form.
 * Only an exact root-level placeholder.svg pathname counts: query strings and
 * fragments are ignored, while unrelated paths or filenames that merely
 * contain the word "placeholder" remain real media.
 */
export function isPlaceholderUrl(url: string | null | undefined): boolean {
  return parseMediaUrl(url)?.pathname === PLACEHOLDER_IMAGE;
}

/**
 * True when the URL points at the retired hosted-CDN asset infrastructure.
 * Detection is deliberately narrow: the historical Lovable hostnames or the
 * exact /__l5e/assets-v1/ path sequence. A legitimate external URL is not
 * legacy merely because a filename, query, fragment, or unrelated path
 * segment contains "lovable" or "assets-v1".
 */
export function isLegacyMediaUrl(url: string | null | undefined): boolean {
  const parsed = parseMediaUrl(url);
  if (!parsed) return false;
  // A trailing dot is the DNS root label: lovable.app. is the same host
  // as lovable.app, so strip exactly one before the boundary checks.
  const host = parsed.url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    host === "lovable.app" ||
    host.endsWith(".lovable.app") ||
    host === "lovableproject.com" ||
    host.endsWith(".lovableproject.com")
  ) {
    return true;
  }
  return /(?:^|\/)__l5e\/assets-v1(?:\/|$)/.test(parsed.pathname);
}

function knownPhotoId(url: string, recordId?: string): number | undefined {
  const decoded = safeDecode(url);
  const fromRecord = recordId?.match(/(\d{6,})/)?.[1];
  const fromUrl =
    decoded.match(/siwa-palace-(\d{6,})/)?.[1] ?? decoded.match(/\/(\d{9})(?:[.\-_/?#]|$)/)?.[1];
  for (const candidate of [fromRecord, fromUrl]) {
    if (!candidate) continue;
    const id = Number(candidate);
    if (id in bookingPhotoAssets) return id;
  }
  return undefined;
}

/** Browser-renderable persisted media only; bare text such as "test" is not an image URL. */
export function isRenderableMediaUrl(value: string | null | undefined): boolean {
  if (typeof value !== "string") return false;
  const url = value.trim();
  if (!url) return false;
  if (
    /^storage:\/\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      url,
    )
  )
    return true;
  if (/^\/api\/storage\/objects\/[0-9a-f-]{36}\/download(?:\?[^#]*)?$/i.test(url)) return true;
  if (/^(?:data:image\/|blob:)/i.test(url)) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && !!parsed.hostname;
  } catch {
    return /^\/(?!\/)[^\s?#]+\.(?:avif|gif|jpe?g|png|svg|webp|mp4|webm)(?:[?#].*)?$/i.test(url);
  }
}

/**
 * Resolve a persisted media URL for rendering. Legacy hosted-CDN URLs map
 * to the matching per-photo placeholder when the retired photo identifier
 * is known, and to the generic placeholder otherwise. Every other URL is
 * returned unchanged.
 */
export function normalizeLegacyMediaUrl(url: string | null | undefined, recordId?: string): string {
  if (typeof url !== "string") return "";
  const trimmed = url.trim();
  if (!trimmed || isPlaceholderUrl(trimmed) || !isLegacyMediaUrl(trimmed)) return trimmed;
  const id = knownPhotoId(trimmed, recordId);
  return id !== undefined
    ? bookingPhotoAssets[id as keyof typeof bookingPhotoAssets]
    : PLACEHOLDER_IMAGE;
}

/**
 * Classify a persisted media record after normalization. A record is a
 * placeholder when it was already flagged, when its URL is the local
 * placeholder, or when it pointed at the retired CDN.
 */
export function classifyPersistedMedia(
  url: string | null | undefined,
  flaggedPlaceholder: boolean,
  recordId?: string,
): { url: string; isPlaceholder: boolean } {
  const normalized = normalizeLegacyMediaUrl(url, recordId);
  const malformed =
    typeof url === "string" && url.trim() !== "" && !isRenderableMediaUrl(normalized);
  return {
    url: normalized,
    isPlaceholder:
      flaggedPlaceholder ||
      normalized === "" ||
      malformed ||
      isPlaceholderUrl(normalized) ||
      isLegacyMediaUrl(url),
  };
}
