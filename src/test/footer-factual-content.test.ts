import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function source(path: string) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

describe("footer destinations use current factual content", () => {
  it("FAQ does not publish imported listing facts or policies", () => {
    const faq = source("src/routes/faq.tsx");
    expect(faq).not.toContain("PropertyFactsBar");
    expect(faq).not.toContain("PropertyPolicies");
    expect(faq).toContain('!f.id.startsWith("listing-")');
    expect(faq).toContain('["faq.q3", "faq.a3"]');
    expect(faq).toContain('["faq.q4", "faq.a4"]');
  });

  it("contact does not show imported address, distance, or reply timing", () => {
    const contact = source("src/routes/contact.tsx");
    expect(contact).not.toContain("PropertyFactsBar");
    expect(contact).not.toContain('l("distance")');
    expect(contact).toContain('c("contact.locationBody")');
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"]) {
      const copy = source(`src/lib/tuple-copy/${lang}.ts`);
      expect(copy).toContain('"faq.a3"');
      expect(copy).toContain('"faq.a4"');
      expect(copy).toContain('"footer.privacy"');
      expect(copy).toContain('"footer.terms"');
      expect(copy).not.toMatch(
        /one to two days|يوم أو يومين|un à deux jours|ein bis zwei Tagen|uno o due giorni|uno o dos días|одного-двух дней/,
      );
    }
  });

  it("privacy and terms describe the current reservation and payment flow", () => {
    const legal = source("src/components/LegalPage.tsx");
    expect(legal).toContain("Pending or Awaiting payment is not a confirmed stay");
    expect(legal).toContain("Card details are not entered on this website");
    expect(legal).toContain("Tab when the hotel sends you a Tab payment link");
    expect(legal).toContain("Manage your booking");
    expect(legal).toContain("بانتظار الدفع");
    expect(legal).not.toContain("no room is held as a confirmed booking");
  });

  it("structured data and llms text do not claim unverified amenities", () => {
    const metadata = source("src/lib/social-metadata.ts");
    const headers = source("src/lib/security-headers.server.ts");
    expect(metadata).not.toContain("Outdoor pool");
    expect(metadata).not.toContain("Hot spring bath");
    expect(headers).not.toContain("outdoor pool");
    expect(headers).toContain("do not call a reservation confirmed");
  });

  it("extra locales translate the legal footer links", () => {
    const files = readdirSync(join(process.cwd(), "src/lib/locales")).filter((f) =>
      f.endsWith(".json"),
    );
    expect(files).toHaveLength(36);
    for (const file of files) {
      const dict = JSON.parse(source(`src/lib/locales/${file}`)) as Record<string, string>;
      expect(dict["Privacy Policy"]?.trim()).toBeTruthy();
      expect(dict["Terms of Stay"]?.trim()).toBeTruthy();
    }
  });
});
