import { cleanup, render, screen } from "@testing-library/react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { ListedRoomCard } from "@/components/BookingProperty";
import { I18nProvider } from "@/lib/i18n";
import { ownerMediaPool, MEDIA_SLOTS } from "@/lib/media";
import { seedData } from "@/lib/store";
import type { GalleryItem, Room } from "@/lib/types";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const singleRoom: Room = {
  id: "listing-single",
  name: { en: "Single", ar: "مفردة", fr: "", de: "", it: "", es: "", ru: "" },
  description: { en: "", ar: "", fr: "", de: "", it: "", es: "", ru: "" },
  category: "single",
  capacity: 1,
  minCapacity: 1,
  inventory: 5,
  baseRateUSD: 15,
  perPersonRateUSD: 15,
  depositPercent: 25,
  amenities: [],
  images: [
    {
      id: "owner-single-1",
      url: "https://cdn.example/owner-single.webp",
      alt: "Single room at Siwa Palace",
      isPlaceholder: false,
    },
  ],
  active: true,
};

describe("listed Single card pricing (root-cause regression)", () => {
  it("shows $15 per night, per-person rate and 25% deposit on listing-single", async () => {
    localStorage.setItem("siwapalace.lang", "en");
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const indexRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/",
      component: () => <ListedRoomCard room={singleRoom} />,
    });
    const roomRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/rooms/$roomId",
      component: () => <div>room</div>,
    });
    const bookRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "/book",
      component: () => <div>book</div>,
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([indexRoute, roomRoute, bookRoute]),
      history: createMemoryHistory({ initialEntries: ["/"] }),
    });
    render(
      <I18nProvider>
        <RouterProvider router={router} />
      </I18nProvider>,
    );
    const summary = await screen.findByTestId("room-price-summary");
    expect(summary.textContent).toContain("$15");
    expect(summary.textContent).toContain("25%");
    expect(summary.textContent?.toLowerCase()).toContain("deposit");
  });

  it("every public room surface renders the shared price summary", () => {
    for (const file of [
      "src/components/RoomCard.tsx",
      "src/components/BookingProperty.tsx",
      "src/routes/rooms.$roomId.tsx",
    ]) {
      expect(readFileSync(file, "utf8"), file).toContain("RoomPriceSummary");
    }
    // Listed detail branch and generic detail branch both render it.
    const detail = readFileSync("src/routes/rooms.$roomId.tsx", "utf8");
    expect(detail.match(/<RoomPriceSummary/g)).toHaveLength(2);
  });
});

function galleryItem(id: string, category: string, order: number): GalleryItem {
  return {
    id,
    url: `https://cdn.example/${id}.webp`,
    displayUrl: `https://cdn.example/${id}.webp`,
    type: "image",
    categoryId: null,
    category,
    caption: { en: id, ar: "", fr: "", de: "", it: "", es: "", ru: "" },
    alt: id,
    visible: true,
    order,
    isPlaceholder: false,
  };
}

describe("owner-curated public media", () => {
  it("ownerMediaPool prefers curated slots and de-duplicates across slots", () => {
    const data = seedData();
    data.galleryCategories = [];
    data.gallery = [
      galleryItem("experience-1", MEDIA_SLOTS.experience, 1),
      galleryItem("curated-1", MEDIA_SLOTS.homeImpressions, 2),
      galleryItem("curated-2", MEDIA_SLOTS.homeImpressions, 1),
      galleryItem("about-1", MEDIA_SLOTS.aboutStory, 1),
    ];
    const pool = ownerMediaPool(data, [
      MEDIA_SLOTS.homeImpressions,
      MEDIA_SLOTS.aboutStory,
      MEDIA_SLOTS.experience,
    ]);
    expect(pool.map((item) => item.id)).toEqual([
      "curated-2",
      "curated-1",
      "about-1",
      "experience-1",
    ]);
  });

  it("no public page or component renders illustrative stock or captions", () => {
    for (const file of [
      "src/routes/index.tsx",
      "src/routes/about.tsx",
      "src/routes/gallery.tsx",
      "src/routes/rooms.index.tsx",
      "src/routes/rooms.$roomId.tsx",
      "src/routes/destination.tsx",
      "src/routes/image-sources.tsx",
      "src/components/BookingProperty.tsx",
      "src/components/Editorial.tsx",
      "src/components/RoomPhotoGallery.tsx",
      "src/lib/destination/guide.ts",
      "src/lib/room-reference-media.ts",
    ]) {
      const text = readFileSync(file, "utf8");
      expect(text, file).not.toContain("editorial-media");
      expect(text, file).not.toContain("DestFigure");
      expect(text, file).not.toContain("ROOM_REFERENCES");
      expect(text, file).not.toContain('c("gal.illustrative")');
      expect(text, file).not.toContain("illustrative-strip");
    }
    // Plan your journey section draws from the owner trip/curated pool.
    const home = readFileSync("src/routes/index.tsx", "utf8");
    expect(home).toContain('caption={c("home.practicalTitle")}');
    expect(home).toContain("MEDIA_SLOTS.trip");
  });
});
