import { cleanup, render, screen, waitFor } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalizedPageMetadata } from "@/components/LocalizedPageMetadata";
import { I18nProvider } from "@/lib/i18n";
import { EXTRA_LANGUAGES, loadExtraLang, type SiteLang } from "@/lib/locales";
import { COPY, copyFor, type CopyKey } from "@/lib/site-copy";
import { siteData as arSite } from "@/lib/tuple-copy/ar";
import { siteData as deSite } from "@/lib/tuple-copy/de";
import { siteData as esSite } from "@/lib/tuple-copy/es";
import { siteData as frSite } from "@/lib/tuple-copy/fr";
import { siteData as itSite } from "@/lib/tuple-copy/it";
import { siteData as ruSite } from "@/lib/tuple-copy/ru";

const SITE_BY_INDEX = [COPY, arSite, frSite, deSite, itSite, esSite, ruSite] as const;
const copyAt = (key: CopyKey, index: number) => SITE_BY_INDEX[index]?.[key] ?? "";
import { seedData } from "@/lib/store";
import type { StoreData } from "@/lib/types";
import { Route as GalleryRoute } from "@/routes/gallery";

const store = vi.hoisted(() => ({ data: null as StoreData | null }));

// PageShell measures its header with ResizeObserver, which jsdom lacks.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as typeof ResizeObserver;

vi.mock("@/lib/auth-context", () => ({
  useGuestAuth: () => ({ user: null, loading: false }),
}));

vi.mock("@/lib/store-context", () => ({
  useStore: () => ({ data: store.data, update: async () => false, ready: true }),
  StoreProvider: ({ children }: { children: React.ReactNode }) => children,
}));

const AUTHORED = ["en", "ar", "fr", "de", "it", "es", "ru"] as const;

beforeEach(() => {
  store.data = seedData();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.head.innerHTML = "";
  document.title = "";
});

function seedHead(description: string) {
  document.head.innerHTML = [
    `<meta name="description" content="${description}">`,
    `<meta property="og:description" content="${description}">`,
    `<meta property="og:title" content="SSR title">`,
    `<meta name="twitter:title" content="SSR title">`,
  ].join("");
  document.title = "SSR title";
}

function metaContent(selector: string): string {
  return document.querySelector(selector)?.getAttribute("content") ?? "";
}

async function renderMetadata(path: string, lang: SiteLang) {
  localStorage.setItem("siwapalace.lang", lang);
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <LocalizedPageMetadata />
        <Outlet />
      </>
    ),
  });
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path,
    component: () => <div>page</div>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <I18nProvider>
      <RouterProvider router={router} />
    </I18nProvider>,
  );
  await screen.findByText("page");
}

describe("Remediation 4: gallery metadata after hydration", () => {
  it("SSR route metadata matches the authored English gallery description", () => {
    const head = (
      GalleryRoute as unknown as {
        options: { head: () => { meta: { name?: string; property?: string; content?: string }[] } };
      }
    ).options.head();
    const description = head.meta.find((m) => m.name === "description")?.content;
    const og = head.meta.find((m) => m.property === "og:description")?.content;
    expect(description).toBe(COPY["gal.metaDescription"]);
    expect(og).toContain("Photographs of Siwa Palace");
    expect(og).not.toContain("Illustrative");
  });

  it("hydrated gallery description is truthful and non-empty in all seven authored languages", async () => {
    for (const [index, lang] of AUTHORED.entries()) {
      seedHead(COPY["gal.metaDescription"]);
      await renderMetadata("/gallery", lang);
      const expected = copyAt("gal.metaDescription", index) ?? "";
      await waitFor(() => {
        expect(metaContent('meta[name="description"]'), lang).toBe(expected);
        expect(metaContent('meta[property="og:description"]'), lang).toBe(expected);
      });
      expect(expected.trim(), lang).not.toBe("");
      // English matches the URL language, so the stronger SSR title is
      // preserved. Other interface languages still localize the tab.
      if (lang === "en") expect(document.title, lang).toBe("SSR title");
      else expect(document.title, lang).toContain(copyAt("gal.title", index));
      cleanup();
    }
  });

  it("keeps the room type in the browser title after hydration", async () => {
    seedHead("SSR description");
    await renderMetadata("/rooms/preference-double", "ar");
    await waitFor(() => {
      expect(document.title).toContain("غرفة مزدوجة");
      expect(document.title).toContain("سيوة بالاس");
      expect(metaContent('meta[name="description"]')).toContain("51.30");
    });
    cleanup();
    seedHead("Triple room for 2 to 3 guests at USD 62.70 including tax");
    document.title = "Triple room at Siwa Palace | Siwa Oasis, Egypt";
    await renderMetadata("/rooms/preference-triple", "en");
    await waitFor(() => {
      expect(document.title).toBe("Triple room at Siwa Palace | Siwa Oasis, Egypt");
      expect(metaContent('meta[name="description"]')).toContain("62.70");
    });
  });

  it("hydrated gallery description is localized and non-empty in extra locales missing hero.lead", async () => {
    for (const lang of ["nl", "ja", "uk"] as const) {
      await loadExtraLang(lang);
      // The old generic overwrite used hero.lead, which these locales lack.
      expect(copyFor(lang, "hero.lead"), lang).toBe("");
      seedHead(COPY["gal.metaDescription"]);
      await renderMetadata("/gallery", lang);
      const expected = copyFor(lang, "gal.metaDescription");
      expect(expected.trim(), lang).not.toBe("");
      expect(expected, lang).not.toBe(COPY["gal.metaDescription"]);
      await waitFor(() => {
        expect(metaContent('meta[name="description"]'), lang).toBe(expected);
        expect(metaContent('meta[property="og:description"]'), lang).toBe(expected);
      });
      cleanup();
    }
  });

  it("gallery metadata and lead copy exist in all 36 extra locales", async () => {
    expect(EXTRA_LANGUAGES).toHaveLength(36);
    for (const { code } of EXTRA_LANGUAGES) {
      await loadExtraLang(code);
      expect(copyFor(code, "gal.metaDescription").trim(), code).not.toBe("");
      expect(copyFor(code, "gal.leadIllustrative").trim(), code).not.toBe("");
      if (code !== "en-GB") {
        expect(copyFor(code, "gal.metaDescription"), code).not.toBe(COPY["gal.metaDescription"]);
        expect(copyFor(code, "gal.leadIllustrative"), code).not.toBe(COPY["gal.leadIllustrative"]);
      }
    }
  });

  it("other routes sharing the component never publish an empty description in extra locales", async () => {
    await loadExtraLang("nl");
    for (const path of ["/", "/rooms", "/destination", "/about", "/book"]) {
      seedHead("SSR description");
      await renderMetadata(path, "nl");
      await waitFor(() => {
        expect(metaContent('meta[name="description"]').trim(), path).not.toBe("");
        expect(metaContent('meta[property="og:description"]').trim(), path).not.toBe("");
      });
      // Routes that fell through to the untranslated hero.lead now use the
      // localized generic fallback instead of an empty string.
      if (path !== "/") {
        expect(metaContent('meta[name="description"]'), path).toBe(
          copyFor("nl", "footer.planNote"),
        );
      }
      cleanup();
    }
  });
});

const GalleryPage = (GalleryRoute as unknown as { options: { component: () => React.JSX.Element } })
  .options.component;

async function renderGallery(lang: SiteLang) {
  localStorage.setItem("siwapalace.lang", lang);
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const paths = [
    "/",
    "/rooms",
    "/destination",
    "/gallery",
    "/about",
    "/faq",
    "/contact",
    "/book",
    "/manage",
  ];
  const routes = paths.map((path) =>
    createRoute({
      getParentRoute: () => rootRoute,
      path,
      component: path === "/gallery" ? GalleryPage : () => <div>{path}</div>,
    }),
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: ["/gallery"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

function ownerPhoto() {
  return {
    id: "owner-photo-1",
    url: "https://cdn.example/owner-hotel.jpg",
    type: "image" as const,
    categoryId: null,
    category: "property",
    caption: { en: "Owner hotel", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
    alt: "Owner hotel",
    visible: true,
    order: 0,
    isPlaceholder: false,
  };
}

describe("Remediation 4: gallery visible lead", () => {
  it("zero owner photographs: lead stays the neutral owner-media lead", async () => {
    store.data = seedData();
    await renderGallery("en");
    expect(await screen.findByText(COPY["gal.lead"])).toBeTruthy();
    expect(screen.queryByText(COPY["gal.leadIllustrative"])).toBeNull();
  });

  it("zero owner photographs: neutral lead is localized in Arabic and an extra locale", async () => {
    store.data = seedData();
    await renderGallery("ar");
    expect(await screen.findByText(copyAt("gal.lead", 1))).toBeTruthy();
    cleanup();
    await loadExtraLang("nl");
    await renderGallery("nl");
    expect(await screen.findByText(copyFor("nl", "gal.lead"))).toBeTruthy();
  });

  it("owner photographs available: lead accurately mentions Siwa Palace images", async () => {
    const data = seedData();
    data.gallery = [ownerPhoto()];
    store.data = data;
    await renderGallery("en");
    expect(await screen.findByText(COPY["gal.lead"])).toBeTruthy();
    expect(screen.queryByText(COPY["gal.leadIllustrative"])).toBeNull();
  });

  it("mixed owner and placeholder photographs: owner state governs the lead", async () => {
    const data = seedData();
    data.gallery = [
      ownerPhoto(),
      {
        ...ownerPhoto(),
        id: "placeholder-1",
        url: "/placeholder.svg#photo-1",
        isPlaceholder: true,
        order: 1,
      },
    ];
    store.data = data;
    await renderGallery("en");
    expect(await screen.findByText(COPY["gal.lead"])).toBeTruthy();
  });
});
