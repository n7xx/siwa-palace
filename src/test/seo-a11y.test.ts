import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { crawlerResponse } from "@/lib/security-headers.server";
import {
  breadcrumbJsonLd,
  canonicalMetadata,
  canonicalUrl,
  lodgingJsonLd,
} from "@/lib/social-metadata";
import { DEST_LIST, EDITORIAL_CREDITS } from "@/lib/editorial-media";

const publicFile = (name: string) => readFileSync(`public/${name}`, "utf8");
const sourceFile = (path: string) => readFileSync(`src/${path}`, "utf8");

describe("SEO and AEO metadata", () => {
  it("builds canonical and og:url on the production origin", () => {
    expect(canonicalUrl("/")).toBe("https://siwapalace.com/");
    expect(canonicalUrl("/rooms")).toBe("https://siwapalace.com/rooms");
    const rooms = canonicalMetadata("/rooms");
    expect(rooms.links).toEqual([{ rel: "canonical", href: "https://siwapalace.com/rooms" }]);
    expect(rooms.meta).toEqual([{ property: "og:url", content: "https://siwapalace.com/rooms" }]);
  });

  it("publishes lodging structured data without invented ratings or prices", () => {
    const script = lodgingJsonLd();
    expect(script.type).toBe("application/ld+json");
    const data = JSON.parse(script.children) as Record<string, unknown>;
    const graph = data["@graph"] as Record<string, unknown>[];
    expect(graph.flatMap((node) => [node["@type"]].flat())).toContain("LodgingBusiness");
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain("aggregateRating");
    expect(serialized).not.toContain("priceRange");
    expect(serialized).not.toContain("offers");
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
    expect(sitemap).not.toContain("/admin");
    expect(sitemap).not.toContain("listing-");
    const manifest = JSON.parse(publicFile("manifest.webmanifest")) as {
      name: string;
      theme_color: string;
    };
    expect(manifest.name).toBe("Siwa Palace");
    expect(manifest.theme_color).toMatch(/^#/);
    const llms = publicFile("llms.txt");
    expect(llms).toContain("no payment is taken on the website");
    expect(llms).toContain("https://siwapalace.com/destination");
  });
});

describe("Licensed editorial imagery", () => {
  it("serves responsive WebP variants with credits", () => {
    expect(DEST_LIST.length).toBeGreaterThan(0);
    for (const image of DEST_LIST) {
      expect(image.src).toContain(".webp");
      expect(image.srcSet).toContain("w,");
      expect(image.credit).toContain("Wikimedia Commons");
      expect(image.w).toBeGreaterThan(0);
      expect(image.h).toBeGreaterThan(0);
    }
    expect(EDITORIAL_CREDITS.join(" ")).toContain("CC BY");
  });
});

describe("Accessibility landmarks", () => {
  it("provides a skip link, main landmark and current-page navigation", () => {
    const chrome = sourceFile("components/SiteChrome.tsx");
    expect(chrome).toContain('href="#main-content"');
    expect(chrome).toContain('id="main-content"');
    expect(chrome).toContain('"aria-current": "page"');
    expect(chrome).not.toContain("siwa-logo-white-text.png");
  });
});
