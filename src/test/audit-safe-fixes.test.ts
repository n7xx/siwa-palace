import { describe, expect, it, vi } from "vitest";
import { handleApiProxy, trustedClientIp } from "@/lib/api/proxy.server";
import { isPrivatePath, isSoft404Path, securityHeaders } from "@/lib/security-headers.server";
import { csvCell, toCsv } from "@/lib/csv";
import { checkoutRequestId, clearCheckoutRequestId } from "@/lib/booking/checkout-request-id";
import { reconnectDelayMs } from "@/lib/backend/realtime-shared";

describe("trusted client IP (rate limits)", () => {
  it("takes the last Traefik hop and ignores client-supplied prefixes", () => {
    const req = new Request("https://siwapalace.com/api/me", {
      headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.9" },
    });
    expect(trustedClientIp(req)).toBe("203.0.113.9");
  });
  it("rejects invalid addresses", () => {
    const req = new Request("https://siwapalace.com/api/me", {
      headers: { "x-forwarded-for": "not-an-ip", "x-real-ip": "999.1.1.1" },
    });
    expect(trustedClientIp(req)).toBeNull();
  });
  it("proxy forwards x-siwa-client-ip only when trusted, and strips spoofed value", async () => {
    const seen: Headers[] = [];
    const fetchFn = vi.fn(async (_u: unknown, init?: RequestInit) => {
      seen.push(new Headers(init?.headers));
      return Response.json({ ok: true });
    }) as unknown as typeof fetch;
    const req = () =>
      new Request("https://siwapalace.com/api/public/rooms", {
        headers: { "x-forwarded-for": "203.0.113.9", "x-siwa-client-ip": "6.6.6.6" },
      });
    await handleApiProxy(req(), { internalUrl: "http://backend:3001", fetchFn });
    expect(seen[0]?.get("x-siwa-client-ip")).toBeNull();
    const res = await handleApiProxy(req(), {
      internalUrl: "http://backend:3001",
      fetchFn,
      trustForwardedClientIp: true,
    });
    expect(seen[1]?.get("x-siwa-client-ip")).toBe("203.0.113.9");
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
  });
});

describe("api noindex + soft 404", () => {
  it("marks /api private even on production host", () => {
    const req = new Request("https://siwapalace.com/api/public/rooms");
    expect(isPrivatePath(req)).toBe(true);
    expect(securityHeaders(req, { APP_ENV: "production" }).get("x-robots-tag")).toContain(
      "noindex",
    );
  });
  it("unknown room ids are soft-404, known ids and UUIDs pass", () => {
    expect(isSoft404Path(new Request("https://siwapalace.com/rooms/nope-xyz"))).toBe(true);
    expect(isSoft404Path(new Request("https://siwapalace.com/rooms/preference-double"))).toBe(
      false,
    );
    expect(
      isSoft404Path(
        new Request("https://siwapalace.com/rooms/f12ebf5a-7392-4629-8a3c-fe60b3595a07"),
      ),
    ).toBe(false);
    expect(isSoft404Path(new Request("https://siwapalace.com/rooms"))).toBe(false);
  });
});

describe("csv formula injection", () => {
  it("guards formula triggers including after whitespace", () => {
    expect(csvCell("=2+2")).toBe(`"'=2+2"`);
    expect(csvCell("  @SUM(A1)")).toBe(`"'  @SUM(A1)"`);
    expect(csvCell("-cmd")).toBe(`"'-cmd"`);
    expect(csvCell("Normal name")).toBe(`"Normal name"`);
    expect(csvCell('a"b')).toBe(`"a""b"`);
    expect(toCsv([["=x", 1]])).toBe(`"'=x","1"\r\n`);
  });
});

describe("checkout idempotency across reload", () => {
  it("reuses the same key for the same stay until cleared", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    let n = 0;
    const mint = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
    const first = checkoutRequestId("stay-a", storage, mint);
    expect(checkoutRequestId("stay-a", storage, mint)).toBe(first);
    expect(checkoutRequestId("stay-b", storage, mint)).not.toBe(first);
    clearCheckoutRequestId("stay-a", storage);
    expect(checkoutRequestId("stay-a", storage, mint)).not.toBe(first);
  });
});

describe("sse reconnect jitter", () => {
  it("stays within half-to-full ceiling", () => {
    expect(reconnectDelayMs(0, () => 0)).toBe(1000);
    expect(reconnectDelayMs(0, () => 1)).toBe(2000);
    expect(reconnectDelayMs(10, () => 1)).toBe(30000);
    expect(reconnectDelayMs(10, () => 0)).toBe(15000);
  });
});
