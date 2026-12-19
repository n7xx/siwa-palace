import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canonicalApexUrl, canonicalSocialSignInRedirect } from "@/lib/canonical-host";
import { canonicalHostRedirect } from "@/lib/security-headers.server";

const production = { APP_ENV: "production" };

describe("www to canonical apex redirect", () => {
  it("redirects the production www sign-in page to the apex, preserving next", () => {
    const response = canonicalHostRedirect(
      new Request("https://www.siwapalace.com/auth?next=%2Fadmin"),
      production,
    );
    expect(response?.status).toBe(308);
    expect(response?.headers.get("location")).toBe("https://siwapalace.com/auth?next=%2Fadmin");
  });

  it("preserves path and query on other production pages and HEAD", () => {
    const response = canonicalHostRedirect(
      new Request("https://www.siwapalace.com/rooms?guests=2", { method: "HEAD" }),
      production,
    );
    expect(response?.status).toBe(308);
    expect(response?.headers.get("location")).toBe("https://siwapalace.com/rooms?guests=2");
  });

  it("never redirects the apex, staging, or unknown hosts", () => {
    for (const url of [
      "https://siwapalace.com/auth?next=%2Fadmin",
      "https://staging.siwapalace.com/auth",
      "https://example.com/auth",
      "http://127.0.0.1:3000/",
    ]) {
      expect(canonicalHostRedirect(new Request(url), production), url).toBeNull();
    }
  });

  it("never redirects outside the production environment", () => {
    const request = new Request("https://www.siwapalace.com/auth");
    expect(canonicalHostRedirect(request, { APP_ENV: "staging" })).toBeNull();
    expect(canonicalHostRedirect(request, {})).toBeNull();
  });

  it("never bounces API posts across origins", () => {
    const request = new Request("https://www.siwapalace.com/api/auth/sign-in/social", {
      method: "POST",
    });
    expect(canonicalHostRedirect(request, production)).toBeNull();
  });

  it("builds apex URLs only for the www production host", () => {
    expect(canonicalApexUrl("https://www.siwapalace.com/book?x=1#top")).toBe(
      "https://siwapalace.com/book?x=1#top",
    );
    expect(canonicalApexUrl("https://siwapalace.com/book")).toBeNull();
    expect(canonicalApexUrl("not a url")).toBeNull();
  });
});

describe("Google sign-in started from www", () => {
  it("restarts on the canonical apex auth page carrying the return target", () => {
    expect(canonicalSocialSignInRedirect("https://www.siwapalace.com/auth", "/admin")).toBe(
      "https://siwapalace.com/auth?next=%2Fadmin",
    );
  });

  it("restarts plain when no explicit next was requested", () => {
    expect(canonicalSocialSignInRedirect("https://www.siwapalace.com/auth")).toBe(
      "https://siwapalace.com/auth",
    );
  });

  it("proceeds in place on the apex, staging and local hosts", () => {
    for (const url of [
      "https://siwapalace.com/auth",
      "https://staging.siwapalace.com/auth",
      "http://localhost:3000/auth",
    ]) {
      expect(canonicalSocialSignInRedirect(url, "/account"), url).toBeNull();
    }
  });

  it("is wired before the API proxy and before starting the provider flow", () => {
    const server = readFileSync("src/server.ts", "utf8");
    expect(server.indexOf("canonicalHostRedirect(request)")).toBeGreaterThan(-1);
    expect(server.indexOf("canonicalHostRedirect(request)")).toBeLessThan(
      server.indexOf("isApiProxyRequest(request)"),
    );
    const authForm = readFileSync("src/components/AuthForm.tsx", "utf8");
    expect(
      authForm.indexOf("canonicalSocialSignInRedirect(window.location.href, next)"),
    ).toBeLessThan(authForm.indexOf("apiSocialSignInUrl(provider, callback"));
    // After the redirect the callback is built from the apex origin,
    // which is the origin Better Auth and Google already trust.
    expect(authForm).toContain("/auth/callback?next=${encodeURIComponent(next)}");
  });
});
