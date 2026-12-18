import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderErrorPage } from "@/lib/error-page";
import { applySecurityHeaders } from "@/lib/security-headers.server";

const root = readFileSync("src/routes/__root.tsx", "utf8");
const vite = readFileSync("vite.config.ts", "utf8");
const server = readFileSync("src/server.ts", "utf8");

describe("source hardening and Siwan error pages", () => {
  it("never publishes source maps and minifies production bundles", () => {
    expect(vite).toContain("sourcemap: false");
    expect(vite).toContain('minify: "esbuild"');
    expect(server).toContain('endsWith(".map")');
  });

  it("strips implementation and source-map headers", () => {
    const response = applySecurityHeaders(
      new Response("ok", { headers: { server: "x", "x-powered-by": "y", "source-map": "z" } }),
      new Request("https://siwapalace.com/"),
      { APP_ENV: "production" },
    );
    expect(response.headers.get("server")).toBeNull();
    expect(response.headers.get("x-powered-by")).toBeNull();
    expect(response.headers.get("source-map")).toBeNull();
  });

  it("uses Amazigh Siwan identity for 404 and app errors without logging error objects to browser console", () => {
    expect(root).toContain("ⵣ");
    expect(root).toContain('code="404"');
    expect(root).toContain('code="502"');
    expect(root).not.toContain("console.error(error)");
  });

  it("renders a self-contained bilingual 502 page", () => {
    const html = renderErrorPage(502);
    expect(html).toContain("SIWA PALACE · 502");
    expect(html).toContain("بوابة الواحة");
    expect(html).toContain("The oasis gate");
    expect(html).not.toContain("<script");
    expect(readFileSync("public/502.html", "utf8")).toContain("SIWA PALACE · 502");
  });
});
