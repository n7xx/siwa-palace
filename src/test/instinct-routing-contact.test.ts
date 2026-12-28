import { readFileSync } from "node:fs";
import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { routeTree } from "@/routeTree.gen";
import {
  isKnownAdminPath,
  normalizeRawNotFoundResponse,
  recoverKnownAdminDeepLink,
  renderErrorPage,
} from "@/lib/error-page";
import { fetchApiSiteData } from "@/lib/api/public-data";
import { connectedSiteData } from "@/lib/dashboard-data";
import { seedBookingData } from "./fixtures/booking-fixture";
import { seedData } from "@/lib/store";
import { localePrefixRedirect } from "@/lib/security-headers.server";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Instinct #9 direct routing", () => {
  it("matches real pages for direct /auth and /account entry", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    expect(router.matchRoutes("/auth").at(-1)?.routeId).toBe("/auth/");
    expect(router.matchRoutes("/account").at(-1)?.routeId).toBe("/_authenticated/account");
  });

  it("leaves unknown paths to the styled root not-found page", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const matches = router.matchRoutes("/definitely-unknown-xyz");
    expect(matches.at(-1)?.routeId).toBe(rootRouteId);
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    expect(root).toContain("notFoundComponent: NotFoundComponent");
    expect(root).toContain('code="404"');
  });

  it("shows a styled pending shell for direct /account entry, not a blank page", () => {
    const gate = readFileSync("src/routes/_authenticated/route.tsx", "utf8");
    expect(gate).toContain("pendingComponent: AuthenticatedPending");
    expect(gate).toContain('ui("Opening your account")');
    expect(gate).toContain("SIWA PALACE");
  });

  it("replaces a raw framework 404 body with the styled Siwa 404", async () => {
    const response = await normalizeRawNotFoundResponse(
      new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } }),
      new Request("https://siwapalace.com/definitely-unknown-xyz", {
        headers: { accept: "text/html" },
      }),
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("text/html");
    const body = await response.text();
    expect(body).toContain("SIWA PALACE · 404");
    expect(body).toContain("ⵣ");
    expect(body).not.toBe("Not found");
  });

  it("never returns a raw 404 body, including source-map probes", () => {
    const server = readFileSync("src/server.ts", "utf8");
    expect(server).not.toContain('new Response("Not found"');
    expect(server).toContain("renderErrorPage(404)");
  });

  it("matches every known admin page for direct entry", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    for (const path of [
      "/admin",
      "/admin/audit",
      "/admin/deposits",
      "/admin/emails",
      "/admin/gallery",
      "/admin/integrations",
      "/admin/inventory",
      "/admin/messages",
      "/admin/payments",
      "/admin/rates",
      "/admin/reservations",
      "/admin/rooms",
      "/admin/settings",
      "/admin/support",
      "/admin/users",
    ]) {
      expect(isKnownAdminPath(path)).toBe(true);
      expect(router.matchRoutes(path).at(-1)?.routeId).not.toBe(rootRouteId);
    }
    expect(isKnownAdminPath("/admin/nope")).toBe(false);
  });

  it("recovers a known admin deep link from an SSR 404 without masking true 404s", async () => {
    const shell = new Response("<html>dashboard</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
    const recovered = await recoverKnownAdminDeepLink(
      new Response("Not found", { status: 404 }),
      new Request("https://siwapalace.com/admin/rates", { headers: { accept: "text/html" } }),
      async (request) => {
        expect(new URL(request.url).pathname).toBe("/admin");
        return shell;
      },
    );
    expect(recovered).toBe(shell);

    const unknown = new Response("Not found", { status: 404 });
    await expect(
      recoverKnownAdminDeepLink(
        unknown,
        new Request("https://siwapalace.com/admin/nope"),
        async () => shell,
      ),
    ).resolves.toBe(unknown);

    const api = new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    await expect(
      recoverKnownAdminDeepLink(
        api,
        new Request("https://siwapalace.com/api/nope"),
        async () => shell,
      ),
    ).resolves.toBe(api);
  });

  it("preserves styled 404s, API 404s and HEAD semantics", async () => {
    const styled = new Response(renderErrorPage(404), {
      status: 404,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
    await expect(
      normalizeRawNotFoundResponse(
        styled,
        new Request("https://siwapalace.com/nope", { headers: { accept: "text/html" } }),
      ),
    ).resolves.toBe(styled);

    const api = new Response(JSON.stringify({ error: "not_found" }), {
      status: 404,
      headers: { "content-type": "application/json" },
    });
    await expect(
      normalizeRawNotFoundResponse(api, new Request("https://siwapalace.com/api/nope")),
    ).resolves.toBe(api);

    const head = await normalizeRawNotFoundResponse(
      new Response(null, { status: 404, headers: { "content-type": "text/plain" } }),
      new Request("https://siwapalace.com/nope", {
        method: "HEAD",
        headers: { accept: "text/html" },
      }),
    );
    expect(head.status).toBe(404);
    expect(await head.text()).toBe("");
  });
});

describe("Instinct #42 contact settings source", () => {
  it("maps owner phone/email from the public site projection for footer and contact", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          content: [],
          faqs: [],
          gallery: [],
          galleryCategories: [],
          settings: {
            deposit_percent: "0",
            children_enabled: true,
            max_occupancy_per_room: 3,
            contact_phone: "+20 000 000 0000",
            contact_email: "owner@example.invalid",
            contact_address: "Owner address",
            contact_map_url: "",
            cancellation_policy: { en: "" },
          },
        }),
      ),
    );
    const site = await fetchApiSiteData();
    expect(site.settings.contact).toMatchObject({
      phone: "+20 000 000 0000",
      email: "owner@example.invalid",
      address: "Owner address",
    });
    // The backend projection joins the admin-saved booking settings.
    const backend = readFileSync("backend/src/routes/public.ts", "utf8");
    expect(backend).toContain("LEFT JOIN booking_settings");
    expect(backend).toContain("contact_email");
    expect(backend).toContain("contact_phone");
    // Footer and contact page read that same settings source.
    expect(readFileSync("src/components/SiteChrome.tsx", "utf8")).toContain(
      "data.settings.contact",
    );
    expect(readFileSync("src/routes/contact.tsx", "utf8")).toContain("data.settings.contact");
  });

  it("falls back to the settled official phone and does not erase owner contact with booking defaults", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          content: [],
          faqs: [],
          gallery: [],
          galleryCategories: [],
          settings: {
            contact_phone: "",
            contact_email: "",
            contact_address: "",
            contact_map_url: "",
          },
        }),
      ),
    );
    const site = await fetchApiSiteData();
    expect(site.settings.contact).toEqual({
      phone: "+20 10 15899245",
      email: "",
      address: "",
      mapUrl: "",
    });

    const editorial = seedData();
    editorial.settings.contact = {
      phone: "+20 000 000 0000",
      email: "owner@example.invalid",
      address: "Owner address",
      mapUrl: "",
    };
    const booking = seedBookingData();
    booking.settings.contactEmail = "";
    booking.settings.contactPhone = "";
    const connected = connectedSiteData(editorial, booking);
    expect(connected.settings.contact.email).toBe("owner@example.invalid");
    expect(connected.settings.contact.phone).toBe("+20 000 000 0000");
  });

  it("warns the admin when contact details are empty, in every hand-written language", () => {
    const settings = readFileSync("src/routes/_authenticated/admin.settings.tsx", "utf8");
    expect(settings).toContain("missingContact");
    expect(settings).toContain('role="alert"');
    expect(settings).toContain('t("admin.contactMissingTitle")');
    expect(settings).toContain('t("admin.contactMissingBody")');
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"]) {
      const dict = readFileSync(`src/lib/i18n-dicts/${lang}.ts`, "utf8");
      expect(dict).toContain('"admin.contactMissingTitle"');
      expect(dict).toContain('"admin.contactMissingBody"');
      const tuple =
        readFileSync(`src/lib/tuple-copy/${lang}.ts`, "utf8") +
        (lang === "ar" ? readFileSync("src/lib/tuple-copy/ar-public.ts", "utf8") : "");
      expect(tuple).toContain('"Opening your account"');
    }
  });
});

describe("Instinct #11 locale-prefixed routes", () => {
  it("redirects known routes and leaves unknown/API paths alone", () => {
    const r = localePrefixRedirect(new Request("https://siwapalace.com/en/rooms?x=1"));
    expect(r?.status).toBe(308);
    expect(r?.headers.get("location")).toBe("https://siwapalace.com/rooms?x=1");
    expect(
      localePrefixRedirect(new Request("https://siwapalace.com/ar/book/checkout"))?.headers.get(
        "location",
      ),
    ).toContain("/book/checkout");
    expect(localePrefixRedirect(new Request("https://siwapalace.com/en/nope"))).toBeNull();
    expect(
      localePrefixRedirect(new Request("https://siwapalace.com/en/api/public/site")),
    ).toBeNull();
    expect(localePrefixRedirect(new Request("https://siwapalace.com/api/nope"))).toBeNull();
  });
});
