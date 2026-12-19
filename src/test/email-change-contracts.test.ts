import { afterEach, describe, expect, it, vi } from "vitest";

import {
  apiConfirmEmailChange,
  apiRequestEmailChange,
  apiStartGoogleReauth,
} from "@/lib/api/contracts";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";

/**
 * Verified email change (Instinct #68) client contract: the request
 * carries the bound reauth grant and stays pending until the new
 * mailbox confirms; only the two new routes cross the proxy.
 */

function mockFetch(handler: (url: string, init: RequestInit) => Response) {
  const fetchMock = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) =>
    handler(String(input), init),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("email change contracts", () => {
  it("requests a change with the bound grant and parses the pending state", async () => {
    const fetchMock = mockFetch((url, init) => {
      expect(url).toContain("/admin/users/user-9/email-change");
      expect(init.method).toBe("POST");
      expect(JSON.parse(String(init.body))).toEqual({ email: "new@example.com" });
      expect(new Headers(init.headers).get("x-reauth-grant")).toBe("grant-1");
      return Response.json(
        {
          ok: true,
          status: "pending_verification",
          email: "new@example.com",
          expiresAt: "2026-12-20T00:00:00.000Z",
        },
        { status: 202 },
      );
    });
    await expect(apiRequestEmailChange("user-9", "new@example.com", "grant-1")).resolves.toEqual({
      ok: true,
      status: "pending_verification",
      email: "new@example.com",
      expiresAt: "2026-12-20T00:00:00.000Z",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("confirms with the mailed token and parses revoked sessions", async () => {
    mockFetch((url, init) => {
      expect(url).toContain("/email-change/confirm");
      expect(JSON.parse(String(init.body))).toEqual({ token: "token-123" });
      return Response.json({
        ok: true,
        email: "new@example.com",
        emailVerified: true,
        sessionsRevoked: 2,
      });
    });
    await expect(apiConfirmEmailChange("token-123")).resolves.toEqual({
      ok: true,
      email: "new@example.com",
      emailVerified: true,
      sessionsRevoked: 2,
    });
  });

  it("starts Google reauth with a sensitive purpose for staff self-service", async () => {
    mockFetch((url, init) => {
      expect(url).toContain("/reauth/google/start");
      expect(JSON.parse(String(init.body))).toEqual({
        purpose: "sensitive",
        action: "change_email",
        subjectId: "user-9",
      });
      return Response.json({ challenge: "challenge-1" });
    });
    await expect(
      apiStartGoogleReauth({ action: "change_email", subjectId: "user-9" }, "sensitive"),
    ).resolves.toBe("challenge-1");
  });

  it("allowlists only the exact email-change routes through the proxy", () => {
    expect(isAllowedApiRoute("POST", "/api/admin/users/user-9/email-change")).toBe(true);
    expect(isAllowedApiRoute("POST", "/api/email-change/confirm")).toBe(true);
    expect(isAllowedApiRoute("GET", "/api/email-change/confirm")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/admin/users/user-9/email-change/extra")).toBe(false);
    // Better Auth's own change-email stays unreachable.
    expect(isAllowedApiRoute("POST", "/api/auth/change-email")).toBe(false);
  });
});
