import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Production returned 404 for /privacy and /terms, which blocks
// publishing the Google OAuth app from Testing to a public audience
// (a privacy policy URL is required) and leaves guests without
// published terms. These guards pin both routes, their footer links,
// and their sitemap presence so the pages cannot silently disappear.
function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("public legal pages exist and stay linked", () => {
  it("privacy and terms routes render the shared legal page", () => {
    expect(source("src/routes/privacy.tsx")).toContain('createFileRoute("/privacy")');
    expect(source("src/routes/privacy.tsx")).toContain('<LegalPage kind="privacy" />');
    expect(source("src/routes/terms.tsx")).toContain('createFileRoute("/terms")');
    expect(source("src/routes/terms.tsx")).toContain('<LegalPage kind="terms" />');
  });

  it("legal copy covers Google sign-in, providers, and confirmation", () => {
    const page = source("src/components/LegalPage.tsx");
    expect(page).toContain("Google sign-in");
    expect(page).toContain("Cloudflare Turnstile");
    expect(page).toContain("Resend");
    expect(page).toContain("Pending or Awaiting payment is not a confirmed stay");
    expect(page).toContain("سياسة الخصوصية");
    expect(page).toContain("شروط الإقامة");
  });

  it("footer links both pages and the sitemap lists them", () => {
    const chrome = source("src/components/SiteChrome.tsx");
    expect(chrome).toContain('<Link to="/privacy"');
    expect(chrome).toContain('<Link to="/terms"');
    const headers = source("src/lib/security-headers.server.ts");
    expect(headers).toContain('"/privacy",');
    expect(headers).toContain('"/terms",');
  });
});
