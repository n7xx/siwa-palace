import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { mapApiRoom } from "@/lib/api/admin-data";
import { isPublicBookableCategory } from "@/lib/booking/public-search";
import { emptyBookingData } from "@/lib/booking/seed";
import type { BookingData, L7, RoomCategory } from "@/lib/booking/types";
import { connectedSiteData } from "@/lib/dashboard-data";
import { buildListingSeedRows } from "@/lib/listing-seed";
import { canonicalRoomCategories } from "@/lib/room-categories";
import type { StoreData } from "@/lib/types";

const name = (en: string): L7 => ({ en, ar: "", fr: "", de: "", it: "", es: "", ru: "" }) as L7;
const category = (id: string, en: string, maxOccupancy: number, extra = {}): RoomCategory => ({
  id,
  name: name(en),
  description: name(""),
  maxOccupancy,
  beds: "",
  amenities: [],
  photos: [],
  active: true,
  ...extra,
});
const editorial = {
  version: 4,
  rooms: [],
  bookings: [],
  gallery: [],
  galleryCategories: [],
  content: [],
  faqs: [],
  settings: {
    taxPercent: 0,
    depositPercent: 0,
    childrenEnabled: true,
    maxOccupancyPerRoom: 3,
    contact: { phone: "", email: "", address: "", mapUrl: "" },
    checkInTime: "14:00",
    checkOutTime: "12:00",
    cancellationPolicy: name(""),
  },
} as StoreData;

describe("three room categories and physical room details", () => {
  it("keeps only Single, Double and Triple in canonical order", () => {
    const rows = [
      category("suite", "Suite", 4),
      category("triple", "Triple", 3),
      category("double-old", "Double", 2, { archived: true, active: false }),
      category("single", "Single", 1),
      category("double", "Double", 2),
      category("wrong", "Triple", 2),
    ];
    expect(canonicalRoomCategories(rows).map((c) => c.id)).toEqual(["single", "double", "triple"]);
    expect(isPublicBookableCategory(category("suite", "Suite", 4))).toBe(false);
    expect(isPublicBookableCategory(category("double", "Double", 2))).toBe(true);
    expect(isPublicBookableCategory(category("double", "Double", 3))).toBe(false);
  });

  it("maps every physical room detail from the admin API", () => {
    expect(
      mapApiRoom({
        id: "room-101",
        category_id: "double",
        label: "101",
        description: { en: "Garden room", ar: "غرفة على الحديقة" },
        amenities: ["wifi", "privateBathroom"],
        photos: ["storage://123e4567-e89b-42d3-a456-426614174000"],
        beds: "1 king bed",
        size_sqm: "32.50",
        floor_label: "Ground",
        view_label: "Garden",
        status: "maintenance",
        notes: "Internal only",
        active: true,
      }),
    ).toMatchObject({
      label: "101",
      amenities: ["wifi", "privateBathroom"],
      photos: ["storage://123e4567-e89b-42d3-a456-426614174000"],
      beds: "1 king bed",
      sizeSqm: 32.5,
      floorLabel: "Ground",
      viewLabel: "Garden",
      status: "maintenance",
      notes: "Internal only",
    });
  });

  it("shows physical room photos and details first on the website projection", () => {
    const booking: BookingData = {
      ...emptyBookingData(),
      categories: [
        {
          ...category("double", "Double", 2),
          photos: ["https://example.com/category.jpg"],
          publicRooms: [
            {
              id: "room-101",
              categoryId: "double",
              label: "101",
              description: name("Garden room"),
              amenities: ["wifi"],
              photos: ["https://example.com/room-101.jpg"],
              photoAlts: ["Room 101 garden view"],
              beds: "1 king bed",
              sizeSqm: 32.5,
              floorLabel: "Ground",
              viewLabel: "Garden",
              status: "in_service",
              active: true,
            },
          ],
        },
        category("suite", "Suite", 4),
      ],
    };
    const site = connectedSiteData(editorial, booking);
    expect(site.rooms.map((room) => room.name.en)).toEqual(["Double"]);
    expect(site.rooms[0]?.images).toEqual([
      expect.objectContaining({
        url: "https://example.com/room-101.jpg",
        alt: "Room 101 garden view",
      }),
    ]);
    expect(site.rooms[0]?.physicalRooms?.[0]).toMatchObject({
      label: "101",
      beds: "1 king bed",
      sizeSqm: 32.5,
      floorLabel: "Ground",
      viewLabel: "Garden",
    });
  });

  it("seeds only the three canonical categories", () => {
    const booking: BookingData = {
      ...emptyBookingData(),
      categories: [
        category("suite", "Suite", 4),
        category("single", "Single", 1),
        category("double", "Double", 2),
        category("triple", "Triple", 3),
      ],
    };
    expect(buildListingSeedRows(booking, editorial).room_categories.map((row) => row.id)).toEqual([
      "single",
      "double",
      "triple",
    ]);
  });

  it("wires room photo upload and individual rooms into dashboard and website", () => {
    const inventory = readFileSync("src/routes/_authenticated/admin.inventory.tsx", "utf8");
    const detail = readFileSync("src/routes/rooms.$roomId.tsx", "utf8");
    const migration = readFileSync(
      "backend/migrations/0039_room_details_three_categories.sql",
      "utf8",
    );
    expect(inventory).toContain("uploadSiteMedia(file, (progress)");
    expect(inventory).toContain('accept="image/jpeg,image/png,image/webp,image/avif"');
    expect(inventory).toContain('dc("roomPhotos")');
    expect(inventory).toContain('dc("dropRoomPhotos")');
    expect(inventory).toContain('role="progressbar"');
    expect(inventory).toContain('dc("photoPosition")');
    expect(inventory).toContain('dc("makeCover")');
    expect(inventory).toContain('dc("photoAlt")');
    expect(inventory).not.toContain('dc("categoryPhotos")');
    expect(detail).toContain("PhysicalRoomsSection");
    expect(migration).toContain("archived = true");
    expect(migration).not.toMatch(/DELETE\s+FROM\s+room_categories/i);
  });
});
