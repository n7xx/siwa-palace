import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { compressHtmlResponse, negotiateHtmlEncoding } from "@/lib/html-compression.server";

const HTML = `<!doctype html><html><body>${"<p>Siwa Palace</p>".repeat(400)}</body></html>`;

function request(headers: Record<string, string> = {}, method = "GET"): Request {
  return new Request("https://staging.siwapalace.com/", {
    method,
    headers: { "accept-encoding": "gzip, deflate, br", ...headers },
  });
}

function htmlResponse(headers: Record<string, string> = {}, body: BodyInit = HTML): Response {
  return new Response(body, {
    headers: { "content-type": "text/html; charset=utf-8", ...headers },
  });
}

async function bytes(response: Response): Promise<Buffer> {
  return Buffer.from(await response.arrayBuffer());
}

describe("negotiateHtmlEncoding", () => {
  it("prefers brotli, then gzip", () => {
    expect(negotiateHtmlEncoding(request())).toBe("br");
    expect(negotiateHtmlEncoding(request({ "accept-encoding": "gzip" }))).toBe("gzip");
  });

  it("honours q-values and explicit refusals", () => {
    expect(negotiateHtmlEncoding(request({ "accept-encoding": "br;q=0, gzip;q=0.5" }))).toBe(
      "gzip",
    );
    expect(negotiateHtmlEncoding(request({ "accept-encoding": "br;q=0.2, gzip;q=0.9" }))).toBe(
      "gzip",
    );
    expect(negotiateHtmlEncoding(request({ "accept-encoding": "identity" }))).toBeNull();
    expect(negotiateHtmlEncoding(request({ "accept-encoding": "*;q=0" }))).toBeNull();
    expect(negotiateHtmlEncoding(request({ "accept-encoding": "*;q=0, gzip" }))).toBe("gzip");
  });
});

describe("compressHtmlResponse", () => {
  it("brotli-compresses anonymous HTML and fixes cache headers", async () => {
    const response = compressHtmlResponse(
      request(),
      htmlResponse({
        "cache-control": "public, max-age=60",
        "content-length": String(HTML.length),
        etag: '"abc123"',
        vary: "Accept-Language",
        "x-content-type-options": "nosniff",
      }),
    );
    expect(response.headers.get("content-encoding")).toBe("br");
    expect(response.headers.get("content-length")).toBeNull();
    expect(response.headers.get("vary")).toBe("Accept-Language, Accept-Encoding");
    expect(response.headers.get("etag")).toBe('W/"abc123"');
    expect(response.headers.get("cache-control")).toBe("public, max-age=60");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    const compressed = await bytes(response);
    expect(compressed.length).toBeLessThan(HTML.length / 4);
    expect(brotliDecompressSync(compressed).toString()).toBe(HTML);
  });

  it("gzip-compresses when brotli is not offered", async () => {
    const response = compressHtmlResponse(request({ "accept-encoding": "gzip" }), htmlResponse());
    expect(response.headers.get("content-encoding")).toBe("gzip");
    expect(response.headers.get("vary")).toBe("Accept-Encoding");
    expect(gunzipSync(await bytes(response)).toString()).toBe(HTML);
  });

  it("streams chunks without waiting for the source to finish", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const source = new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new TextEncoder().encode(HTML));
        await gate;
        controller.enqueue(new TextEncoder().encode("<!--tail-->"));
        controller.close();
      },
    });
    const response = compressHtmlResponse(
      request({ "accept-encoding": "gzip" }),
      htmlResponse({}, source),
    );
    const reader = response.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(first.value!.length).toBeGreaterThan(0);
    release();
    const chunks = [Buffer.from(first.value!)];
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      chunks.push(Buffer.from(next.value));
    }
    expect(gunzipSync(Buffer.concat(chunks)).toString()).toBe(`${HTML}<!--tail-->`);
  });

  it.each([
    ["session cookie request", request({ cookie: "siwa.session_token=abc" }), htmlResponse()],
    [
      "secure session cookie request",
      request({ cookie: "__Secure-siwa.session_token=abc" }),
      htmlResponse(),
    ],
    ["authorization request", request({ authorization: "Bearer abc" }), htmlResponse()],
    ["range request", request({ range: "bytes=0-99" }), htmlResponse()],
    ["HEAD request", request({}, "HEAD"), htmlResponse()],
    ["set-cookie response", request(), htmlResponse({ "set-cookie": "session=abc" })],
    ["private response", request(), htmlResponse({ "cache-control": "private" })],
    ["no-store response", request(), htmlResponse({ "cache-control": "no-store" })],
    ["no-transform response", request(), htmlResponse({ "cache-control": "public, no-transform" })],
    ["already encoded", request(), htmlResponse({ "content-encoding": "gzip" })],
    ["non-HTML", request(), htmlResponse({ "content-type": "application/json" })],
    ["vary star", request(), htmlResponse({ vary: "*" })],
    ["small known body", request(), htmlResponse({ "content-length": "100" })],
  ])("does not compress %s", (_name, req, res) => {
    const response = compressHtmlResponse(req, res);
    expect(response).toBe(res);
  });

  it("compresses anonymous HTML carrying only preference cookies", async () => {
    const response = compressHtmlResponse(
      request({ cookie: "sidebar_state=true" }),
      htmlResponse(),
    );
    expect(response.headers.get("content-encoding")).toBe("br");
    expect(brotliDecompressSync(await bytes(response)).toString()).toBe(HTML);
  });

  it("does not compress error responses", () => {
    const res = new Response(HTML, {
      status: 500,
      headers: { "content-type": "text/html" },
    });
    expect(compressHtmlResponse(request(), res)).toBe(res);
  });
});
