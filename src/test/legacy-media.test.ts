import { beforeAll, describe, expect, it } from "vitest";
import {
  classifyPersistedMedia,
  isLegacyMediaUrl,
  isPlaceholderUrl,
  isRenderableMediaUrl,
  normalizeLegacyMediaUrl,
} from "@/lib/legacy-media";
import { mapApiCategory as toCategory, mapApiGallery as toGallery } from "@/lib/api/admin-data";
import { connectedSiteData, applySiteChanges } from "@/lib/dashboard-data";
import { loadAllTupleCopy } from "@/lib/tuple-copy";
import { importListingEditorial } from "@/lib/booking-listing";
import { guestView } from "@/lib/booking/guest-view";
import { seedData } from "@/lib/store";
import { seedBookingData } from "./fixtures/booking-fixture";
import { enrichBookingDemo } from "./fixtures/booking-demo-fixture";

const legacy = (id: number) => `/__l5e/assets-v1/abc123/siwa-palace-${id}.jpg`;
const caption = (en: string) => ({ en, ar: "", fr: "", de: "", it: "", es: "", ru: "" });

describe("legacy persisted media normalization (H2)", () => {
  it("maps a known retired photo id to its per-photo placeholder", () => {
    expect(normalizeLegacyMediaUrl(legacy(928885334))).toBe("/placeholder.svg#photo-928885334");
    expect(
      normalizeLegacyMediaUrl(
        "https://id-preview--x.lovable.app/__l5e/assets-v1/y/photo.jpg",
        "listing-photo-510467840",
      ),
    ).toBe("/placeholder.svg#photo-510467840");
  });

  it("maps unknown legacy urls to the generic placeholder", () => {
    expect(normalizeLegacyMediaUrl("https://x.lovableproject.com/assets-v1/room.jpg")).toBe(
      "/placeholder.svg",
    );
    expect(isLegacyMediaUrl(legacy(1))).toBe(true);
  });

  it("leaves owner uploads and current urls unchanged", () => {
    const signed =
      "https://example.supabase.co/storage/v1/object/sign/site-media/gallery/a.jpg?token=x";
    expect(normalizeLegacyMediaUrl(signed)).toBe(signed);
    expect(normalizeLegacyMediaUrl("/placeholder.svg#photo-1")).toBe("/placeholder.svg#photo-1");
    expect(isPlaceholderUrl("/placeholder.svg#photo-1")).toBe(true);
    expect(isPlaceholderUrl(signed)).toBe(false);
  });

  it("normalizes persisted gallery rows and marks them placeholders", () => {
    const item = toGallery({
      id: "listing-photo-928885334",
      url: legacy(928885334),
      type: "image",
      category: "hero",
      caption: caption("Hotel photographs"),
      alt: "Hotel photographs",
      visible: true,
      sort_order: 1000,
      is_placeholder: false,
    } as never);
    expect(item.url).toBe("/placeholder.svg#photo-928885334");
    expect(item.isPlaceholder).toBe(true);
    expect(item.caption.en).not.toBe("Hotel photographs");
    expect(item.alt).not.toBe("Hotel photographs");
    expect(item.visible).toBe(true);
    expect(item.order).toBe(1000);
  });

  it("preserves owner gallery edits, captions, order and visibility", () => {
    const item = toGallery({
      id: "owner-1",
      url: "https://cdn.example/pool.jpg",
      type: "image",
      category: "grounds",
      caption: caption("Our pool at dusk"),
      alt: "Pool",
      visible: false,
      sort_order: 7,
      is_placeholder: false,
    } as never);
    expect(item).toMatchObject({
      url: "https://cdn.example/pool.jpg",
      isPlaceholder: false,
      visible: false,
      order: 7,
      alt: "Pool",
    });
    expect(item.caption.en).toBe("Our pool at dusk");
  });

  it("normalizes persisted room category photos in order", () => {
    const category = toCategory({
      id: "listing-double",
      name: caption("Double"),
      description: caption(""),
      max_occupancy: 2,
      beds: "2 single beds",
      amenities: [],
      photos: [legacy(510467844), legacy(510467840), "https://cdn.example/real.jpg"],
      active: true,
    } as never);
    expect(category.photos).toEqual([
      "/placeholder.svg#photo-510467844",
      "/placeholder.svg#photo-510467840",
      "https://cdn.example/real.jpg",
    ]);
  });

  it("classifies room images as placeholders and preserves them on save", () => {
    const booking = seedBookingData();
    booking.categories[0]!.photos = [legacy(510467840), "https://cdn.example/real.jpg"];
    const site = connectedSiteData(seedData(), booking);
    const room = site.rooms.find((r) => r.id === booking.categories[0]!.id)!;
    expect(room.images[0]).toMatchObject({
      url: "/placeholder.svg#photo-510467840",
      isPlaceholder: true,
    });
    expect(room.images[1]).toMatchObject({
      url: "https://cdn.example/real.jpg",
      isPlaceholder: false,
    });

    const edited = {
      ...site,
      rooms: site.rooms.map((r) => (r.id === room.id ? { ...r, capacity: r.capacity + 1 } : r)),
    };
    const saved = applySiteChanges(booking, site, edited);
    const savedCategory = saved.categories.find((c) => c.id === room.id)!;
    // Ordering and cover bookkeeping survive an unrelated room edit.
    expect(savedCategory.photos).toEqual([
      "/placeholder.svg#photo-510467840",
      "https://cdn.example/real.jpg",
    ]);
  });

  it("guest booking view never renders a legacy or placeholder photo", () => {
    const booking = enrichBookingDemo(seedBookingData());
    const reservation = booking.reservations[0]!;
    const view = guestView(reservation, [], {
      id: reservation.categoryId,
      name: caption("Double"),
      photos: [legacy(510467840)],
    });
    expect(view.category?.photo).toBe("");
    const withReal = guestView(reservation, [], {
      id: reservation.categoryId,
      name: caption("Double"),
      photos: [legacy(510467840), "https://cdn.example/real.jpg"],
    });
    expect(withReal.category?.photo).toBe("https://cdn.example/real.jpg");
  });
});

describe("placeholder classification (H3)", () => {
  beforeAll(async () => {
    await loadAllTupleCopy();
  });
  it("listing import marks all 63 retired photos as placeholders", () => {
    const after = importListingEditorial(seedData());
    const listing = after.gallery.filter((g) => g.id.startsWith("listing-photo-"));
    expect(listing).toHaveLength(63);
    expect(listing.every((g) => g.isPlaceholder)).toBe(true);
    expect(listing.every((g) => g.caption.en !== "Hotel photographs")).toBe(true);
    expect(listing.every((g) => isPlaceholderUrl(g.url))).toBe(true);
    // No placeholder counts as an owner photograph.
    expect(after.gallery.filter((g) => g.visible && g.url && !g.isPlaceholder)).toHaveLength(0);
  });

  it("recognizes every placeholder URL form without false positives", () => {
    for (const url of [
      "/placeholder.svg",
      "/placeholder.svg#photo-1",
      "https://siwapalace.com/placeholder.svg#photo-1",
      "https://siwapalace.com/placeholder.svg?x=1",
      "placeholder.svg",
      "./placeholder.svg",
      "/PLACEHOLDER.SVG",
      "/%70laceholder.svg#photo-1",
      "  /placeholder.svg#photo-1  ",
    ]) {
      expect(isPlaceholderUrl(url), url).toBe(true);
      expect(classifyPersistedMedia(url, false).isPlaceholder, url).toBe(true);
    }
    for (const url of [
      "https://cdn.example/images/placeholder-pool.jpg",
      "https://cdn.example/pool.jpg?next=/placeholder.svg",
      "https://cdn.example/pool.jpg#placeholder.svg",
      "https://cdn.example/assets/placeholder.svg",
      "/images/placeholder.svg",
      "https://cdn.example/placeholder.svg.bak",
    ]) {
      expect(isPlaceholderUrl(url), url).toBe(false);
      expect(classifyPersistedMedia(url, false).isPlaceholder, url).toBe(false);
    }
    expect(normalizeLegacyMediaUrl("https://siwapalace.com/placeholder.svg#photo-1")).toBe(
      "https://siwapalace.com/placeholder.svg#photo-1",
    );
  });

  it("narrows legacy detection to historical hosts and asset paths", () => {
    for (const url of [
      "https://cdn.example/assets-v1/pool.jpg",
      "https://cdn.example/lovable-pool.jpg",
      "https://cdn.example/pool.jpg?source=lovable.app",
      "https://cdn.example/pool.jpg#assets-v1",
      "https://notlovable.app/pool.jpg",
      "https://lovable.app.example.com/pool.jpg",
    ]) {
      expect(isLegacyMediaUrl(url), url).toBe(false);
      expect(normalizeLegacyMediaUrl(url), url).toBe(url);
      expect(classifyPersistedMedia(url, false).isPlaceholder, url).toBe(false);
    }
    for (const url of [
      "/__l5e/assets-v1/abc/photo.jpg",
      "https://id-preview--x.lovable.app/photo.jpg",
      "https://x.lovableproject.com/photo.jpg",
      "/%5f%5fl5e/assets-v1/abc/photo.jpg",
    ]) {
      expect(isLegacyMediaUrl(url), url).toBe(true);
    }
  });

  it("handles empty, whitespace, malformed, encoded and null media safely", () => {
    expect(classifyPersistedMedia("", false)).toEqual({ url: "", isPlaceholder: true });
    expect(classifyPersistedMedia("   ", false)).toEqual({ url: "", isPlaceholder: true });
    expect(classifyPersistedMedia(null, false)).toEqual({ url: "", isPlaceholder: true });
    expect(classifyPersistedMedia(undefined, false)).toEqual({ url: "", isPlaceholder: true });
    expect(() => classifyPersistedMedia("https://[invalid", false)).not.toThrow();
    expect(classifyPersistedMedia("https://[invalid", false).isPlaceholder).toBe(true);
    expect(isRenderableMediaUrl("test")).toBe(false);
    expect(classifyPersistedMedia("test", false).isPlaceholder).toBe(true);
    expect(
      isRenderableMediaUrl(
        "/api/storage/objects/123e4567-e89b-12d3-a456-426614174000/download?exp=1&sig=x",
      ),
    ).toBe(true);
    expect(isRenderableMediaUrl("/images/siwa.webp")).toBe(true);
    expect(normalizeLegacyMediaUrl(null)).toBe("");
    const category = toCategory({
      id: "listing-double",
      name: caption("Double"),
      description: caption(""),
      max_occupancy: 2,
      beds: "2 single beds",
      amenities: [],
      photos: [null, "https://cdn.example/real.jpg"],
      active: true,
    } as never);
    // The API mapper drops empty photo entries instead of persisting them.
    expect(category.photos).toEqual(["https://cdn.example/real.jpg"]);
  });

  it("classifyPersistedMedia flags placeholder and legacy urls", () => {
    expect(classifyPersistedMedia("/placeholder.svg#photo-1", false).isPlaceholder).toBe(true);
    expect(classifyPersistedMedia(legacy(510467840), false).isPlaceholder).toBe(true);
    expect(classifyPersistedMedia("https://cdn.example/real.jpg", false).isPlaceholder).toBe(false);
    expect(classifyPersistedMedia("", true).isPlaceholder).toBe(true);
  });
});

describe("server-only import protection (H1)", () => {
  // The plugin instance in the real application config hides its options in
  // a closure, so these tests bind to that instance behaviorally: its
  // applyToEnvironment gate proves protection is enabled in the actual
  // build/serve configs, and isolated probes run the actual plugin array
  // from vite.config.ts (only the Nitro deploy plugins are filtered out;
  // the TanStack instance, aliases and React plugin are the application's).
  async function actualPlugins(command: "build" | "serve") {
    const configModule = await import("../../vite.config");
    const factory = configModule.default as unknown as (env: {
      command: string;
      mode: string;
    }) => Promise<{ plugins?: unknown[]; resolve?: unknown; define?: unknown }>;
    const resolved = await factory({
      command,
      mode: command === "build" ? "production" : "development",
    });
    const plugins = (resolved.plugins ?? []).flat(9).filter(
      (
        plugin,
      ): plugin is {
        name: string;
        enforce?: string;
        apply?: unknown;
        applyToEnvironment?: (env: { name: string }) => boolean;
      } =>
        !!plugin &&
        typeof plugin === "object" &&
        typeof (plugin as { name?: unknown }).name === "string" &&
        !(plugin as { name: string }).name.startsWith("nitro") &&
        !(plugin as { name: string }).name.startsWith("fullstack:"),
    );
    return { resolved, plugins };
  }

  it("actual application plugin has protection enabled in build and serve", async () => {
    for (const command of ["build", "serve"] as const) {
      const { plugins } = await actualPlugins(command);
      const protection = plugins.find(
        (plugin) => plugin.name === "tanstack-start-core:import-protection",
      );
      expect(protection, command).toBeDefined();
      expect(protection?.enforce, command).toBe("pre");
      // No apply restriction: the plugin runs in both build and serve.
      expect(protection?.apply, command).toBeUndefined();
      // applyToEnvironment returns false when importProtection is disabled,
      // so this fails if the real config ever passes enabled: false.
      expect(protection?.applyToEnvironment?.({ name: "client" }), command).toBe(true);
      expect(protection?.applyToEnvironment?.({ name: "ssr" }), command).toBe(true);
    }
  }, 30_000);

  async function withProbeFixture<T>(
    rootSource: string,
    run: (fixture: string) => Promise<T>,
  ): Promise<T> {
    const { mkdtemp, mkdir, writeFile, symlink, rm } = await import("node:fs/promises");
    const path = await import("node:path");
    // Fixture lives inside the repo so route-tree generation stays on one
    // filesystem; it is always removed, even when the probe fails.
    const fixture = await mkdtemp(path.join(process.cwd(), ".siwa-import-protection-"));
    try {
      await mkdir(path.join(fixture, "src", "routes"), { recursive: true });
      await symlink(path.resolve("node_modules"), path.join(fixture, "node_modules"), "dir");
      await writeFile(path.join(fixture, "package.json"), '{"type":"module"}');
      await writeFile(
        path.join(fixture, "tsconfig.json"),
        '{"compilerOptions":{"jsx":"react-jsx","module":"ESNext","moduleResolution":"bundler","target":"ES2022"}}',
      );
      await writeFile(path.join(fixture, "src", "routes", "__root.tsx"), rootSource);
      await writeFile(
        path.join(fixture, "src", "router.tsx"),
        [
          'import { createRouter } from "@tanstack/react-router";',
          'import { routeTree } from "./routeTree.gen";',
          "export const getRouter = () => createRouter({ routeTree });",
          "",
        ].join("\n"),
      );
      return await run(fixture);
    } finally {
      await rm(fixture, { recursive: true, force: true });
    }
  }

  const secretImportRoot = [
    'import { createRootRoute, Outlet } from "@tanstack/react-router";',
    'import { handleApiProxy } from "@/lib/api/proxy.server";',
    "export const Route = createRootRoute({ component: () => <div>{String(!!handleApiProxy)}<Outlet /></div> });",
    "",
  ].join("\n");

  it("actual application config rejects a client import of a secret-bearing *.server.* module at build", async () => {
    const { build } = await import("vite");
    await withProbeFixture(secretImportRoot, async (fixture) => {
      const { resolved, plugins } = await actualPlugins("build");
      await expect(
        build({
          ...resolved,
          root: fixture,
          configFile: false,
          logLevel: "silent",
          plugins,
        } as never),
      ).rejects.toThrow(
        /Import denied in client environment[\s\S]*Denied by file pattern: \*\*\/\*\.server\.\*[\s\S]*proxy\.server/,
      );
    });
  }, 60_000);

  it("actual application config rejects the server-only specifier at build", async () => {
    const { build } = await import("vite");
    const specifierRoot = [
      'import { createRootRoute, Outlet } from "@tanstack/react-router";',
      'import "@tanstack/react-start/server-only";',
      "export const Route = createRootRoute({ component: () => <div><Outlet /></div> });",
      "",
    ].join("\n");
    await withProbeFixture(specifierRoot, async (fixture) => {
      const { resolved, plugins } = await actualPlugins("build");
      await expect(
        build({
          ...resolved,
          root: fixture,
          configFile: false,
          logLevel: "silent",
          plugins,
        } as never),
      ).rejects.toThrow(/Import denied in client environment/);
    });
  }, 60_000);

  it("actual application config rejects a client import of a *.server.* module in serve mode", async () => {
    const { createServer } = await import("vite");
    await withProbeFixture(secretImportRoot, async (fixture) => {
      const { resolved, plugins } = await actualPlugins("serve");
      const server = await createServer({
        ...resolved,
        root: fixture,
        configFile: false,
        logLevel: "silent",
        plugins,
        server: { host: "127.0.0.1", port: 0, watch: null, hmr: false },
        optimizeDeps: { noDiscovery: true, include: [] },
      } as never);
      try {
        // Exercise the serve-mode client transform pipeline directly; an
        // HTTP fetch under jsdom is not a reliable transport for this.
        await expect(
          server.environments.client.transformRequest("/src/routes/__root.tsx"),
        ).rejects.toThrow(
          /Import denied in client environment[\s\S]*Denied by file pattern: \*\*\/\*\.server\.\*[\s\S]*proxy\.server/,
        );
      } finally {
        await server.close();
      }
    });
  }, 60_000);
});
