import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { isAllowedApiRoute } from "@/lib/api/proxy.server";
import {
  apiDeletePasskey,
  apiListPasskeys,
  apiPasskeyStepUp,
  apiRegisterPasskey,
} from "@/lib/api/contracts";

const browserMocks = vi.hoisted(() => ({
  startRegistration: vi.fn(),
  startAuthentication: vi.fn(),
}));
vi.mock("@simplewebauthn/browser", () => browserMocks);

const usersPage = readFileSync("src/routes/_authenticated/admin.users.tsx", "utf8");
const accountSecurity = readFileSync("src/components/AccountSecurity.tsx", "utf8");

afterEach(() => {
  vi.restoreAllMocks();
  browserMocks.startRegistration.mockReset();
  browserMocks.startAuthentication.mockReset();
});

describe("admin passkey step-up contracts", () => {
  it("allows only the exact passkey routes through the proxy", () => {
    expect(isAllowedApiRoute("GET", "/api/me/passkeys")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/me/passkeys/register/options")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/me/passkeys/register/verify")).toBe(false);
    expect(isAllowedApiRoute("DELETE", "/api/me/passkeys/abc-123")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/reauth/passkey/start")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/reauth/passkey/complete")).toBe(false);
    // The Better Auth plugin sign-in surface stays unreachable.
    expect(isAllowedApiRoute("GET", "/api/auth/passkey/list-user-passkeys")).toBe(false);
    expect(isAllowedApiRoute("GET", "/api/auth/passkey/generate-authenticate-options")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/auth/passkey/verify-authentication")).toBe(false);
    expect(isAllowedApiRoute("POST", "/api/auth/passkey/delete-passkey")).toBe(false);
  });

  it("registers through options, browser ceremony and verify", async () => {
    browserMocks.startRegistration.mockResolvedValue({ id: "cred-1", type: "public-key" });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ options: { challenge: "c1" } }), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            passkey: {
              id: "pk-1",
              name: "Laptop",
              deviceType: "multiDevice",
              backedUp: true,
              transports: ["internal"],
              createdAt: "2026-12-20T00:00:00.000Z",
            },
          }),
          { status: 201 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    await expect(apiRegisterPasskey("Laptop")).resolves.toEqual({
      id: "pk-1",
      name: "Laptop",
      deviceType: "multiDevice",
      backedUp: true,
      transports: ["internal"],
      createdAt: "2026-12-20T00:00:00.000Z",
    });
    expect(browserMocks.startRegistration).toHaveBeenCalledWith({
      optionsJSON: { challenge: "c1" },
    });
    expect(fetchMock.mock.calls[0]?.[0]).toContain("/me/passkeys/register/options");
    expect(fetchMock.mock.calls[1]?.[0]).toContain("/me/passkeys/register/verify");
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      response: { id: "cred-1", type: "public-key" },
      name: "Laptop",
    });
  });

  it("lists and deletes own passkeys without key material", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            passkeys: [
              {
                id: "pk-1",
                name: null,
                deviceType: "singleDevice",
                backedUp: false,
                transports: [],
                createdAt: null,
                publicKey: "must-not-cross",
              },
            ],
            stepUpAvailable: true,
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const listed = await apiListPasskeys();
    expect(listed).toEqual([
      {
        id: "pk-1",
        name: null,
        deviceType: "singleDevice",
        backedUp: false,
        transports: [],
        createdAt: null,
      },
    ]);
    await apiDeletePasskey("pk-1");
    expect(fetchMock.mock.calls[1]?.[0]).toContain("/me/passkeys/pk-1");
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("DELETE");
  });

  it("mints a bound delete grant and an open_sudo grant through step-up", async () => {
    browserMocks.startAuthentication.mockResolvedValue({ id: "cred-1", type: "public-key" });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ challengeId: "ch-1", options: { challenge: "c1" } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            grant: "grant-1",
            purpose: "admin",
            providerId: "passkey",
            action: "delete_user",
            subjectId: "user-9",
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ challengeId: "ch-2", options: { challenge: "c2" } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            grant: "grant-2",
            purpose: "admin",
            providerId: "passkey",
            action: "open_sudo",
            subjectId: null,
          }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      apiPasskeyStepUp({ binding: { action: "delete_user", subjectId: "user-9" } }),
    ).resolves.toEqual({ grant: "grant-1", action: "delete_user", subjectId: "user-9" });
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toEqual({
      purpose: "admin",
      action: "delete_user",
      subjectId: "user-9",
    });
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual({
      challengeId: "ch-1",
      response: { id: "cred-1", type: "public-key" },
    });
    await expect(apiPasskeyStepUp({ binding: { action: "open_sudo" } })).resolves.toEqual({
      grant: "grant-2",
      action: "open_sudo",
      subjectId: null,
    });
    expect(JSON.parse(String(fetchMock.mock.calls[2]?.[1]?.body))).toEqual({
      purpose: "admin",
      action: "open_sudo",
    });
  });

  it("rejects a grant bound to a different target than requested", async () => {
    browserMocks.startAuthentication.mockResolvedValue({ id: "cred-1", type: "public-key" });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ challengeId: "ch-1", options: { challenge: "c1" } }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ grant: "grant-1", action: "delete_user", subjectId: "other" }),
          { status: 200 },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      apiPasskeyStepUp({ binding: { action: "delete_user", subjectId: "user-9" } }),
    ).rejects.toThrow();
  });

  it("offers passkey management to admins and passkey confirm on delete", () => {
    expect(accountSecurity).toContain("{isAdmin && <PasskeySettings />}");
    expect(usersPage).toContain("apiPasskeyStepUp");
    expect(usersPage).toContain('dc("passkeyConfirm")');
    // Deleting another admin binds delete_admin_user; a non-admin
    // delete binds delete_user. The dialog picks by target role.
    expect(usersPage).toContain('"delete_admin_user"');
    expect(usersPage).toContain("action: deleteAction");
    // Google stays as the fallback beside the passkey option.
    expect(usersPage).toContain('dc("googleConfirm")');
  });
});
