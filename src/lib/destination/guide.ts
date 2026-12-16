import { PLACEHOLDER_IMAGE as placeholder } from "../placeholder-image";
import shaliImage from "@/assets/siwa-shali.webp";
import research from "./research.json";

export const CATEGORIES = ["history", "water", "adventure", "culture"] as const;
export type Category = (typeof CATEGORIES)[number];

// The former hosted-CDN destination photographs were intentionally retired
// with the move to fully independent infrastructure. Every place currently
// shows the same local placeholder; the researched text, sources, and map
// links are unchanged, and new photography can replace the placeholder
// per place later. The retired research photo credits in research.json
// describe the former hosted images, not these placeholders or the local
// illustrative Shali hero, so they are not attached to displayed places.
const PLACE_IDS = [
  "shali",
  "oracle",
  "mawta",
  "umm",
  "salt",
  "cleopatra",
  "fatnas",
  "dunes",
  "dakrour",
  "reserve",
  "bir",
  "museum",
] as const;
export type PlaceId = (typeof PLACE_IDS)[number];

export const SOURCES = research.sources;
export const PLACES = research.places.map((place) => {
  const id = place.id as PlaceId;
  return {
    ...place,
    id,
    category: place.category as Category,
    image: `${placeholder}#${id}`,
    mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.mapQuery)}`,
  };
});
export type GuidePlace = (typeof PLACES)[number];

export function placesIn(category: Category): GuidePlace[] {
  return PLACES.filter((place) => place.category === category);
}

export const HERO = { src: shaliImage };
