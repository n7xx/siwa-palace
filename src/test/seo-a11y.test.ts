import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  crawlerResponse,
  isIndexableProductionRequest,
  securityHeaders,
} from "@/lib/security-headers.server";
import {
  breadcrumbJsonLd,
  canonicalMetadata,
  canonicalUrl,
  destinationJsonLd,
  lodgingJsonLd,
  brandImageMetadata,
  pageSocialMetadata,
  siteOrigin,
} from "@/lib/social-metadata";

const publicFile = (name: string) => readFileSync(`public/${name}`, "utf8");
const sourceFile = (path: string) => readFileSync(`src/${path}`, "utf8");

describe("SEO and AEO metadata", () => {
  it("builds canonical and og:url on the production origin", () => {
    expect(canonicalUrl("/")).toBe("https://siwapalace.com/");
    expect(canonicalUrl("/rooms")).toBe("https://siwapalace.com/rooms");
    const rooms = canonicalMetadata("/rooms");
    expect(rooms.links).toContainEqual({ rel: "canonical", href: "https://siwapalace.com/rooms" });
    expect(rooms.links).toContainEqual({
      rel: "alternate",
      hrefLang: "ar-EG",
      href: "https://siwapalace.com/rooms?lang=ar",
    });
    expect(rooms.links).toContainEqual({
      rel: "alternate",
      hrefLang: "x-default",
      href: "https://siwapalace.com/rooms",
    });
    expect(rooms.meta).toEqual([{ property: "og:url", content: "https://siwapalace.com/rooms" }]);
  });

  it("publishes lodging structured data with verified prices and no self rating", () => {
    const script = lodgingJsonLd();
    expect(script.type).toBe("application/ld+json");
    const data = JSON.parse(script.children) as Record<string, unknown>;
    const graph = data["@graph"] as Record<string, unknown>[];
    expect(graph.flatMap((node) => [node["@type"]].flat())).toContain("LodgingBusiness");
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain("aggregateRating");
    // Owner-confirmed rates, also shown as visible text on home/rooms.
    expect(serialized).toContain("priceRange");
    expect(serialized).not.toContain("makesOffer");
    expect(serialized).toContain("$39.90-$62.70");
    expect(serialized).toContain("سيوة بالاس");
    expect(serialized).toContain("Siwa Palace Eco-Lodge");
    expect(serialized).toContain("ReserveAction");
    expect(graph[1]).toHaveProperty("image", "https://siwapalace.com/og-share-v3.jpg");
    expect(graph[1]).toHaveProperty("numberOfRooms", 15);
  });

  it("normalizes www and refuses staging as a canonical origin", () => {
    expect(siteOrigin("https://www.siwapalace.com/path")).toBe("https://siwapalace.com");
    expect(siteOrigin("https://staging.siwapalace.com")).toBe("https://siwapalace.com");
    expect(siteOrigin("http://siwapalace.com")).toBe("https://siwapalace.com");
  });

  it("publishes matching Open Graph and Twitter title and description", () => {
    expect(pageSocialMetadata("Title", "Description", "article")).toEqual([
      { property: "og:title", content: "Title" },
      { property: "og:description", content: "Description" },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Title" },
      { name: "twitter:description", content: "Description" },
    ]);
    for (const route of [
      "__root.tsx",
      "index.tsx",
      "about.tsx",
      "book.index.tsx",
      "contact.tsx",
      "destination.tsx",
      "faq.tsx",
      "gallery.tsx",
      "rooms.index.tsx",
      "rooms.$roomId.tsx",
    ]) {
      expect(sourceFile(`routes/${route}`), route).toContain("pageSocialMetadata(");
    }
    expect(sourceFile("components/LocalizedPageMetadata.tsx")).toContain(
      'meta[name="twitter:description"]',
    );
  });

  it("declares alternate og locales for the seven shipped languages", () => {
    const meta = brandImageMetadata();
    expect(meta).toContainEqual({ property: "og:locale", content: "en_US" });
    const alternates = meta
      .filter((entry) => entry.property === "og:locale:alternate")
      .map((entry) => entry.content);
    expect(alternates).toEqual(["ar_EG", "fr_FR", "de_DE", "it_IT", "es_ES", "ru_RU"]);
  });

  it("publishes breadcrumb and destination item-list structured data", () => {
    const breadcrumb = JSON.parse(breadcrumbJsonLd("/faq", "FAQ").children) as Record<
      string,
      unknown
    >;
    expect(breadcrumb["@type"]).toBe("BreadcrumbList");
    const destination = JSON.parse(
      destinationJsonLd([
        { id: "shali", name: "Shali Fortress" },
        { id: "oracle", name: "Temple of the Oracle" },
      ]).children,
    ) as Record<string, unknown>;
    expect(destination["@type"]).toBe("ItemList");
    expect(destination["numberOfItems"]).toBe(2);
    expect(JSON.stringify(destination)).toContain("TouristAttraction");
    expect(JSON.stringify(destination)).not.toContain("openingHours");
  });

  it("publishes breadcrumb structured data on the production origin", () => {
    const data = JSON.parse(
      breadcrumbJsonLd("/rooms/example", "Room", { path: "/rooms", name: "Accommodation" })
        .children,
    ) as Record<string, unknown>;
    expect(data["@type"]).toBe("BreadcrumbList");
    const items = data["itemListElement"] as Record<string, unknown>[];
    expect(items.map((item) => item["position"])).toEqual([1, 2, 3]);
    expect(items.map((item) => item["item"])).toEqual([
      "https://siwapalace.com/",
      "https://siwapalace.com/rooms",
      "https://siwapalace.com/rooms/example",
    ]);
    for (const route of [
      "about.tsx",
      "book.index.tsx",
      "contact.tsx",
      "destination.tsx",
      "faq.tsx",
      "gallery.tsx",
      "rooms.index.tsx",
      "rooms.$roomId.tsx",
    ]) {
      expect(sourceFile(`routes/${route}`)).toContain("breadcrumbJsonLd(");
    }
  });

  it("keeps robots, sitemap, manifest and llms.txt consistent", async () => {
    // robots.txt and sitemap.xml are served by the dynamic crawler handler
    // so staging can deny crawlers; static copies in public/ would shadow
    // it and ship demo room slugs in the sitemap.
    expect(existsSync("public/robots.txt")).toBe(false);
    expect(existsSync("public/sitemap.xml")).toBe(false);
    expect(existsSync("public/llms.txt")).toBe(false);
    const stagingRobots = crawlerResponse(
      new Request("https://staging.siwapalace.com/robots.txt"),
      {},
    );
    expect(await stagingRobots?.text()).toContain("Disallow: /");
    const stagingSitemap = crawlerResponse(
      new Request("https://staging.siwapalace.com/sitemap.xml"),
      {},
    );
    expect(stagingSitemap?.status).toBe(404);
    const robots = await crawlerResponse(
      new Request("https://siwapalace.com/robots.txt"),
      {},
    )?.text();
    expect(robots).toContain("Sitemap: https://siwapalace.com/sitemap.xml");
    expect(robots).toContain("Disallow: /admin");
    const sitemap = await crawlerResponse(
      new Request("https://siwapalace.com/sitemap.xml"),
      {},
    )?.text();
    for (const path of [
      "/",
      "/rooms",
      "/destination",
      "/about",
      "/gallery",
      "/faq",
      "/contact",
      "/book",
    ]) {
      expect(sitemap).toContain(`<loc>https://siwapalace.com${path}</loc>`);
    }
    expect(sitemap).toContain('hreflang="ar-EG"');
    expect(sitemap).toContain("image:image");
    expect(sitemap).not.toContain("/admin");
    expect(sitemap).not.toContain("listing-");
    const stagingLlms = crawlerResponse(new Request("https://staging.siwapalace.com/llms.txt"), {});
    expect(stagingLlms?.status).toBe(404);
    expect(stagingLlms?.headers.get("x-robots-tag")).toContain("noindex");
    const previewRobots = await crawlerResponse(
      new Request("https://siwa-palace-test.vercel.app/robots.txt"),
      { APP_ENV: "production" },
    )?.text();
    expect(previewRobots).toContain("Disallow: /");
    expect(
      crawlerResponse(new Request("https://siwa-palace-test.vercel.app/sitemap.xml"), {
        APP_ENV: "production",
      })?.status,
    ).toBe(404);
    expect(
      isIndexableProductionRequest(new Request("https://www.siwapalace.com/"), {
        APP_ENV: "production",
      }),
    ).toBe(true);
    expect(
      isIndexableProductionRequest(new Request("https://siwapalace.com/"), {
        APP_ENV: "staging",
      }),
    ).toBe(false);
    expect(
      securityHeaders(new Request("https://siwa-palace-test.vercel.app/"), {
        APP_ENV: "production",
      }).get("x-robots-tag"),
    ).toContain("noindex");
    expect(
      securityHeaders(new Request("https://siwapalace.com/"), {
        APP_ENV: "production",
      }).get("x-robots-tag"),
    ).toBeNull();
    for (const path of [
      "/admin",
      "/admin/users",
      "/account",
      "/auth",
      "/book/checkout",
      "/book/room/abc",
      "/book/confirmation/SP-1",
      "/manage",
      "/reset-password",
    ]) {
      expect(
        securityHeaders(new Request(`https://siwapalace.com${path}`), {
          APP_ENV: "production",
        }).get("x-robots-tag"),
        path,
      ).toContain("noindex");
    }
    for (const path of ["/rooms", "/book", "/administrator-guide"]) {
      expect(
        securityHeaders(new Request(`https://siwapalace.com${path}`), {
          APP_ENV: "production",
        }).get("x-robots-tag"),
        path,
      ).toBeNull();
    }
    const manifest = JSON.parse(publicFile("manifest.webmanifest")) as {
      name: string;
      theme_color: string;
    };
    expect(manifest.name).toBe("Siwa Palace");
    expect(manifest.theme_color).toMatch(/^#/);
    const llms = await crawlerResponse(new Request("https://www.siwapalace.com/llms.txt"), {
      APP_ENV: "production",
    })?.text();
    expect(llms).toContain("card details are not entered on the website");
    expect(llms).toContain("https://siwapalace.com/destination");
  });
});

describe("Owner-curated public imagery", () => {
  it("ships no illustrative editorial or room-reference stock in public code", () => {
    for (const file of [
      "routes/index.tsx",
      "routes/about.tsx",
      "routes/gallery.tsx",
      "routes/rooms.index.tsx",
      "routes/destination.tsx",
      "routes/image-sources.tsx",
      "components/BookingProperty.tsx",
      "components/Editorial.tsx",
      "lib/destination/guide.ts",
      "lib/room-reference-media.ts",
    ]) {
      const text = sourceFile(file);
      expect(text, file).not.toContain("editorial-media");
      expect(text, file).not.toContain("ROOM_REFERENCES");
      expect(text, file).not.toContain("DestFigure");
    }
  });
});

describe("LCP image loading", () => {
  it("serves the destination hero responsively like the other interior heroes", () => {
    // Without srcSet, phones downloaded the full 1400w hero as the LCP
    // image instead of the existing 768w variant.
    const guide = sourceFile("lib/destination/guide.ts");
    expect(guide).not.toContain(".webp");
    expect(sourceFile("routes/destination.tsx")).toContain("PLACE_IMAGES.shali.srcSet");
    expect(sourceFile("lib/place-images.ts")).toContain("siwa-place-shali");
    for (const route of ["about.tsx", "rooms.index.tsx", "contact.tsx", "gallery.tsx"]) {
      expect(sourceFile(`routes/${route}`), route).toContain("srcSet:");
    }
  });

  it("prioritizes the hero over the header and footer logos", () => {
    const home = sourceFile("routes/index.tsx");
    expect(home).toContain('fetchPriority="high"');
    expect(home).toContain('fetchPriority="low"');
    const chrome = sourceFile("components/SiteChrome.tsx");
    expect(chrome).toContain('fetchPriority="low"');
    expect(chrome).toContain('loading="lazy"');
    expect(sourceFile("components/Editorial.tsx")).toContain(
      'fetchPriority={priority ? "high" : "low"}',
    );
  });

  it("keeps gallery grid photos lazy so they never compete with the hero", () => {
    const gallery = sourceFile("routes/gallery.tsx");
    expect(gallery).not.toContain('loading={i < 3 ? "eager" : "lazy"}');
    expect(gallery).toContain('loading="lazy"');
  });
});

describe("Accessibility landmarks", () => {
  it("provides a skip link, main landmark and current-page navigation", () => {
    const chrome = sourceFile("components/SiteChrome.tsx");
    expect(chrome).toContain('href="#main-content"');
    expect(chrome).toContain('id="main-content"');
    expect(chrome).toContain('"aria-current": "page"');
    expect(chrome).not.toContain("siwa-logo-white-text.png");
    const admin = sourceFile("routes/_authenticated/admin.tsx");
    expect(admin).toContain('href="#admin-main-content"');
    expect(admin).toContain('id="admin-main-content"');
    expect(admin).toContain("skipToMainLabel(lang)");
    expect(chrome).toContain('role="group" aria-label={c("footer.follow")}');
    expect(chrome).toContain('aria-label={c("footer.preferences")}');
    expect(chrome.match(/role="group"/g)).toHaveLength(2);
    expect(sourceFile("routes/index.tsx")).toContain("aria-label={c(p.key)}");
  });
});
