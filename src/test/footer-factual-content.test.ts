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
    expect(contact).toContain("51714");
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"]) {
      const copy =
        source(`src/lib/tuple-copy/${lang}.ts`) +
        (lang === "ar" ? source("src/lib/tuple-copy/ar-public.ts") : "");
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

  it("FAQ names Tab Advance Booking in every hand-written language", () => {
    for (const lang of ["en", "ar", "fr", "de", "it", "es", "ru"]) {
      const copy =
        source(`src/lib/tuple-copy/${lang}.ts`) +
        (lang === "ar" ? source("src/lib/tuple-copy/ar-public.ts") : "");
      const answer = copy.match(/"faq\.a2":\s*\n\s*"([^"]*)"/)?.[1] ?? "";
      expect(answer).toContain("Tab Advance Booking");
      expect(answer).toContain("Tab");
    }
    const legal = source("src/components/LegalPage.tsx");
    expect(legal).toContain("Tab Advance Booking payment link");
    expect(legal).toContain("phone number if you provide one, subject");
    expect(legal).toContain("رقم الهاتف إذا أدخلته والموضوع");
  });

  it("public pages do not publish unverified address, distance, facilities, or house rules", () => {
    for (const page of [
      "src/routes/index.tsx",
      "src/routes/about.tsx",
      "src/routes/rooms.index.tsx",
      "src/routes/gallery.tsx",
      "src/routes/faq.tsx",
      "src/routes/contact.tsx",
    ]) {
      const text = source(page);
      expect(text).not.toContain("PropertyFacilities");
      expect(text).not.toContain("PropertyPolicies");
      expect(text).not.toContain("PropertyFactsBar");
      expect(text).not.toContain('l("distance")');
      expect(text).not.toContain('l("address")');
    }
    const property = source("src/components/BookingProperty.tsx");
    expect(property).not.toContain("PropertyFacilities");
    expect(property).not.toContain("PropertyPolicies");
    expect(property).not.toContain("PropertyFactsBar");
    expect(property).not.toContain('l("distance")');
    expect(property).not.toContain('l("address")');
    expect(property).toContain('c("contact.locationBody")');
    const home = source("src/routes/index.tsx");
    expect(home).not.toMatch(/outdoor pool|hot spring/i);
    const metadata = source("src/components/LocalizedPageMetadata.tsx");
    expect(metadata).not.toContain('listingCopyFor(lang, "description")');
    const about = source("src/routes/about.tsx");
    expect(about).toContain('!b.key.startsWith("about.listing")');
    expect(about).toContain('!b.id.startsWith("listing-")');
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
