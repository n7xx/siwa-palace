import { PLACEHOLDER_IMAGE as placeholder } from "../placeholder-image";
import shaliImage from "@/assets/siwa-shali.webp";
import placeShali from "@/assets/siwa-place-shali.webp";
import placeShali768 from "@/assets/siwa-place-shali-768.webp";
import placeOracle from "@/assets/siwa-place-oracle.webp";
import placeOracle768 from "@/assets/siwa-place-oracle-768.webp";
import placeSalt from "@/assets/siwa-place-salt.webp";
import placeSalt768 from "@/assets/siwa-place-salt-768.webp";
import placeDunes from "@/assets/siwa-place-dunes.webp";
import placeDunes768 from "@/assets/siwa-place-dunes-768.webp";
import research from "./research.json";

export const CATEGORIES = ["history", "water", "adventure", "culture"] as const;
export type Category = (typeof CATEGORIES)[number];

// The former hosted-CDN destination photographs were intentionally retired
// with the move to fully independent infrastructure. Places without a
// verified local photograph show the same local placeholder; the researched
// text, sources, and map links are unchanged. Verified freely licensed
// Wikimedia Commons photographs (resized, cropped, converted to WebP;
// full details in docs/image-licenses.md) replace the placeholder per
// place below, each carrying its short credit for display.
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

const PLACE_PHOTOS: Partial<Record<PlaceId, { image: string; srcSet: string; credit: string }>> = {
  shali: {
    image: placeShali,
    srcSet: `${placeShali768} 768w, ${placeShali} 1200w`,
    credit: "Photo: Michael Hermann, CC BY-SA 4.0, via Wikimedia Commons",
  },
  oracle: {
    image: placeOracle,
    srcSet: `${placeOracle768} 768w, ${placeOracle} 1200w`,
    credit: "Photo: Vyacheslav Argenberg, CC BY 4.0, via Wikimedia Commons",
  },
  salt: {
    image: placeSalt,
    srcSet: `${placeSalt768} 768w, ${placeSalt} 1200w`,
    credit: "Photo: ولاء, public domain, via Wikimedia Commons",
  },
  dunes: {
    image: placeDunes,
    srcSet: `${placeDunes768} 768w, ${placeDunes} 1200w`,
    credit: "Photo: ولاء, public domain, via Wikimedia Commons",
  },
};

export const SOURCES = research.sources;
export const PLACES = research.places.map((place) => {
  const id = place.id as PlaceId;
  const photo = PLACE_PHOTOS[id];
  return {
    ...place,
    id,
    category: place.category as Category,
    image: photo?.image ?? `${placeholder}#${id}`,
    srcSet: photo?.srcSet,
    credit: photo?.credit,
    mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.mapQuery)}`,
  };
});
export type GuidePlace = (typeof PLACES)[number];

export function placesIn(category: Category): GuidePlace[] {
  return PLACES.filter((place) => place.category === category);
}

export const HERO = { src: shaliImage };
