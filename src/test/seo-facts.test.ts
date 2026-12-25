import { describe, expect, it } from "vitest";
import { crawlerResponse, localePrefixRedirect } from "@/lib/security-headers.server";
import { brandImageMetadata, canonicalMetadata, headLang } from "@/lib/social-metadata";
import { factsFaq, factsText, ROOM_TYPE_FACTS } from "@/lib/seo-facts";

describe("SEO AEO verified facts", () => {
  it("publishes room counts, occupancy and tax-inclusive prices in both languages", () => {
    expect(ROOM_TYPE_FACTS.map((room) => room.totalUsd)).toEqual([39.9, 51.3, 62.7]);
    expect(factsText("en").intro).toContain("15 rooms");
    expect(factsText("ar").intro).toContain("سيوة بالاس");
    expect(factsText("ar").intro).toContain("15 غرفة");
    expect(
      factsFaq("en")
        .map((entry) => entry.answer)
        .join(" "),
    ).toContain("USD 62.70");
    expect(
      factsFaq("ar")
        .map((entry) => entry.answer)
        .join(" "),
    ).toContain("62.70");
  });

  it("keeps Arabic canonical, og locale and meta language together", () => {
    const rooms = canonicalMetadata("/rooms", "ar");
    expect(rooms.links).toContainEqual({
      rel: "canonical",
      href: "https://siwapalace.com/rooms?lang=ar",
    });
    expect(rooms.meta).toEqual([
      { property: "og:url", content: "https://siwapalace.com/rooms?lang=ar" },
    ]);
    const brand = brandImageMetadata("ar");
    expect(brand).toContainEqual({ property: "og:locale", content: "ar_EG" });
    expect(brand).toContainEqual({ name: "language", content: "ar-EG" });
    expect(headLang({ search: { lang: "ar" } })).toBe("ar");
    expect(headLang({ search: { lang: "xx" } })).toBe("en");
  });

  it("redirects locale prefixes without dropping the language", async () => {
    const redirect = localePrefixRedirect(new Request("https://siwapalace.com/ar/rooms"));
    expect(redirect?.status).toBe(308);
    expect(redirect?.headers.get("location")).toBe("https://siwapalace.com/rooms?lang=ar");
  });

  it("lists every language version and room type in the sitemap", async () => {
    const sitemap = await crawlerResponse(
      new Request("https://siwapalace.com/sitemap.xml"),
      {},
    )?.text();
    expect(sitemap).toContain("<loc>https://siwapalace.com/rooms/preference-double</loc>");
    expect(sitemap).toContain("<loc>https://siwapalace.com/rooms/preference-double?lang=ar</loc>");
    expect(sitemap).toContain("<loc>https://siwapalace.com/?lang=ar</loc>");
    expect(sitemap).toContain("<lastmod>2026-12-26</lastmod>");
  });

  it("gives answer engines bilingual facts without a phone number", async () => {
    const llms = await crawlerResponse(new Request("https://siwapalace.com/llms.txt"), {})?.text();
    expect(llms).toContain("15 rooms");
    expect(llms).toContain("سيوة بالاس");
    expect(llms).toContain("https://siwapalace.com/rooms?lang=ar");
    expect(llms).toContain("USD 39.90");
    expect(llms).not.toContain("+20 10 15899245");
    expect(llms).not.toContain("+20 15 15224444");
  });
});
