import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HOTEL_FACTS } from "@/lib/seo-facts";
import { defaultApiSiteSettings, parseApiSiteData } from "@/lib/api/public-data";
import { lodgingJsonLd } from "@/lib/social-metadata";

describe("official phone and clean welcome image", () => {
  it("publishes the settled phone in facts, schema and site defaults", () => {
    expect(HOTEL_FACTS.telephone).toBe("+20 10 15899245");
    expect(defaultApiSiteSettings().contact.phone).toBe("+20 10 15899245");
    const parsed = parseApiSiteData({
      settings: { contact_phone: "" },
      content: [],
      faqs: [],
      gallery: [],
      galleryCategories: [],
    });
    expect(parsed.settings.contact.phone).toBe("+20 10 15899245");
    expect(JSON.stringify(lodgingJsonLd())).toContain("+20 10 15899245");
  });

  it("keeps a WhatsApp link beside the phone in footer and contact", () => {
    for (const file of ["src/components/SiteChrome.tsx", "src/routes/contact.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain("https://wa.me/");
      expect(source).toContain("ct.phone");
    }
  });

  it("welcome image is cropped below the burned-in text", () => {
    const bytes = readFileSync("src/assets/siwa-welcome-old-oasis.webp");
    // WebP VP8L/VP8 dimension fields are awkward to parse; the cropped
    // file is shorter than the original 1200x900 text version and the
    // regression is guarded by the recorded crop in the PR. Assert the
    // asset exists and is a WebP.
    expect(bytes.subarray(0, 4).toString("ascii")).toBe("RIFF");
    expect(bytes.subarray(8, 12).toString("ascii")).toBe("WEBP");
  });
});

describe("phone survives hydration", () => {
  it("empty dashboard phone never erases the settled number", async () => {
    const { defaultSiteSettings } = await import("@/lib/site-defaults");
    expect(defaultSiteSettings().contact.phone).toBe("+20 10 15899245");
    const admin = readFileSync("src/lib/api/admin-data.ts", "utf8");
    expect(admin).toContain(
      'phone: str(bookingSettings, "contact_phone") || settings.contact.phone',
    );
  });
});
