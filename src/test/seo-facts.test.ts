import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  crawlerResponse,
  isSoft404Path,
  legacyRoomRedirect,
  localePrefixRedirect,
} from "@/lib/security-headers.server";
import {
  brandImageMetadata,
  canonicalMetadata,
  headLang,
  roomCategoriesJsonLd,
  roomTypeJsonLd,
} from "@/lib/social-metadata";
import { Route as RoomRoute } from "@/routes/rooms.$roomId";
import { Route as RoomsRoute } from "@/routes/rooms.index";
import { Route as BookRoute } from "@/routes/book.index";
import { Route as AboutRoute } from "@/routes/about";
import { Route as ContactRoute } from "@/routes/contact";
import { Route as FaqRoute } from "@/routes/faq";
import { Route as HomeRoute } from "@/routes/index";
import { Route as SiwaHotelsRoute } from "@/routes/siwa-hotels";
import { lodgingJsonLd } from "@/lib/social-metadata";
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

  it("covers generic hotel searches and spelling variants without stuffing", async () => {
    const lodging = lodgingJsonLd().children;
    for (const variant of ["SiwaPalace", "سيوهبالاس", "سيوةبالاس", "فندق سيوه بالاس"]) {
      expect(lodging).toContain(variant);
    }
    expect(factsText("ar").heading.startsWith("سيوه بالاس:")).toBe(
      true,
    );
    expect(factsText("ar").heading).toContain("فندق في سيوة");
    expect(factsText("ar").intro).toContain("فنادق سيوة");
    expect(factsText("en").heading.startsWith("Siwa Palace:")).toBe(true);
    expect(factsText("en").heading).toContain("hotel in Siwa");
    expect(factsText("en").intro).toContain("Siwa hotels");
    expect(factsFaq("ar")[0]?.question).toContain("فندق في سيوة");
    expect(factsFaq("en")[0]?.question).toContain("hotel in Siwa");
    expect(factsFaq("ar")[1]?.question).toContain("افضل فندق في سيوة");
    expect(factsFaq("ar")[1]?.answer).toContain("مفيش ترتيب رسمي واحد");
    expect(factsFaq("ar")[1]?.answer).toContain("39.90");
    expect(factsFaq("en")[1]?.question).toContain("best hotel in Siwa");
    expect(factsFaq("en")[1]?.answer).toContain("no single official ranking");
    expect(factsFaq("en")[1]?.answer).toContain("USD 39.90");
    const llms = await crawlerResponse(new Request("https://siwapalace.com/llms.txt"), {})?.text();
    expect(llms?.startsWith("# Siwa Palace (سيوه بالاس)")).toBe(true);
    expect(llms).toContain("SiwaPalace");
    expect(llms).toContain("سيوهبالاس");
    expect(llms).toContain("hotel in Siwa Oasis");
    expect(llms).toContain("فندق في سيوة");
    expect(llms).toContain("https://siwapalace.com/siwa-hotels?lang=ar");
    expect(llms).toContain("238 reviews");
  });

  it("gives generic Siwa hotel searches a dedicated bilingual page", () => {
    const headFor = (lang: string) =>
      (
        SiwaHotelsRoute as unknown as {
          options: {
            head: (ctx: unknown) => {
              meta: { title?: string; name?: string; content?: string }[];
              links: { rel: string; href: string }[];
              scripts: { children: string }[];
            };
          };
        }
      ).options.head({ match: { search: { lang } } });
    const en = headFor("en");
    const ar = headFor("ar");
    expect(en.meta.find((entry) => entry.title)?.title).toContain("Siwa Hotels");
    expect(en.meta.find((entry) => entry.name === "description")?.content).toContain("Siwa hotels");
    expect(ar.meta.find((entry) => entry.title)?.title).toContain("فنادق سيوة");
    expect(ar.meta.find((entry) => entry.name === "description")?.content).toContain(
      "فندق في سيوة",
    );
    expect(ar.links).toContainEqual({
      rel: "canonical",
      href: "https://siwapalace.com/siwa-hotels?lang=ar",
    });
    expect(en.scripts.map((entry) => entry.children).join(" ")).toContain('"WebPage"');
    const page = readFileSync("src/routes/siwa-hotels.tsx", "utf8");
    for (const variant of ["SiwaPalace", "Siwa Palace Lodge", "سيوهبالاس", "سيوةبالاس"]) {
      expect(page).toContain(variant);
    }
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

  it("canonicalizes legacy room URLs and rejects invented deluxe rooms", () => {
    const redirect = legacyRoomRedirect(
      new Request("https://siwapalace.com/rooms/listing-double?lang=ar"),
    );
    expect(redirect?.status).toBe(308);
    expect(redirect?.headers.get("location")).toBe(
      "https://siwapalace.com/rooms/preference-double?lang=ar",
    );
    for (const stale of ["/rooms/deluxe-double-room", "/rooms/preference-twin/"]) {
      const staleRedirect = legacyRoomRedirect(
        new Request(`https://siwapalace.com${stale}?lang=ar`),
      );
      expect(staleRedirect?.status).toBe(308);
      expect(staleRedirect?.headers.get("location")).toBe(
        "https://siwapalace.com/rooms/preference-double?lang=ar",
      );
    }
    expect(isSoft404Path(new Request("https://siwapalace.com/rooms/listing-deluxe-double"))).toBe(
      true,
    );
    expect(isSoft404Path(new Request("https://siwapalace.com/rooms/preference-double"))).toBe(
      false,
    );
  });

  it("keeps IndexNow and verification build wiring aligned with public pages", () => {
    const indexNow = readFileSync("scripts/indexnow-submit.mjs", "utf8");
    for (const path of [
      "/rooms/preference-single",
      "/rooms/preference-double",
      "/rooms/preference-triple",
    ]) {
      expect(indexNow).toContain(`"${path}"`);
    }
    const dockerfile = readFileSync("Dockerfile", "utf8");
    const compose = readFileSync("docker-compose.production.yml", "utf8");
    for (const name of [
      "VITE_GOOGLE_SITE_VERIFICATION",
      "VITE_BING_SITE_VERIFICATION",
      "VITE_YANDEX_SITE_VERIFICATION",
    ]) {
      expect(dockerfile).toContain(`ARG ${name}=""`);
      expect(compose).toContain(`${name}: \${${name}:-}`);
    }
    const metadata = readFileSync("src/components/LocalizedPageMetadata.tsx", "utf8");
    expect(metadata).toContain("publicSeoPaths.has(path) && lang === requestedLang");
  });

  it("lists every language version and room type in the sitemap", async () => {
    const sitemap = await crawlerResponse(
      new Request("https://siwapalace.com/sitemap.xml"),
      {},
    )?.text();
    expect(sitemap).toContain("<loc>https://siwapalace.com/rooms/preference-double</loc>");
    expect(sitemap).toContain("<loc>https://siwapalace.com/rooms/preference-double?lang=ar</loc>");
    expect(sitemap).toContain("<loc>https://siwapalace.com/?lang=ar</loc>");
    expect(sitemap).toContain("<lastmod>2026-12-31</lastmod>");
    expect(sitemap).toContain("<loc>https://siwapalace.com/siwa-hotels</loc>");
    expect(sitemap).toContain("<loc>https://siwapalace.com/siwa-hotels?lang=ar</loc>");
    expect(sitemap).toContain("<image:title>Double room at Siwa Palace, Siwa Oasis</image:title>");
    expect(sitemap).toContain("<image:title>Siwa Palace rooms in Siwa Oasis, Egypt</image:title>");
  });

  it("gives answer engines bilingual facts without a phone number", async () => {
    const llms = await crawlerResponse(new Request("https://siwapalace.com/llms.txt"), {})?.text();
    expect(llms).toContain("15 rooms");
    expect(llms).toContain("سيوة بالاس");
    expect(llms).toContain("https://siwapalace.com/rooms?lang=ar");
    expect(llms).toContain("USD 39.90");
    expect(llms).toContain("+20 10 15899245");
    expect(llms).not.toContain("+20 15 15224444");
  });

  it("keeps room type title, description and schema specific in Arabic and English", () => {
    const headFor = (lang: string) =>
      (
        RoomRoute as unknown as {
          options: {
            head: (ctx: unknown) => {
              meta: { title?: string; name?: string; content?: string }[];
              scripts: { children: string }[];
            };
          };
        }
      ).options.head({
        params: { roomId: "preference-double" },
        match: { search: { lang } },
      });
    const en = headFor("en");
    const ar = headFor("ar");
    expect(en.meta.find((entry) => entry.title)?.title).toContain("Double room at Siwa Palace");
    expect(ar.meta.find((entry) => entry.title)?.title).toContain("غرفة مزدوجة في سيوة بالاس");
    expect(ar.meta.find((entry) => entry.name === "description")?.content).toContain("51.30");
    expect(en.scripts.map((entry) => entry.children).join(" ")).toContain('"HotelRoom"');
    expect(roomTypeJsonLd("double")?.children).toContain('"price":"51.30"');
  });

  it("keeps exact brand first in home title and lodge aliases in descriptions", () => {
    const headFor = (lang: string) =>
      (
        HomeRoute as unknown as {
          options: {
            head: (ctx: unknown) => {
              meta: { title?: string; name?: string; content?: string }[];
            };
          };
        }
      ).options.head({ match: { search: { lang } } });
    const en = headFor("en");
    const ar = headFor("ar");
    expect(en.meta.find((entry) => entry.title)?.title).toBe(
      "Siwa Palace | Hotel in Siwa Oasis, Egypt",
    );
    expect(
      ar.meta.find((entry) => entry.title)?.title?.startsWith("سيوه بالاس |"),
    ).toBe(true);
    expect(en.meta.find((entry) => entry.name === "description")?.content).toContain(
      "Siwa Palace Eco-Lodge",
    );
    expect(ar.meta.find((entry) => entry.name === "description")?.content).toContain("سيوه بالاس");
    // Bing Webmaster live URL test flagged the English home title and
    // meta description as too long on 2026-12-29 (74 and 186 chars).
    expect(en.meta.find((entry) => entry.title)?.title?.length).toBeLessThanOrEqual(70);
    expect(
      en.meta.find((entry) => entry.name === "description")?.content?.length,
    ).toBeLessThanOrEqual(160);
  });

  it("keeps rooms page descriptions within search snippet length", () => {
    const headFor = (lang: string) =>
      (
        RoomsRoute as unknown as {
          options: {
            head: (ctx: unknown) => {
              meta: { title?: string; name?: string; content?: string }[];
            };
          };
        }
      ).options.head({ match: { search: { lang } } });
    // Live audit on 2026-12-31 found the rooms descriptions at 164
    // English and 161 Arabic chars, past the 160 snippet guideline
    // Bing flagged on the home page the day before.
    for (const lang of ["en", "ar"]) {
      const description = headFor(lang).meta.find((entry) => entry.name === "description")?.content;
      expect(description).toContain("39.90");
      expect(description).toContain("62.70");
      expect(description?.length).toBeLessThanOrEqual(160);
    }
  });

  it("states direct booking price and deposit in book page descriptions", () => {
    const headFor = (lang: string) =>
      (
        BookRoute as unknown as {
          options: {
            head: (ctx: unknown) => {
              meta: { title?: string; name?: string; content?: string }[];
            };
          };
        }
      ).options.head({ match: { search: { lang } } });
    // Live audit on 2026-12-31: the book page ranked for brand
    // searches while its description carried no price, tax or
    // deposit fact for search and answer engines to cite.
    for (const lang of ["en", "ar"]) {
      const description = headFor(lang).meta.find((entry) => entry.name === "description")?.content;
      expect(description).toContain("39.90");
      expect(description).toContain("14%");
      expect(description).toContain("25%");
      expect(description?.length).toBeLessThanOrEqual(160);
    }
  });

  it("publishes Arabic SSR metadata beyond the home and rooms pages", () => {
    const head = (
      AboutRoute as unknown as {
        options: {
          head: (ctx: unknown) => { meta: { title?: string; name?: string; content?: string }[] };
        };
      }
    ).options.head({ match: { search: { lang: "ar" } } });
    expect(head.meta.find((entry) => entry.title)?.title).toContain("عن سيوه بالاس");
    expect(head.meta.find((entry) => entry.name === "description")?.content).toContain("واحة سيوة");
  });

  it("names the Lodge and direct booking facts in about page metadata", () => {
    const headFor = (lang: string) =>
      (
        AboutRoute as unknown as {
          options: {
            head: (ctx: unknown) => {
              meta: { title?: string; name?: string; content?: string }[];
            };
          };
        }
      ).options.head({ match: { search: { lang } } });
    // Live measurement on 2026-12-31: the official site was absent
    // from the top 10 for "Siwa Palace Lodge" while the about page
    // metadata named neither the Lodge nor any room or price fact.
    const en = headFor("en");
    expect(en.meta.find((entry) => entry.title)?.title).toContain("Siwa Palace Lodge");
    expect(en.meta.find((entry) => entry.title)?.title?.length).toBeLessThanOrEqual(70);
    for (const lang of ["en", "ar"]) {
      const description = headFor(lang).meta.find((entry) => entry.name === "description")?.content;
      expect(description).toContain("15");
      expect(description).toContain("39.90");
      expect(description).toContain("14%");
      expect(description?.length).toBeLessThanOrEqual(160);
    }
  });

  it("states the official phone and address in contact page metadata", () => {
    const headFor = (lang: string) =>
      (
        ContactRoute as unknown as {
          options: {
            head: (ctx: unknown) => {
              meta: { title?: string; name?: string; content?: string }[];
            };
          };
        }
      ).options.head({ match: { search: { lang } } });
    // AI answers on 2026-12-31 still showed an extra wrong phone
    // number while the contact description carried no phone at all.
    const en = headFor("en").meta.find((entry) => entry.name === "description")?.content;
    expect(en).toContain("Siwa Palace Lodge");
    expect(en).toContain("+20 10 15899245");
    expect(en).toContain("El-Shahayem Street");
    expect(en?.length).toBeLessThanOrEqual(160);
    const ar = headFor("ar").meta.find((entry) => entry.name === "description")?.content;
    expect(ar).toContain("سيوه بالاس");
    expect(ar).toContain("+20 10 15899245");
    expect(ar?.length).toBeLessThanOrEqual(160);
  });

  it("explicitly allows Bing crawlers in robots while keeping private paths closed", async () => {
    const robots = await crawlerResponse(
      new Request("https://siwapalace.com/robots.txt"),
      {},
    )?.text();
    expect(robots).toContain("User-agent: bingbot\nAllow: /");
    expect(robots).toContain("User-agent: adidxbot\nAllow: /");
    expect(robots).toContain("User-agent: OAI-SearchBot\nAllow: /");
    expect(robots).toContain("User-agent: PerplexityBot\nAllow: /");
    expect(robots).toContain("User-agent: GPTBot\nAllow: /");
    expect(robots).toContain("User-agent: Google-Extended\nAllow: /");
    expect(robots).toContain("User-agent: Meta-ExternalAgent\nAllow: /");
    expect(robots).toContain("Disallow: /admin");
    expect(robots).toContain("Sitemap: https://siwapalace.com/sitemap.xml");
  });
  it("answers why to book direct and exposes parseable hotel schema", () => {
    expect(factsText("en").directWhy).toContain("official website");
    expect(factsText("ar").directWhy).toContain("الموقع الرسمي");
    expect(
      factsFaq("ar")
        .map((entry) => entry.question)
        .join(" "),
    ).toContain("الموقع الرسمي");
    const schema = lodgingJsonLd().children;
    expect(schema).toContain('"priceRange":"$39.90-$62.70"');
    expect(schema).toContain('"checkinTime":"14:00"');
    expect(schema).toContain('"checkoutTime":"12:00"');
  });

  it("keeps home hotel schema factual without Google Hotels makesOffer", () => {
    const lodging = JSON.parse(lodgingJsonLd().children) as {
      "@graph": Record<string, unknown>[];
    };
    const hotel = lodging["@graph"].find((entry) =>
      JSON.stringify(entry["@type"]).includes("Hotel"),
    );
    expect(hotel?.["identifier"]).toBe("siwapalace.com");
    expect(hotel?.["name"]).toBe("Siwa Palace");
    expect(hotel?.["alternateName"]).toContain("Siwa Palace Eco-Lodge");
    expect(hotel?.["alternateName"]).toContain("سيوه بالاس");
    expect(hotel).not.toHaveProperty("makesOffer");
    expect(hotel?.["priceRange"]).toBe("$39.90-$62.70");
    expect(hotel?.["checkinTime"]).toBe("14:00");
    expect(hotel?.["checkoutTime"]).toBe("12:00");
    expect(hotel?.["numberOfRooms"]).toBe(15);

    const categories = JSON.parse(roomCategoriesJsonLd().children) as {
      itemListElement: { item: Record<string, unknown> }[];
    };
    for (const entry of categories.itemListElement) {
      expect(entry.item["@type"]).toEqual(["HotelRoom", "Product"]);
      expect(entry.item["identifier"]).toContain("siwapalace.com-");
      expect(String(entry.item["description"])).toContain("Siwa Palace Eco-Lodge");
      expect(String(entry.item["description"])).toContain("including 14% tax");
      expect(entry.item["brand"]).toEqual({ "@type": "Brand", name: "Siwa Palace" });
      const offers = entry.item["offers"] as Record<string, unknown>;
      expect(offers["priceCurrency"]).toBe("USD");
      expect(offers["availabilityStarts"]).toBe("2026-12-31");
      // itemOffered must stay a bare @id reference: a second full
      // Product copy with the same @id made Google report a critical
      // Duplicate field 'brand' in Merchant listings.
      expect(offers["itemOffered"]).toEqual({ "@id": entry.item["@id"] });
    }

    const roomType = JSON.parse(roomTypeJsonLd("double")?.children ?? "{}") as Record<
      string,
      unknown
    >;
    expect(roomType["@type"]).toEqual(["HotelRoom", "Product"]);
    expect(roomType["identifier"]).toBe("siwapalace.com-double-room");
    expect(String(roomType["description"])).toContain("Double room");
    expect(String(roomType["description"])).toContain("USD 51.30");
    expect(roomType["brand"]).toEqual({ "@type": "Brand", name: "Siwa Palace" });
    const roomOffers = roomType["offers"] as Record<string, unknown>;
    expect(roomOffers["priceCurrency"]).toBe("USD");
    expect(roomOffers["availabilityStarts"]).toBe("2026-12-31");
    expect(roomOffers["itemOffered"]).toEqual({ "@id": roomType["@id"] });
  });

  it("publishes Arabic FAQ metadata and breadcrumb in SSR", async () => {
    // The root loader preloads the Arabic catalog before SSR head
    // rendering; mirror that here.
    const { loadTupleCopy } = await import("@/lib/tuple-copy");
    await loadTupleCopy("ar");
    const head = (
      FaqRoute as unknown as {
        options: {
          head: (ctx: unknown) => {
            meta: { title?: string; name?: string; property?: string; content?: string }[];
            scripts: { children: string }[];
          };
        };
      }
    ).options.head({ match: { search: { lang: "ar" } } });
    expect(head.meta.find((entry) => entry.name === "description")?.content).toContain("العربون");
    expect(head.meta.find((entry) => entry.property === "og:title")?.content).toContain(
      "سيوة بالاس",
    );
    expect(head.scripts.map((entry) => entry.children).join(" ")).toContain("الأسئلة الشائعة");
    const faqPage = head.scripts
      .map((entry) => JSON.parse(entry.children) as Record<string, unknown>)
      .find((entry) => entry["@type"] === "FAQPage");
    const questions = (faqPage?.["mainEntity"] as { name: string }[]).map((entry) => entry.name);
    // Facts questions plus the five visible booking questions.
    expect(questions).toHaveLength(factsFaq("ar").length + 5);
    expect(questions).toContain("كيف أدفع؟");
  });
});
