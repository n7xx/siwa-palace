import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/client";
import { resolveIndependentApiEnabled } from "@/lib/api/config";
import {
  apiAcceptInvitation,
  apiBootstrapClaim,
  apiCreateInvitation,
  apiDashboard,
  apiDeleteContactMessage,
  apiLinkSocialUrl,
  apiListAllAdminReservations,
  apiListAllContactMessages,
  apiListContactMessages,
  apiListLinkedAccounts,
  apiReauth,
  apiResendInvitation,
  apiResendPendingInvitations,
  apiRevokeAllSessions,
  apiRevokeRole,
  apiRevokeUserSessions,
  apiSetPassword,
  apiSignInEmail,
  apiSignStorageObject,
  apiSocialSignInUrl,
  apiSubmitContact,
  apiUnlinkAccount,
  fetchApiMe,
  parseApiMe,
  storageObjectIdFromRef,
} from "@/lib/api/contracts";
import { fetchApiBookingData, fetchApiSiteData } from "@/lib/api/public-data";
import { mapApiMyReservation } from "@/lib/api/mappers";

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

describe("cutover flag", () => {
  it("only the exact string 'true' enables the independent API", () => {
    expect(resolveIndependentApiEnabled("true")).toBe(true);
    for (const raw of [undefined, null, "", "1", "yes", "TRUE", " true", "false"]) {
      expect(resolveIndependentApiEnabled(raw)).toBe(false);
    }
  });
});

describe("parseApiMe / fetchApiMe", () => {
  const me = {
    user: { id: "u1", email: "guest@example.com", emailVerified: true },
    roles: ["staff"],
    providers: ["credential", "google"],
    profile: {
      full_name: "Guest",
      phone: "",
      country: "EG",
      avatar_url: "",
      job_title: "",
      department: "",
      bio: "",
    },
  };

  it("parses a well-formed identity", () => {
    expect(parseApiMe(me)).toEqual(me);
  });

  it("parses the anonymous session probe as null", () => {
    expect(parseApiMe({ user: null, roles: [], providers: [], profile: null })).toBeNull();
    expect(() => parseApiMe({ user: null, roles: ["admin"], providers: [] })).toThrow(ApiError);
  });

  it("rejects malformed identities instead of trusting them", () => {
    expect(() => parseApiMe({ user: { id: 1 }, roles: [], providers: [] })).toThrow(ApiError);
    expect(() => parseApiMe({ ...me, roles: ["superuser"] })).toThrow(ApiError);
    expect(() => parseApiMe(null)).toThrow(ApiError);
  });

  it("returns null on 401 and surfaces other failures", async () => {
    mockFetch(() => Response.json({ error: "unauthorized" }, { status: 401 }));
    await expect(fetchApiMe()).resolves.toBeNull();
    mockFetch(() => Response.json({ error: "internal_error" }, { status: 500 }));
    await expect(fetchApiMe()).rejects.toMatchObject({ status: 500, code: "internal_error" });
  });
});

describe("auth contracts", () => {
  it("signs in through Better Auth with same-origin credentials", async () => {
    const fetchMock = mockFetch(() =>
      Response.json({
        token: "session-token-never-stored",
        user: { id: "u1", email: "a@b.co", emailVerified: false },
      }),
    );
    await expect(apiSignInEmail("a@b.co", "password-password")).resolves.toEqual({
      id: "u1",
      email: "a@b.co",
      emailVerified: false,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/sign-in/email");
    expect(init.credentials).toBe("same-origin");
    expect(JSON.parse(String(init.body))).toEqual({
      email: "a@b.co",
      password: "password-password",
    });
  });

  it("accepts only https provider URLs for social sign-in", async () => {
    mockFetch(() => Response.json({ url: "https://accounts.google.com/o/oauth2/v2/auth?x=1" }));
    await expect(
      apiSocialSignInUrl(
        "google",
        "https://hotel.example/auth/callback",
        "https://hotel.example/auth/callback?error=provider",
      ),
    ).resolves.toContain("https://accounts.google.com/");
    mockFetch(() => Response.json({ url: "javascript:alert(1)" }));
    await expect(
      apiSocialSignInUrl(
        "google",
        "https://hotel.example/auth/callback",
        "https://hotel.example/auth/callback?error=provider",
      ),
    ).rejects.toBeInstanceOf(ApiError);
  });
});

describe("apiDashboard", () => {
  it("parses counts and the Cairo business date, dropping a malformed date", async () => {
    mockFetch(() =>
      Response.json({
        businessDate: "2026-12-17",
        counts: { pending_reservations: 2, new_messages: "3" },
      }),
    );
    await expect(apiDashboard()).resolves.toEqual({
      businessDate: "2026-12-17",
      counts: { pending_reservations: 2, new_messages: 3 },
    });
    mockFetch(() => Response.json({ businessDate: "yesterday", counts: {} }));
    await expect(apiDashboard()).resolves.toEqual({ counts: {} });
  });
});

describe("admin contracts", () => {
  it("sends the reauth grant header for privileged role revocation", async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith("/reauth")
        ? Response.json({ grant: "grant-1", expiresIn: 120, purpose: "admin" })
        : Response.json({ ok: true }),
    );
    const grant = await apiReauth("password-password", "admin");
    await apiRevokeRole("u2", "staff", grant);
    const [, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(new Headers(init.headers).get("x-reauth-grant")).toBe("grant-1");
    expect(JSON.parse(String(init.body))).toEqual({ userId: "u2", role: "staff" });
  });

  it("creates invitations and accepts them explicitly", async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith("/admin/invitations")
        ? Response.json(
            {
              id: "i1",
              email: "s@hotel.example",
              role: "staff",
              delivery: { status: "sent" },
              expiresAt: "2027-01-01",
            },
            { status: 201 },
          )
        : Response.json({ ok: true, role: "staff" }),
    );
    const sent = await apiCreateInvitation("s@hotel.example", "staff");
    expect(sent).toMatchObject({ delivery: { status: "sent" } });
    expect(sent.token).toBeUndefined();
    await expect(apiAcceptInvitation("raw-token")).resolves.toBe("staff");
    const [, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toEqual({ token: "raw-token", accept: true });
  });

  it("resends one and all pending invitations on the environment origin", async () => {
    const row = {
      id: "i9",
      email: "s@hotel.example",
      role: "admin",
      environment: "staging",
      origin: "https://staging.siwapalace.com",
      delivery: { status: "sent" },
      expiresAt: "2027-01-01",
    };
    const fetchMock = mockFetch((url) =>
      url.endsWith("/admin/invitations/resend-pending")
        ? Response.json({
            ok: true,
            environment: "staging",
            origin: "https://staging.siwapalace.com",
            totalPending: 1,
            resent: 1,
            sent: 1,
            manual: 0,
            skippedAdmin: 2,
            remaining: 0,
            results: [row],
          })
        : Response.json(row),
    );
    await expect(apiResendInvitation("i9", "grant-create")).resolves.toMatchObject({
      origin: "https://staging.siwapalace.com",
      delivery: { status: "sent" },
    });
    await expect(apiResendPendingInvitations()).resolves.toMatchObject({
      origin: "https://staging.siwapalace.com",
      resent: 1,
      sent: 1,
      skippedAdmin: 2,
      results: [{ id: "i9" }],
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/admin/invitations/i9/resend");
    const [, resendInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(new Headers(resendInit.headers).get("x-reauth-grant")).toBe("grant-create");
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("/admin/invitations/resend-pending");
  });

  it("sets the first Siwa password through the set-password contract", async () => {
    const fetchMock = mockFetch(() => Response.json({ ok: true, revokedOtherSessions: 2 }));
    await expect(apiSetPassword("Tr7!mango-river-42", "Tr7!mango-river-42")).resolves.toEqual({
      ok: true,
      revokedOtherSessions: 2,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/me/set-password");
    expect(JSON.parse(String(init.body))).toEqual({
      password: "Tr7!mango-river-42",
      confirmPassword: "Tr7!mango-river-42",
    });
    mockFetch(() => Response.json({ ok: false }));
    await expect(apiSetPassword("Tr7!mango-river-42", "Tr7!mango-river-42")).rejects.toThrow();
  });

  it("spends a create_user grant only for admin invitations", async () => {
    const fetchMock = mockFetch((url, init) => {
      const body = JSON.parse(String(init.body)) as { email: string; role: string };
      return Response.json(
        {
          id: "i-admin",
          email: body.email,
          role: body.role,
          delivery: { status: "sent" },
          expiresAt: "2027-01-01",
        },
        { status: 201 },
      );
    });
    await apiCreateInvitation("a@hotel.example", "admin", "grant-create");
    await apiCreateInvitation("s@hotel.example", "staff");
    const [, adminInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const [, staffInit] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(new Headers(adminInit.headers).get("x-reauth-grant")).toBe("grant-create");
    expect(new Headers(staffInit.headers).get("x-reauth-grant")).toBeNull();
  });

  it("mints and spends a revoke_sessions grant bound to the target", async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith("/reauth")
        ? Response.json({ grant: "grant-revoke", action: "revoke_sessions", subjectId: "u9" })
        : Response.json({ ok: true }),
    );
    const grant = await apiReauth("own-password-123", "admin", undefined, {
      action: "revoke_sessions",
      subjectId: "u9",
    });
    await apiRevokeUserSessions("u9", grant);
    const [, reauthInit] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(reauthInit.body))).toEqual({
      password: "own-password-123",
      purpose: "admin",
      action: "revoke_sessions",
      subjectId: "u9",
    });
    const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toContain("/admin/users/u9/revoke-sessions");
    expect(new Headers(init.headers).get("x-reauth-grant")).toBe("grant-revoke");
  });

  it("keeps the manual token fallback and rejects malformed delivery", async () => {
    mockFetch(() =>
      Response.json(
        {
          id: "i2",
          email: "s@hotel.example",
          role: "admin",
          token: "manual-token",
          delivery: { status: "manual", reason: "send_failed" },
          expiresAt: "2027-01-01",
        },
        { status: 201 },
      ),
    );
    await expect(apiCreateInvitation("s@hotel.example", "admin")).resolves.toMatchObject({
      token: "manual-token",
      delivery: { status: "manual", reason: "send_failed" },
    });
    // A token must never surface after a successful email send.
    mockFetch(() =>
      Response.json(
        {
          id: "i3",
          email: "s@hotel.example",
          role: "staff",
          token: "must-not-surface",
          delivery: { status: "sent" },
          expiresAt: "2027-01-01",
        },
        { status: 201 },
      ),
    );
    expect((await apiCreateInvitation("s@hotel.example", "staff")).token).toBeUndefined();
    mockFetch(() =>
      Response.json(
        {
          id: "i4",
          email: "s@hotel.example",
          role: "staff",
          delivery: { status: "manual", reason: "provider_exploded" },
          expiresAt: "2027-01-01",
        },
        { status: 201 },
      ),
    );
    await expect(apiCreateInvitation("s@hotel.example", "staff")).rejects.toBeInstanceOf(ApiError);
  });

  it("validates contact message rows and statuses", async () => {
    mockFetch(() =>
      Response.json({
        messages: [
          {
            id: "m1",
            name: "Guest",
            email: "g@example.com",
            phone: "",
            subject: "Stay",
            message: "Hello there, a question.",
            status: "new",
            created_at: "2026-12-16T00:00:00Z",
          },
        ],
      }),
    );
    await expect(apiListContactMessages()).resolves.toHaveLength(1);
    mockFetch(() =>
      Response.json({
        messages: [
          {
            id: "m1",
            name: "Guest",
            email: "g@example.com",
            phone: "",
            subject: "Stay",
            message: "Hello there, a question.",
            status: "read",
            created_at: "2026-12-16T00:00:00Z",
            account_linked: true,
            booking_reference: "SP-9Y7NZW",
            reply_count: 1,
            last_reply_at: "2026-12-29T18:23:00Z",
            replies: [
              {
                id: "r1",
                body: "Dear guest, here is the exact reply text.",
                sender_name: "Nashaat",
                account_linked: true,
                email_status: "sent",
                email_sent_at: "2026-12-29T18:23:05Z",
                created_at: "2026-12-29T18:23:00Z",
              },
              { id: "r2", body: "" },
              "bogus",
            ],
          },
        ],
      }),
    );
    const [withReplies] = await apiListContactMessages();
    expect(withReplies?.replies).toEqual([
      {
        id: "r1",
        body: "Dear guest, here is the exact reply text.",
        sender_name: "Nashaat",
        account_linked: true,
        email_status: "sent",
        email_sent_at: "2026-12-29T18:23:05Z",
        created_at: "2026-12-29T18:23:00Z",
      },
    ]);
    mockFetch(() => Response.json({ messages: [{ id: "m1", status: "bogus" }] }));
    await expect(apiListContactMessages()).rejects.toBeInstanceOf(ApiError);
  });

  it("deletes a contact message through the independent backend", async () => {
    const calls: Array<{ url: string; method?: string | undefined }> = [];
    mockFetch((url, init) => {
      calls.push({ url, method: init.method });
      return Response.json({ ok: true });
    });
    await expect(apiDeleteContactMessage("m 1")).resolves.toBeUndefined();
    expect(calls).toEqual([{ url: "/api/admin/contact-messages/m%201", method: "DELETE" }]);
  });

  it("maps backend denial codes from the { error: code } envelope", async () => {
    mockFetch(() => Response.json({ error: "captcha_not_configured" }, { status: 503 }));
    await expect(
      apiSubmitContact({
        name: "Guest",
        email: "g@example.com",
        phone: "",
        subject: "Stay",
        message: "Hello there, a question.",
        captchaToken: "token",
        clientRequestId: "00000000-0000-4000-8000-000000000000",
      }),
    ).rejects.toMatchObject({ status: 503, code: "captcha_not_configured" });
  });
});

describe("public data mapping", () => {
  it("maps the site projection onto StoreData with published content only", async () => {
    mockFetch(() =>
      Response.json({
        content: [
          { key: "home.intro", title: { en: "Welcome" }, body: { en: "Body" }, sort_order: 1 },
        ],
        faqs: [{ id: "f1", question: { en: "Q" }, answer: { en: "A" }, sort_order: 1 }],
        gallery: [
          {
            id: "g1",
            url: "/placeholder.svg",
            type: "image",
            category: "property",
            caption: { en: "Hotel photographs" },
            alt: "Hotel photographs",
            sort_order: 1,
            is_placeholder: true,
          },
        ],
        settings: {
          deposit_percent: "20",
          children_enabled: true,
          max_occupancy_per_room: 3,
          contact_address: "Siwa",
          contact_map_url: "",
          cancellation_policy: { en: "Flexible" },
        },
      }),
    );
    const site = await fetchApiSiteData();
    expect(site.content[0]).toMatchObject({
      id: "home.intro",
      key: "home.intro",
      status: "published",
    });
    expect(site.faqs[0]?.status).toBe("published");
    expect(site.gallery[0]?.isPlaceholder).toBe(true);
    expect(site.gallery[0]?.caption.en).not.toBe("Hotel photographs");
    expect(site.settings).not.toHaveProperty("demoRates");
    expect(site.settings.depositPercent).toBe(20);
    // Not in the contract: stays empty rather than invented.
    expect(site.settings.contact.email).toBe("");
  });

  it("keeps an uploaded visible gallery item renderable on the public website", async () => {
    const signedUrl =
      "/api/storage/objects/123e4567-e89b-12d3-a456-426614174000/download?exp=1893456000&sig=abc-DEF_123";
    mockFetch(() =>
      Response.json({
        content: [],
        faqs: [],
        gallery: [
          {
            id: "g-uploaded",
            url: signedUrl,
            storage_object_id: "123e4567-e89b-12d3-a456-426614174000",
            type: "image",
            category_id: "cat-rooms",
            category_slug: "rooms",
            category: "rooms",
            caption: { en: "Exam" },
            alt: "Exam",
            sort_order: 1,
            is_placeholder: false,
          },
        ],
        galleryCategories: [
          {
            id: "cat-rooms",
            slug: "rooms",
            name: { en: "Rooms", ar: "الغرف" },
            description: { en: "Room photographs" },
            sort_order: 50,
          },
        ],
        settings: null,
      }),
    );
    const site = await fetchApiSiteData();
    expect(site.gallery[0]).toMatchObject({
      url: signedUrl,
      visible: true,
      isPlaceholder: false,
      categoryId: "cat-rooms",
      category: "rooms",
    });
    expect(site.galleryCategories).toEqual([
      expect.objectContaining({
        id: "cat-rooms",
        slug: "rooms",
        active: true,
        order: 50,
      }),
    ]);
    expect(site.galleryCategories[0]?.name.ar).toBe("الغرف");
  });

  it("maps public rooms and staff reservations onto BookingData", async () => {
    mockFetch((url) =>
      url.includes("/admin/physical-rooms")
        ? Response.json({
            items: [
              {
                id: "room1",
                category_id: "c1",
                label: "101",
                active: true,
                status: "in_service",
                notes: "",
              },
            ],
            limit: 100,
            offset: 0,
          })
        : url.includes("/admin/payments")
          ? Response.json({
              items: [
                {
                  id: "pay1",
                  reservation_id: "res1",
                  kind: "payment",
                  amount_minor: 100000,
                  currency: "USD" as const,
                  status: "succeeded",
                  base_amount_minor: 100000,
                  exchange_rate: 1,
                  created_at: "2026-12-16T00:00:00Z",
                  method: "cash",
                  note: "",
                  recorded_by: null,
                },
              ],
              limit: 100,
              offset: 0,
            })
          : url.includes("/admin/room-categories")
            ? Response.json({
                items: [
                  {
                    id: "c1",
                    name: { en: "Room" },
                    description: { en: "Desc" },
                    max_occupancy: 2,
                    beds: "1 queen",
                    amenities: ["wifi"],
                    photos: [],
                    active: true,
                  },
                ],
                limit: 100,
                offset: 0,
              })
            : url.includes("/admin/rate-plans")
              ? Response.json({
                  items: [
                    {
                      id: "r1",
                      category_id: "c1",
                      name: { en: "Flexible" },
                      nightly_rate_minor: 150000,
                      cancellation: "flexible",
                      payment: "pay_at_property",
                      deposit_percent: 0,
                      min_nights: 1,
                      max_nights: 30,
                      seasonal_rates: [],
                      active: true,
                    },
                  ],
                  limit: 100,
                  offset: 0,
                })
              : url.includes("/admin/inventory-blocks")
                ? Response.json({ items: [], limit: 100, offset: 0 })
                : url.endsWith("/public/rooms")
                  ? Response.json({
                      categories: [
                        {
                          id: "c1",
                          name: { en: "Room" },
                          description: { en: "Desc" },
                          max_occupancy: 2,
                          beds: "1 queen",
                          amenities: ["wifi"],
                          photos: [],
                          sort_order: 1,
                          ratePlans: [
                            {
                              id: "r1",
                              category_id: "c1",
                              name: { en: "Flexible" },
                              nightly_rate_minor: "150000",
                              cancellation: "flexible",
                              payment: "pay_at_property",
                              deposit_percent: "0",
                              min_nights: 1,
                              max_nights: 30,
                              seasonal_rates: [],
                            },
                          ],
                        },
                      ],
                    })
                  : Response.json({
                      reservations: [
                        {
                          id: "res1",
                          reference: "SP-ABC123",
                          category_id: "c1",
                          room_id: null,
                          rate_plan_id: "r1",
                          check_in: "2027-01-10",
                          check_out: "2027-01-12",
                          nights: 2,
                          rooms: 1,
                          adults: 2,
                          children: 0,
                          guest_name: "Guest",
                          guest_email: "g@example.com",
                          guest_phone: "",
                          guest_country: "",
                          guest_arrival_time: "",
                          guest_requests: "",
                          guest_user_id: "u1",
                          status: "confirmed",
                          price: { currency: "USD" as const, totalMinor: 300000 },
                          rate_plan_snapshot: {
                            name: { en: "Flexible" },
                            cancellation: "flexible",
                            payment: "pay_at_property",
                          },
                          notes: "",
                          assigned_to: null,
                          source: "website",
                          created_at: "2026-12-16T00:00:00Z",
                          updated_at: "2026-12-16T00:00:00Z",
                        },
                      ],
                    }),
    );
    const data = await fetchApiBookingData(true);
    expect(data.categories).toHaveLength(1);
    expect(data.ratePlans[0]?.nightlyRateMinor).toBe(150000);
    expect(data.reservations[0]).toMatchObject({
      reference: "SP-ABC123",
      guestUserId: "u1",
      status: "confirmed",
    });
    // Staff-readable catalog and payments: real rows, not fabricated.
    expect(data.rooms).toMatchObject([{ id: "room1", label: "101" }]);
    expect(data.payments).toMatchObject([{ id: "pay1", amountMinor: 100000 }]);
  });

  it("maps a guest reservation with its real snapshot and payment summary", () => {
    const reservation = mapApiMyReservation(
      {
        id: "res1",
        reference: "SP-ABC123",
        category_id: "c1",
        check_in: "2027-01-10",
        check_out: "2027-01-12",
        nights: 2,
        rooms: 1,
        adults: 2,
        children: 0,
        status: "confirmed",
        price: { currency: "USD" as const, totalMinor: 300000 },
        rate_plan_snapshot: {
          name: { en: "Flexible" },
          cancellation: "non_refundable",
          payment: "deposit",
        },
        payment: {
          collectedMinor: 100000,
          refundedMinor: 0,
          netMinor: 100000,
          outstandingMinor: 200000,
        },
        created_at: "2026-12-16T00:00:00Z",
      },
      "guest@example.com",
    );
    expect(reservation.guest.email).toBe("guest@example.com");
    expect(reservation.price.totalMinor).toBe(300000);
    expect(reservation.ratePlanSnapshot.cancellation).toBe("non_refundable");
    expect(reservation.ratePlanSnapshot.payment).toBe("deposit");
  });
});

describe("booking contracts", () => {
  it("creates a public reservation without client price or status", async () => {
    const { apiCreateReservation } = await import("@/lib/api/contracts");
    const fetchMock = mockFetch(() =>
      Response.json(
        {
          id: "res1",
          reference: "SP-ABC123",
          email: "g@example.com",
          status: "pending",
          price: { totalMinor: 300000 },
          created: true,
          replay: false,
        },
        { status: 201 },
      ),
    );
    const created = await apiCreateReservation({
      clientRequestId: "00000000-0000-4000-8000-000000000000",
      stay: {
        categoryId: "c1",
        ratePlanId: "r1",
        checkIn: "2027-01-10",
        checkOut: "2027-01-12",
        rooms: 1,
        adults: 2,
        children: 0,
      },
      guest: {
        name: "Guest",
        email: "g@example.com",
        phone: "",
        country: "",
        arrivalTime: "",
        requests: "",
      },
      captchaToken: "token",
    });
    expect(created.reference).toBe("SP-ABC123");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).not.toHaveProperty("price");
    expect(body).not.toHaveProperty("status");
    expect(body["captchaToken"]).toBe("token");
  });

  it("maps lookup payloads onto the guest view with payments", async () => {
    const { apiLookupReservation } = await import("@/lib/api/contracts");
    const { mapApiGuestView } = await import("@/lib/api/mappers");
    mockFetch(() =>
      Response.json({
        reservation: {
          id: "res1",
          reference: "SP-ABC123",
          category_id: "c1",
          rate_plan_id: "r1",
          check_in: "2027-01-10",
          check_out: "2027-01-12",
          nights: 2,
          rooms: 1,
          adults: 2,
          children: 0,
          guest_name: "Guest",
          guest_email: "g@example.com",
          status: "confirmed",
          price: { currency: "USD" as const, totalMinor: 300000, depositMinor: 0 },
          rate_plan_snapshot: {
            name: { en: "Flexible" },
            cancellation: "flexible",
            payment: "pay_at_property",
          },
          source: "website",
          created_at: "2026-12-16T00:00:00Z",
          updated_at: "2026-12-16T00:00:00Z",
        },
        payments: [
          {
            id: "p1",
            reservation_id: "res1",
            kind: "payment",
            amount_minor: "100000",
            currency: "USD" as const,
            status: "succeeded",
            method: "cash",
            base_amount_minor: "100000",
            exchange_rate: "1",
            created_at: "2026-12-16T00:00:00Z",
          },
        ],
        category: { id: "c1", name: { en: "Room" }, photos: [] },
        cancellable: true,
      }),
    );
    const view = await mapApiGuestView(
      await apiLookupReservation("SP-ABC123", { email: "g@example.com" }),
    );
    expect(view.reservation.reference).toBe("SP-ABC123");
    expect(view.payments[0]?.amountMinor).toBe(100000);
    expect(view.category?.id).toBe("c1");
  });

  it("sends exactly one lookup proof: phone last-4 or signed token", async () => {
    const { apiLookupReservation, apiRequestCancellation } = await import("@/lib/api/contracts");
    const bodies: Array<Record<string, unknown>> = [];
    mockFetch((url, init) => {
      bodies.push(JSON.parse(String(init.body)) as Record<string, unknown>);
      if (String(url).includes("cancellation-request")) {
        return Response.json({
          requestId: "11111111-1111-4111-8111-111111111111",
          kind: "cancellation",
          status: "pending",
          replay: false,
          reference: "SP-ABC123",
          reservationStatus: "confirmed",
          requestedCheckIn: null,
          requestedCheckOut: null,
          available: null,
          oldTotalMinor: null,
          newTotalMinor: null,
          priceDifferenceMinor: null,
        });
      }
      return Response.json({
        reservation: { id: "res1", reference: "SP-ABC123" },
        payments: [],
        category: null,
        cancellable: false,
        changeRequestable: false,
      });
    });
    await apiLookupReservation("SP-ABC123", { phoneLast4: "4567" });
    await apiLookupReservation("SP-ABC123", { token: "1893456000.signature" });
    const requested = await apiRequestCancellation(
      "SP-ABC123",
      { token: "1893456000.signature" },
      "22222222-2222-4222-8222-222222222222",
    );
    expect(requested.status).toBe("pending");
    expect(requested.reservationStatus).toBe("confirmed");
    expect(bodies).toEqual([
      { reference: "SP-ABC123", phoneLast4: "4567" },
      { reference: "SP-ABC123", token: "1893456000.signature" },
      {
        reference: "SP-ABC123",
        token: "1893456000.signature",
        clientRequestId: "22222222-2222-4222-8222-222222222222",
      },
    ]);
  });

  it("requests a 365-night window and synthesizes exact visitor availability", async () => {
    const addDays = (date: string, days: number) => {
      const value = new Date(`${date}T00:00:00Z`);
      value.setUTCDate(value.getUTCDate() + days);
      return value.toISOString().slice(0, 10);
    };
    let requestedFrom = "";
    let requestedTo = "";
    mockFetch((url) => {
      if (!url.includes("/public/availability")) {
        return Response.json({
          categories: [
            {
              id: "c1",
              name: { en: "Room" },
              description: {},
              max_occupancy: 2,
              beds: "",
              amenities: [],
              photos: [],
              inventory: 3,
              ratePlans: [],
            },
          ],
          bookingSettings: null,
        });
      }
      const params = new URLSearchParams(url.split("?")[1]);
      requestedFrom = params.get("from") ?? "";
      requestedTo = params.get("to") ?? "";
      return Response.json({
        from: requestedFrom,
        to: requestedTo,
        availability: [
          {
            categoryId: "c1",
            nights: [
              { date: requestedFrom, availableRooms: 3 },
              // Well beyond the old 92-night window: a long booking still
              // reduces availability there.
              { date: addDays(requestedFrom, 200), availableRooms: 1 },
              { date: addDays(requestedFrom, 364), availableRooms: 2 },
            ],
          },
        ],
      });
    });
    const { fetchApiBookingData } = await import("@/lib/api/public-data");
    const { categoryAvailability } = await import("@/lib/booking/engine");
    const data = await fetchApiBookingData(false);
    const requestedNights =
      (Date.parse(`${requestedTo}T00:00:00Z`) - Date.parse(`${requestedFrom}T00:00:00Z`)) /
      86_400_000;
    expect(requestedNights).toBe(365);
    expect(data.rooms).toHaveLength(3);
    expect(
      categoryAvailability(data, "c1", addDays(requestedFrom, 200), addDays(requestedFrom, 201)),
    ).toBe(1);
    expect(
      categoryAvailability(data, "c1", addDays(requestedFrom, 364), addDays(requestedFrom, 365)),
    ).toBe(2);
  });
});

describe("admin diff persistence", () => {
  it("remaps server ids for dependents created in the same diff", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    mockFetch((url, init) => {
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      calls.push([url, body]);
      if (url.endsWith("/admin/room-categories")) {
        return Response.json({ item: { id: "server-cat" } }, { status: 201 });
      }
      return Response.json({ item: { id: "server-room" } }, { status: 201 });
    });
    const { persistApiBookingDiff } = await import("@/lib/api/admin-data");
    const { emptyBookingData } = await import("@/lib/booking/seed");
    const before = emptyBookingData();
    const after = {
      ...before,
      categories: [
        {
          id: "client-cat",
          name: { en: "Room" } as never,
          description: {} as never,
          maxOccupancy: 2,
          beds: "",
          amenities: [],
          photos: [],
          active: true,
        },
      ],
      rooms: [{ id: "client-room", categoryId: "client-cat", label: "101", active: true }],
    };
    await persistApiBookingDiff(before, after);
    expect(calls[1]?.[0]).toContain("/admin/physical-rooms");
    expect(calls[1]?.[1]["categoryId"]).toBe("server-cat");
  });

  it("refuses unsupported reservation edits before writing", async () => {
    const fetchMock = mockFetch(() => Response.json({ ok: true }));
    const { persistApiBookingDiff } = await import("@/lib/api/admin-data");
    const { emptyBookingData } = await import("@/lib/booking/seed");
    const reservation = {
      id: "res1",
      reference: "SP-ABC123",
      categoryId: "c1",
      roomId: null,
      ratePlanId: "r1",
      checkIn: "2027-01-10",
      checkOut: "2027-01-12",
      nights: 2,
      rooms: 1,
      adults: 2,
      children: 0,
      guest: {
        name: "Guest",
        email: "g@example.com",
        phone: "",
        country: "",
        arrivalTime: "",
        requests: "",
      },
      status: "pending" as const,
      price: {
        currency: "USD" as const,
        nightly: [],
        subtotalMinor: 0,
        taxPercent: 0,
        taxMinor: 0,
        feesMinor: 0,
        totalMinor: 0,
        depositMinor: 0,
        balanceMinor: 0,
      },
      ratePlanSnapshot: {
        name: {} as never,
        cancellation: "flexible" as const,
        payment: "pay_at_property" as const,
      },
      createdAt: "",
      updatedAt: "",
      notes: "",
      assignedTo: null,
      source: "website" as const,
    };
    const before = { ...emptyBookingData(), reservations: [reservation] };
    const after = {
      ...before,
      reservations: [{ ...reservation, adults: 3 }],
    };
    await expect(persistApiBookingDiff(before, after)).rejects.toThrow(
      "api_reservation_patch_not_implemented",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("pagination fetch-all", () => {
  it("pages contact messages past 100 and dedupes shifted rows", async () => {
    const row = (i: number) => ({
      id: `m${i}`,
      name: "Guest",
      email: "g@example.com",
      phone: "",
      subject: "Stay",
      message: "Hello",
      status: "new",
      created_at: "2026-12-16T00:00:00Z",
    });
    const fetchMock = mockFetch((url) => {
      const offset = Number(new URL(url, "https://hotel.example").searchParams.get("offset"));
      const items =
        offset === 0
          ? Array.from({ length: 100 }, (_, i) => row(i))
          : [row(99), row(100), row(101)];
      return Response.json({
        messages: items,
        limit: 100,
        offset,
        total: 102,
        hasMore: offset === 0,
      });
    });
    const all = await apiListAllContactMessages();
    expect(all).toHaveLength(102);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws instead of looping when a page repeats with hasMore", async () => {
    mockFetch((url) => {
      const offset = Number(new URL(url, "https://hotel.example").searchParams.get("offset"));
      return Response.json({
        reservations: [{ id: "r1" }],
        limit: 100,
        offset,
        total: 500,
        hasMore: true,
      });
    });
    await expect(apiListAllAdminReservations()).rejects.toBeInstanceOf(ApiError);
  });
});

describe("reschedule and guest-edit diff persistence", () => {
  it("sends only changed guest fields and the new dates", async () => {
    const calls: Array<[string, string, Record<string, unknown>]> = [];
    mockFetch((url, init) => {
      calls.push([
        url,
        init.method ?? "GET",
        init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
      ]);
      if (url.endsWith("/reschedule")) {
        return Response.json({
          id: "res1",
          reference: "SP-ABC123",
          status: "confirmed",
          applied: true,
          replay: false,
          available: true,
          oldCheckIn: "2027-01-10",
          oldCheckOut: "2027-01-12",
          checkIn: "2027-01-11",
          checkOut: "2027-01-13",
          nights: 2,
          oldPrice: { totalMinor: 100 },
          newPrice: { totalMinor: 120 },
        });
      }
      return Response.json({
        id: "res1",
        reference: "SP-ABC123",
        status: "confirmed",
        replay: false,
        guest: {
          name: "Guest",
          email: "new@example.com",
          phone: "+201000000000",
          country: "",
          arrivalTime: "",
          requests: "",
        },
      });
    });
    const { persistApiBookingDiff } = await import("@/lib/api/admin-data");
    const { emptyBookingData } = await import("@/lib/booking/seed");
    const reservation = {
      id: "res1",
      reference: "SP-ABC123",
      categoryId: "c1",
      roomId: null,
      ratePlanId: "r1",
      checkIn: "2027-01-10",
      checkOut: "2027-01-12",
      nights: 2,
      rooms: 1,
      adults: 2,
      children: 0,
      guest: {
        name: "Guest",
        email: "g@example.com",
        phone: "",
        country: "",
        arrivalTime: "",
        requests: "",
      },
      status: "confirmed" as const,
      price: {
        currency: "USD" as const,
        nightly: [],
        subtotalMinor: 0,
        taxPercent: 0,
        taxMinor: 0,
        feesMinor: 0,
        totalMinor: 0,
        depositMinor: 0,
        balanceMinor: 0,
      },
      ratePlanSnapshot: {
        name: {} as never,
        cancellation: "flexible" as const,
        payment: "pay_at_property" as const,
      },
      createdAt: "",
      updatedAt: "",
      notes: "",
      assignedTo: null,
      source: "website" as const,
    };
    const before = { ...emptyBookingData(), reservations: [reservation] };
    const after = {
      ...before,
      reservations: [
        {
          ...reservation,
          checkIn: "2027-01-11",
          checkOut: "2027-01-13",
          guest: { ...reservation.guest, email: "new@example.com", phone: "+201000000000" },
        },
      ],
    };
    await persistApiBookingDiff(before, after);
    expect(calls).toEqual([
      [
        "/api/admin/reservations/res1/reschedule",
        "PATCH",
        { checkIn: "2027-01-11", checkOut: "2027-01-13", confirm: true },
      ],
      [
        "/api/admin/reservations/res1/guest-details",
        "PATCH",
        { email: "new@example.com", phone: "+201000000000" },
      ],
    ]);
  });
});

describe("account security contracts", () => {
  it("starts explicit linking through Better Auth and only accepts https provider URLs", async () => {
    const fetchMock = mockFetch(() =>
      Response.json({ url: "https://accounts.google.com/o/oauth2/v2/auth?x=1", redirect: true }),
    );
    await expect(
      apiLinkSocialUrl(
        "google",
        "https://hotel.example/account#security",
        "https://hotel.example/account?linkError=1#security",
      ),
    ).resolves.toContain("https://accounts.google.com/");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/link-social");
    expect(JSON.parse(String(init.body))).toEqual({
      provider: "google",
      callbackURL: "https://hotel.example/account#security",
      errorCallbackURL: "https://hotel.example/account?linkError=1#security",
      disableRedirect: true,
    });
    mockFetch(() => Response.json({ url: "http://accounts.google.com/auth" }));
    await expect(
      apiLinkSocialUrl("google", "https://hotel.example/account", "https://hotel.example/account"),
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("lists login methods and unlinks by account row id", async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith("/auth/list-accounts")
        ? Response.json([
            { id: "row-cred", providerId: "credential", accountId: "u1" },
            { id: "row-google", providerId: "google", accountId: "g-123" },
          ])
        : Response.json({ status: true }),
    );
    await expect(apiListLinkedAccounts()).resolves.toEqual([
      { id: "row-cred", providerId: "credential", accountId: "u1" },
      { id: "row-google", providerId: "google", accountId: "g-123" },
    ]);
    await apiUnlinkAccount("row-google");
    const [url, init] = fetchMock.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toBe("/api/auth/unlink-account");
    expect(JSON.parse(String(init.body))).toEqual({ accountId: "row-google" });
    mockFetch(() => Response.json({ status: false }));
    await expect(apiUnlinkAccount("row-google")).rejects.toBeInstanceOf(ApiError);
    mockFetch(() => Response.json([{ id: 1, providerId: "google" }]));
    await expect(apiListLinkedAccounts()).rejects.toBeInstanceOf(ApiError);
  });

  it("mints a provider-bound link grant and sends sensitive grants for revoke-all", async () => {
    const fetchMock = mockFetch((url) =>
      url.endsWith("/reauth")
        ? Response.json({ grant: "grant-1", expiresIn: 120, purpose: "link" })
        : Response.json({ ok: true, revoked: 3 }),
    );
    await apiReauth("password-password", "link", "apple");
    expect(JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body))).toEqual({
      password: "password-password",
      purpose: "link",
      providerId: "apple",
    });
    const grant = await apiReauth("password-password", "sensitive");
    await apiRevokeAllSessions(grant);
    const [url, init] = fetchMock.mock.calls[2] as unknown as [string, RequestInit];
    expect(url).toBe("/api/me/revoke-all-sessions");
    expect(new Headers(init.headers).get("x-reauth-grant")).toBe("grant-1");
  });

  it("claims bootstrap with the token in the body and the idempotency key in its header", async () => {
    const fetchMock = mockFetch(() => Response.json({ ok: true, role: "admin" }, { status: 201 }));
    await apiBootstrapClaim("one-time-token", "claim-key-1");
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/bootstrap/claim");
    expect(JSON.parse(String(init.body))).toEqual({ token: "one-time-token" });
    expect(new Headers(init.headers).get("idempotency-key")).toBe("claim-key-1");
  });
});

describe("storage reference contracts", () => {
  const objectId = "123e4567-e89b-12d3-a456-426614174000";

  it("parses only well-formed storage:// references", () => {
    expect(storageObjectIdFromRef(`storage://${objectId}`)).toBe(objectId);
    expect(storageObjectIdFromRef(`storage://${objectId.toUpperCase()}`)).toBe(objectId);
    for (const bad of [
      "https://example.com/photo.jpg",
      "storage://not-a-uuid",
      `storage://${objectId}/extra`,
      `storage://${objectId}?x=1`,
      "/placeholder.svg",
      "",
    ]) {
      expect(storageObjectIdFromRef(bad)).toBeNull();
    }
  });

  it("signs a storage object and only accepts the same-origin download path", async () => {
    const fetchMock = mockFetch(() =>
      Response.json({
        signedUrl: `/api/storage/objects/${objectId}/download?exp=1893456000&sig=abc-DEF_123`,
        expiresInSeconds: 300,
      }),
    );
    await expect(apiSignStorageObject(objectId)).resolves.toBe(
      `/api/storage/objects/${objectId}/download?exp=1893456000&sig=abc-DEF_123`,
    );
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe(
      `/api/admin/storage/objects/${objectId}/sign`,
    );
    mockFetch(() => Response.json({ signedUrl: "javascript:alert(1)" }));
    await expect(apiSignStorageObject(objectId)).rejects.toBeInstanceOf(ApiError);
    mockFetch(() => Response.json({ signedUrl: "https://evil.example/download?exp=1&sig=x" }));
    await expect(apiSignStorageObject(objectId)).rejects.toBeInstanceOf(ApiError);
  });
});

describe("admin email outbox contracts", () => {
  const row = {
    id: "11111111-1111-4111-8111-111111111111",
    reservationId: null,
    kind: "confirmed",
    toEmail: "guest@example.com",
    status: "failed",
    attempts: 2,
    lastError: "provider_error",
    providerMessageId: null,
    nextAttemptAt: "2026-12-17T00:00:00.000Z",
    createdAt: "2026-12-17T00:00:00.000Z",
    sentAt: null,
  };

  it("lists outbox rows and rejects malformed rows", async () => {
    const { apiListEmailOutbox } = await import("@/lib/api/contracts");
    mockFetch(() => Response.json({ rows: [row], total: 1, limit: 100, offset: 0 }));
    await expect(apiListEmailOutbox()).resolves.toMatchObject([
      { kind: "confirmed", toEmail: "guest@example.com", status: "failed", attempts: 2 },
    ]);
    mockFetch(() => Response.json({ rows: [{ ...row, status: "queued" }] }));
    await expect(apiListEmailOutbox()).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("reads ops status and posts flush/retry to the ops endpoints", async () => {
    const { apiFlushEmailOutbox, apiOpsStatus, apiRetryEmailOutbox } =
      await import("@/lib/api/contracts");
    const seen: string[] = [];
    mockFetch((url, init) => {
      seen.push(`${init.method ?? "GET"} ${url}`);
      if (url.endsWith("/admin/ops/status")) {
        return Response.json({
          email: { provider: "resend", configured: true },
          turnstile: { configured: true },
          storage: {},
        });
      }
      if (url.endsWith("/retry")) return Response.json({ row: { ...row, status: "pending" } });
      return Response.json({ sent: 0 });
    });
    await expect(apiOpsStatus()).resolves.toEqual({
      emailProvider: "resend",
      emailConfigured: true,
      turnstileConfigured: true,
    });
    await apiFlushEmailOutbox();
    await expect(apiRetryEmailOutbox(row.id)).resolves.toMatchObject({ status: "pending" });
    expect(seen).toEqual([
      "GET /api/admin/ops/status",
      "POST /api/admin/ops/email-outbox/flush",
      `POST /api/admin/ops/email-outbox/${row.id}/retry`,
    ]);
  });
});
