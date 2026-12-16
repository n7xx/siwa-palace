import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch, apiJson, buildApiUrl, resolveApiBasePath } from "@/lib/api";

describe("resolveApiBasePath", () => {
  it("defaults to /api when unset or empty", () => {
    expect(resolveApiBasePath(undefined)).toBe("/api");
    expect(resolveApiBasePath(null)).toBe("/api");
    expect(resolveApiBasePath("")).toBe("/api");
    expect(resolveApiBasePath("   ")).toBe("/api");
  });

  it("accepts same-origin absolute paths and normalizes trailing slashes", () => {
    expect(resolveApiBasePath("/api")).toBe("/api");
    expect(resolveApiBasePath("/api/")).toBe("/api");
    expect(resolveApiBasePath("/v1/api")).toBe("/v1/api");
  });

  it("rejects anything that could leave the origin, failing safe to /api", () => {
    expect(resolveApiBasePath("https://backend.example.com")).toBe("/api");
    expect(resolveApiBasePath("//backend.example.com")).toBe("/api");
    expect(resolveApiBasePath("api")).toBe("/api");
    expect(resolveApiBasePath("/api\\@backend.example.com")).toBe("/api");
    expect(resolveApiBasePath("/api?next=/admin")).toBe("/api");
    expect(resolveApiBasePath("/api#fragment")).toBe("/api");
    expect(resolveApiBasePath("/../api")).toBe("/api");
    expect(resolveApiBasePath("/")).toBe("/api");
  });
});

describe("buildApiUrl", () => {
  it("joins paths under the base path, keeping query strings", () => {
    expect(buildApiUrl("/bookings", "/api")).toBe("/api/bookings");
    expect(buildApiUrl("/rooms?checkIn=2027-01-01", "/api")).toBe("/api/rooms?checkIn=2027-01-01");
  });

  it("throws on absolute or protocol-relative URLs instead of bypassing the boundary", () => {
    expect(() => buildApiUrl("https://backend.example.com/bookings")).toThrow(TypeError);
    expect(() => buildApiUrl("//backend.example.com/bookings")).toThrow(TypeError);
    expect(() => buildApiUrl("bookings")).toThrow(TypeError);
  });
});

describe("apiFetch / apiJson", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends same-origin credentials and a JSON body to the relative API path", async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(apiJson("/bookings", { json: { roomId: "r1" } })).resolves.toEqual({
      ok: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/bookings");
    expect(init.credentials).toBe("same-origin");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(JSON.stringify({ roomId: "r1" }));
    expect(new Headers(init.headers).get("Content-Type")).toBe("application/json");
  });

  it("resolves undefined for 204 responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 })),
    );
    await expect(apiJson("/session", { method: "DELETE" })).resolves.toBeUndefined();
  });

  it("throws ApiError with status, code, and message from the error envelope", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json(
          { error: { code: "room_unavailable", message: "Room is not available" } },
          { status: 409 },
        ),
      ),
    );

    const failure = await apiJson("/bookings", { json: {} }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).status).toBe(409);
    expect((failure as ApiError).code).toBe("room_unavailable");
    expect((failure as ApiError).message).toBe("Room is not available");
  });

  it("still returns the raw Response through apiFetch for non-JSON callers", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("plain", { status: 200 })),
    );
    const response = await apiFetch("/health");
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toBe("plain");
  });
});
