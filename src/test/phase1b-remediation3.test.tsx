import { cleanup, render, screen } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { afterEach, describe, expect, it } from "vitest";
import { ListedRoomCard } from "@/components/BookingProperty";
import { RoomPhotoLink } from "@/components/RoomPhotoLink";
import { I18nProvider } from "@/lib/i18n";
import {
  classifyPersistedMedia,
  isLegacyMediaUrl,
  normalizeLegacyMediaUrl,
} from "@/lib/legacy-media";
import { COPY } from "@/lib/site-copy";
import { siteData as arSite } from "@/lib/tuple-copy/ar";
import { siteData as frSite } from "@/lib/tuple-copy/fr";
import type { Room } from "@/lib/types";
import { Route as HomeRoute } from "@/routes/index";
import { Route as GalleryRoute } from "@/routes/gallery";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Remediation 3: trailing-dot Lovable hostnames (H2)", () => {
  it("normalizes trailing-dot hosts in both domain families to placeholders", () => {
    for (const url of [
      "https://id-preview--example.lovable.app./pool.jpg",
      "https://example.lovable.app./pool.jpg",
      "https://lovable.app./pool.jpg",
      "https://example.lovableproject.com./pool.jpg",
      "https://preview.example.lovableproject.com./pool.jpg",
      "https://lovableproject.com./pool.jpg",
      "https://ID-PREVIEW--EXAMPLE.LOVABLE.APP./pool.jpg",
    ]) {
      expect(isLegacyMediaUrl(url), url).toBe(true);
      expect(normalizeLegacyMediaUrl(url), url).toBe("/placeholder.svg");
      expect(classifyPersistedMedia(url, false).isPlaceholder, url).toBe(true);
    }
    // Known retired ids keep their per-photo placeholder through the dot.
    expect(
      normalizeLegacyMediaUrl(
        "https://id-preview--x.lovable.app./__l5e/assets-v1/y/siwa-palace-510467840.jpg",
      ),
    ).toBe("/placeholder.svg#photo-510467840");
  });

  it("does not match unrelated domains or legitimate external urls", () => {
    for (const url of [
      "https://notlovable.app.example.com/pool.jpg",
      "https://notlovable.app./pool.jpg",
      "https://lovable.app.example.com./pool.jpg",
      "https://example.com./lovable-pool.jpg",
      "https://cdn.example/assets-v1/pool.jpg",
      "https://cdn.example/pool.jpg?source=lovable.app.",
    ]) {
      expect(isLegacyMediaUrl(url), url).toBe(false);
      expect(normalizeLegacyMediaUrl(url), url).toBe(url);
      expect(classifyPersistedMedia(url, false).isPlaceholder, url).toBe(false);
    }
    expect(() => isLegacyMediaUrl("https://[invalid")).not.toThrow();
    expect(isLegacyMediaUrl("https://[invalid")).toBe(false);
  });
});

type MetaEntry = { name?: string; property?: string; content?: string };

function routeMeta(route: unknown): MetaEntry[] {
  const head = (route as { options: { head: () => { meta: MetaEntry[] } } }).options.head;
  return head().meta;
}

function metaContent(meta: MetaEntry[], key: string): string {
  const entry = meta.find((m) => m.name === key || m.property === key);
  if (!entry?.content) throw new Error(`missing meta ${key}`);
  return entry.content;
}

describe("Remediation 3: honest home and gallery metadata (H3)", () => {
  it("actual route metadata never claims hotel photographs exist", () => {
    for (const [label, route] of [
      ["home", HomeRoute],
      ["gallery", GalleryRoute],
    ] as const) {
      const meta = routeMeta(route);
      for (const key of ["description", "og:description"]) {
        const content = metaContent(meta, key);
        expect(content, `${label} ${key}`).not.toMatch(/actual hotel photographs/i);
        expect(content, `${label} ${key}`).not.toMatch(/^Hotel photographs/i);
        expect(content, `${label} ${key}`).not.toMatch(/Images of Siwa Palace/i);
      }
    }
    const gallery = routeMeta(GalleryRoute);
    expect(metaContent(gallery, "description")).toContain("Photographs of Siwa Palace");
    expect(metaContent(gallery, "description")).not.toContain("Illustrative");
    expect(metaContent(gallery, "og:description")).toContain("Photographs of Siwa Palace");
    expect(metaContent(gallery, "og:description")).not.toContain("Illustrative");
  });
});

const BADGE_EN = COPY["room.photoBadge"];
const BADGE_AR = arSite["room.photoBadge"];
const BADGE_FR = frSite["room.photoBadge"];

function roomWith(images: Room["images"]): Room {
  const name = {
    en: "Double Room",
    ar: "غرفة مزدوجة",
    fr: "Chambre double",
    de: "Doppelzimmer",
    it: "Camera doppia",
    es: "Habitación doble",
    ru: "Двухместный номер",
  };
  return {
    id: "listing-double",
    name,
    description: { ...name, en: "A room", ar: "غرفة", fr: "Une chambre" },
    category: "double",
    capacity: 2,
    inventory: 1,
    baseRateUSD: 0,
    amenities: [],
    images,
    active: true,
  };
}

const placeholderImage = {
  id: "p1",
  url: "/placeholder.svg#photo-510467840",
  alt: "",
  isPlaceholder: true,
};
const realImage = {
  id: "r1",
  url: "https://cdn.example/real-room.jpg",
  alt: "Double Room",
  isPlaceholder: false,
};

async function renderCard(room: Room, lang = "en") {
  localStorage.setItem("siwapalace.lang", lang);
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const indexRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <ListedRoomCard room={room} />,
  });
  const roomRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "/rooms/$roomId",
    component: () => <div>room</div>,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([indexRoute, roomRoute]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <I18nProvider>
      <RouterProvider router={router} />
    </I18nProvider>,
  );
}

describe("Remediation 3: accessible names disclose placeholder state (H3)", () => {
  it("zero real photos: link name carries the localized placeholder badge", async () => {
    await renderCard(roomWith([placeholderImage]));
    expect(await screen.findByRole("link", { name: `Double Room — ${BADGE_EN}` })).toBeTruthy();
  });

  it("one real owner photo: link name is the room name only", async () => {
    await renderCard(roomWith([realImage]));
    // Image link and heading link share the room name; neither discloses a
    // placeholder when a real photo is shown.
    expect((await screen.findAllByRole("link", { name: "Double Room" })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: new RegExp(BADGE_EN) })).toBeNull();
  });

  it("mixed real and placeholder photos: real photo governs the name", async () => {
    await renderCard(roomWith([placeholderImage, realImage]));
    expect((await screen.findAllByRole("link", { name: "Double Room" })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: new RegExp(BADGE_EN) })).toBeNull();
  });

  it("placeholder disclosure is localized, not hardcoded English", async () => {
    await renderCard(roomWith([placeholderImage]), "ar");
    expect(await screen.findByRole("link", { name: `غرفة مزدوجة — ${BADGE_AR}` })).toBeTruthy();
    cleanup();
    await renderCard(roomWith([placeholderImage]), "fr");
    expect(await screen.findByRole("link", { name: `Chambre double — ${BADGE_FR}` })).toBeTruthy();
  });

  it("shared RoomPhotoLink used by booking and rooms cards discloses placeholders", async () => {
    localStorage.setItem("siwapalace.lang", "en");
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/",
      component: () => (
        <div>
          <RoomPhotoLink
            to="/rooms/$roomId"
            params={{ roomId: "preference-double" }}
            name="Double room — View photos & details"
            hasRealPhoto={false}
          >
            <img src="/placeholder.svg" alt="" />
          </RoomPhotoLink>
          <RoomPhotoLink
            to="/rooms/$roomId"
            params={{ roomId: "listing-double" }}
            name="Double Room"
            hasRealPhoto
          >
            <img src="https://cdn.example/real-room.jpg" alt="Double Room" />
          </RoomPhotoLink>
        </div>
      ),
    });
    const roomRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/rooms/$roomId",
      component: () => <div>room</div>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute, roomRoute]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>,
    );
    expect(
      await screen.findByRole("link", {
        name: `Double room — View photos & details — ${BADGE_EN}`,
      }),
    ).toBeTruthy();
    expect(await screen.findByRole("link", { name: "Double Room" })).toBeTruthy();
  });
});
