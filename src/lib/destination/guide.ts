import research from "./research.json";

export const CATEGORIES = ["history", "water", "adventure", "culture"] as const;
export type Category = (typeof CATEGORIES)[number];

// Landmark photography comes only from owner-curated gallery slots
// (destination-<place-id>, resolved in the destination route). Places
// without an owner photograph render a neutral placeholder; no bundled
// illustrative landmark stock ships with the guide.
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
    mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.mapQuery)}`,
  };
});
export type GuidePlace = (typeof PLACES)[number];

export function placesIn(category: Category): GuidePlace[] {
  return PLACES.filter((place) => place.category === category);
}
