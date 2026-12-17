import { createBrotliCompress, createGzip, constants } from "node:zlib";
import { Readable } from "node:stream";

/**
 * Dynamic HTML compression for the SSR document.
 *
 * Nitro pre-compresses public assets, but the SSR document itself was
 * shipped uncompressed (about 100 KB on the home page, about 17 KB
 * gzipped). This wrapper compresses that document as a stream.
 *
 * Safety boundaries, deliberately conservative:
 * - Only successful GET responses with a text/html body.
 * - Never when the request carries a session cookie or Authorization,
 *   and never
 *   when the response sets a cookie or is marked private, no-store or
 *   no-transform. Authenticated HTML can embed secrets next to reflected
 *   input, which is exactly the BREACH setup; anonymous public HTML is
 *   the only thing compressed.
 * - Never when an encoding is already applied, for range requests, or
 *   when the client did not advertise a supported encoding.
 * - Cache correctness: Vary gains Accept-Encoding (existing values are
 *   preserved), Content-Length is dropped, and a strong ETag is weakened
 *   because the representation bytes change.
 */

export type HtmlEncoding = "br" | "gzip";

const MIN_COMPRESS_BYTES = 1024;

function qualityFor(acceptEncoding: string, encoding: HtmlEncoding): number {
  let wildcard: number | undefined;
  for (const part of acceptEncoding.split(",")) {
    const [rawToken, ...params] = part.trim().split(";");
    const token = rawToken?.trim().toLowerCase();
    if (!token) continue;
    let quality = 1;
    for (const param of params) {
      const [name, value] = param.split("=").map((piece) => piece.trim().toLowerCase());
      if (name === "q") {
        const parsed = Number(value);
        quality = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0;
      }
    }
    if (token === encoding) return quality;
    if (token === "*") wildcard = quality;
  }
  return wildcard ?? 0;
}

export function negotiateHtmlEncoding(request: Request): HtmlEncoding | null {
  const acceptEncoding = request.headers.get("accept-encoding");
  if (!acceptEncoding) return null;
  const brotli = qualityFor(acceptEncoding, "br");
  const gzip = qualityFor(acceptEncoding, "gzip");
  if (brotli <= 0 && gzip <= 0) return null;
  // Prefer brotli on ties: smaller documents at the quality used below.
  return brotli >= gzip ? "br" : "gzip";
}

function cacheControlTokens(response: Response): Set<string> {
  return new Set(
    (response.headers.get("cache-control") ?? "")
      .split(",")
      .map((token) => token.trim().toLowerCase().split("=")[0] ?? "")
      .filter(Boolean),
  );
}

export function isCompressibleHtml(request: Request, response: Response): boolean {
  if (request.method !== "GET") return false;
  if (response.status !== 200 || !response.body) return false;
  if (request.headers.has("authorization")) return false;
  // Only the backend session cookie personalizes SSR HTML (identity is
  // seeded from it); unrelated preference cookies embed no secret.
  const cookie = request.headers.get("cookie") ?? "";
  if (/(?:^|;\s*)(?:__Secure-|__Host-)?siwa\./.test(cookie)) return false;
  if (request.headers.has("range")) return false;
  if (response.headers.has("content-encoding")) return false;
  if (response.headers.has("set-cookie")) return false;
  const contentType = response.headers.get("content-type") ?? "";
  if (!/^text\/html(?:\s*;|\s*$)/i.test(contentType)) return false;
  const cacheControl = cacheControlTokens(response);
  if (
    cacheControl.has("no-transform") ||
    cacheControl.has("no-store") ||
    cacheControl.has("private")
  ) {
    return false;
  }
  if ((response.headers.get("vary") ?? "").trim() === "*") return false;
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > 0 && contentLength < MIN_COMPRESS_BYTES) {
    return false;
  }
  return true;
}

function appendVary(headers: Headers, value: string): void {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("vary", value);
    return;
  }
  const tokens = existing.split(",").map((token) => token.trim().toLowerCase());
  if (!tokens.includes(value.toLowerCase())) {
    headers.set("vary", `${existing}, ${value}`);
  }
}

export function compressHtmlResponse(request: Request, response: Response): Response {
  const encoding = negotiateHtmlEncoding(request);
  if (!encoding || !isCompressibleHtml(request, response) || !response.body) {
    return response;
  }

  const compressor =
    encoding === "br"
      ? createBrotliCompress({
          params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
        })
      : createGzip({ level: 6 });

  // Stream end to end: SSR chunks flow through the compressor as they
  // are produced instead of buffering the whole document. Source errors
  // destroy the compressor so the client sees a truncated body rather
  // than a silently complete one.
  const source = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]);
  source.on("error", (error) => compressor.destroy(error));
  const body = Readable.toWeb(source.pipe(compressor)) as ReadableStream<Uint8Array>;

  const headers = new Headers(response.headers);
  headers.set("content-encoding", encoding);
  headers.delete("content-length");
  appendVary(headers, "Accept-Encoding");
  const etag = headers.get("etag");
  if (etag && !etag.startsWith("W/")) {
    headers.set("etag", `W/${etag}`);
  }

  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
