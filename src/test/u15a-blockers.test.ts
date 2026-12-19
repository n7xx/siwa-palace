import { describe, expect, it } from "vitest";
import { mapReservationError } from "@/lib/booking/reservation-rules";
import {
  applySecurityHeaders,
  crawlerResponse,
  isStagingRequest,
} from "@/lib/security-headers.server";
import { validateBookSearch } from "@/routes/book";
import { nitroRouteHeaders } from "../../vite.config";

describe("U15A blockers", () => {
  it("rejects out-of-range booking search params instead of rendering them", () => {
    expect(
      validateBookSearch({
        checkIn: "2027-01-10",
        checkOut: "not-a-date",
        adults: 999,
        children: -1,
        rooms: 0,
      }),
    ).toEqual({ checkIn: "2027-01-10", invalidLink: "dates" });
    expect(validateBookSearch({ adults: 2, children: 1, rooms: 1 })).toMatchObject({
      adults: 2,
      children: 1,
      rooms: 1,
    });
  });

  it("maps backend validation codes to invalid, not server", () => {
    expect(mapReservationError("invalid_reservation_request")).toBe("invalid");
    expect(mapReservationError("invalid_hold_request")).toBe("invalid");
    expect(mapReservationError("booking_not_configured")).toBe("unavailable");
  });

  it("adds the full security header set and staging noindex", () => {
    const request = new Request("https://staging.siwapalace.com/book");
    const response = applySecurityHeaders(new Response("ok"), request, {
      APP_ENV: "staging",
    });
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("strict-transport-security")).toContain("max-age=31536000");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("permissions-policy")).toContain("camera=()");
    expect(response.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("x-robots-tag")).toContain("noindex");
    expect(isStagingRequest(request, {})).toBe(true);
  });

  it("pins CSP connect-src to self plus Turnstile in every mode", () => {
    const request = new Request("https://staging.siwapalace.com/book");
    const apiMode = applySecurityHeaders(new Response("ok"), request, {
      APP_ENV: "staging",
      BACKEND_API_ENABLED: "true",
    });
    expect(apiMode.headers.get("content-security-policy")).toContain(
      "connect-src 'self' https://challenges.cloudflare.com;",
    );
    expect(apiMode.headers.get("content-security-policy")).not.toContain("wss:");
    for (const flag of [undefined, "", "1", "yes", "TRUE"]) {
      const legacy = applySecurityHeaders(new Response("ok"), request, {
        APP_ENV: "staging",
        BACKEND_API_ENABLED: flag,
      });
      expect(legacy.headers.get("content-security-policy")).toContain(
        "connect-src 'self' https://challenges.cloudflare.com;",
      );
      expect(legacy.headers.get("content-security-policy")).not.toContain("wss:");
    }
    const viteFallback = applySecurityHeaders(new Response("ok"), request, {
      APP_ENV: "staging",
      VITE_BACKEND_API_ENABLED: "true",
    });
    expect(viteFallback.headers.get("content-security-policy")).toContain(
      "connect-src 'self' https://challenges.cloudflare.com;",
    );
  });

  it("builds Nitro route-rule headers from the same narrowed CSP", () => {
    // Regression: Nitro routeRules are applied after the app handler, so
    // vite.config.ts must build the same narrow CSP as the runtime.
    const apiMode = nitroRouteHeaders({
      APP_ENV: "staging",
      VITE_BACKEND_API_ENABLED: "true",
    });
    expect(apiMode["content-security-policy"]).toContain(
      "connect-src 'self' https://challenges.cloudflare.com;",
    );
    expect(apiMode["content-security-policy"]).not.toContain("wss:");
    expect(apiMode["x-robots-tag"]).toBe("noindex, nofollow, noarchive");
    const production = nitroRouteHeaders({ APP_ENV: "production" });
    expect(production["content-security-policy"]).toContain(
      "connect-src 'self' https://challenges.cloudflare.com;",
    );
    expect(production["content-security-policy"]).not.toContain("wss:");
    expect(production["x-robots-tag"]).toBeUndefined();
  });

  it("denies crawlers on staging and serves robots plus sitemap in production", async () => {
    const stagingRobots = crawlerResponse(
      new Request("https://staging.siwapalace.com/robots.txt"),
      { APP_ENV: "staging" },
    );
    expect(await stagingRobots?.text()).toContain("Disallow: /");
    expect(stagingRobots?.headers.get("x-robots-tag")).toContain("noindex");

    const stagingSitemap = crawlerResponse(
      new Request("https://staging.siwapalace.com/sitemap.xml"),
      { APP_ENV: "staging" },
    );
    expect(stagingSitemap?.status).toBe(404);

    const productionRobots = crawlerResponse(new Request("https://siwapalace.com/robots.txt"), {
      APP_ENV: "production",
    });
    expect(await productionRobots?.text()).toContain("Sitemap: https://siwapalace.com/sitemap.xml");

    const productionSitemap = crawlerResponse(new Request("https://siwapalace.com/sitemap.xml"), {
      APP_ENV: "production",
    });
    const sitemap = await productionSitemap?.text();
    expect(sitemap).toContain("<loc>https://siwapalace.com/rooms</loc>");
    expect(sitemap).toContain("<loc>https://siwapalace.com/book</loc>");
  });
});
