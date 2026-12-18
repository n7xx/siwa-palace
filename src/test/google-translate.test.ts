import { describe, expect, it, vi } from "vitest";
import { translateWithGoogle } from "@/lib/google-translate";
import { reconnectDelayMs } from "@/lib/backend/realtime";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("dashboard translation goes through the same-origin proxy", () => {
  it("posts once to /api/admin/translate and keeps every answer", async () => {
    const fake = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("/api/admin/translate");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({
        text: "غرفة",
        source: "ar",
        targets: ["fr", "ja"],
      });
      return reply(200, {
        translations: { fr: "Chambre", ja: "部屋" },
        failed: [],
        rateLimited: false,
      });
    }) as unknown as typeof fetch;
    const r = await translateWithGoogle("غرفة", "ar", ["fr", "ja"], fake);
    expect(r.translations).toEqual({ fr: "Chambre", ja: "部屋" });
    expect(r.failed).toEqual([]);
  });

  it("keeps a partial answer and names the languages that stayed empty", async () => {
    const fake = (async () =>
      reply(200, {
        translations: { fr: "Chambre" },
        failed: ["ja"],
        rateLimited: true,
      })) as typeof fetch;
    const r = await translateWithGoogle("غرفة", "ar", ["fr", "ja"], fake);
    expect(r.translations).toEqual({ fr: "Chambre" });
    expect(r.failed).toEqual(["ja"]);
    expect(r.rateLimited).toBe(true);
  });

  it("retries once after a network failure", async () => {
    let calls = 0;
    const fake = (async () => {
      calls++;
      if (calls === 1) throw new Error("offline");
      return reply(200, { translations: { fr: "Chambre" }, failed: [], rateLimited: false });
    }) as typeof fetch;
    const r = await translateWithGoogle("غرفة", "ar", ["fr"], fake);
    expect(calls).toBe(2);
    expect(r.translations["fr"]).toBe("Chambre");
  });

  it("never calls Google directly from the browser", async () => {
    const urls: string[] = [];
    const fake = (async (url: string) => {
      urls.push(url);
      return reply(500, null);
    }) as typeof fetch;
    const r = await translateWithGoogle("غرفة", "ar", ["fr"], fake);
    expect(urls.every((url) => url.startsWith("/api/"))).toBe(true);
    expect(r.failed).toEqual(["fr"]);
  });
});

describe("live dashboard reconnects by itself", () => {
  it("retries after 2s, then waits longer, never more than 30s", () => {
    expect(reconnectDelayMs(0, () => 1)).toBe(2000);
    expect(reconnectDelayMs(1, () => 1)).toBe(4000);
    expect(reconnectDelayMs(10, () => 1)).toBe(30000);
    expect(reconnectDelayMs(0, () => 0)).toBe(1000);
  });
});
