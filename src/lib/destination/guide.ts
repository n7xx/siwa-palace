import { PLACEHOLDER_IMAGE as placeholder } from "../placeholder-image";
import shaliImage from "@/assets/siwa-shali.webp";
import shaliImage768 from "@/assets/siwa-shali-768.webp";
import placeShali from "@/assets/siwa-place-shali.webp";
import placeShali768 from "@/assets/siwa-place-shali-768.webp";
import placeOracle from "@/assets/siwa-place-oracle.webp";
import placeOracle768 from "@/assets/siwa-place-oracle-768.webp";
import placeSalt from "@/assets/siwa-place-salt.webp";
import placeSalt768 from "@/assets/siwa-place-salt-768.webp";
import placeDunes from "@/assets/siwa-place-dunes.webp";
import placeDunes768 from "@/assets/siwa-place-dunes-768.webp";
import placeMawta from "@/assets/siwa-place-mawta.webp";
import placeMawta768 from "@/assets/siwa-place-mawta-768.webp";
import placeUmm from "@/assets/siwa-place-umm.webp";
import placeCleopatra from "@/assets/siwa-place-cleopatra.webp";
import placeCleopatra768 from "@/assets/siwa-place-cleopatra-768.webp";
import placeFatnas from "@/assets/siwa-place-fatnas.webp";
import placeFatnas768 from "@/assets/siwa-place-fatnas-768.webp";
import placeDakrour from "@/assets/siwa-place-dakrour.webp";
import placeDakrour768 from "@/assets/siwa-place-dakrour-768.webp";
import placeBir from "@/assets/siwa-place-bir.webp";
import placeBir768 from "@/assets/siwa-place-bir-768.webp";
import placeReserve from "@/assets/siwa-place-reserve.webp";
import placeReserve768 from "@/assets/siwa-place-reserve-768.webp";
import placeMuseum from "@/assets/siwa-place-museum.webp";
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
  mawta: {
    image: placeMawta,
    srcSet: `${placeMawta768} 768w, ${placeMawta} 1029w`,
    credit: "Photo: Kevin Gabbert, public domain, via Wikimedia Commons",
  },
  umm: {
    image: placeUmm,
    srcSet: `${placeUmm} 710w`,
    credit: "Photo: Roland Unger, CC BY-SA 3.0, via Wikimedia Commons",
  },
  cleopatra: {
    image: placeCleopatra,
    srcSet: `${placeCleopatra768} 768w, ${placeCleopatra} 1200w`,
    credit: "Photo: Sara Nabih, CC BY-SA 4.0, via Wikimedia Commons",
  },
  fatnas: {
    image: placeFatnas,
    srcSet: `${placeFatnas768} 768w, ${placeFatnas} 1200w`,
    credit: "Photo: ولاء, public domain, via Wikimedia Commons",
  },
  dakrour: {
    image: placeDakrour,
    srcSet: `${placeDakrour768} 768w, ${placeDakrour} 1200w`,
    credit: "Photo: Mohamed hamdy sharawy, CC BY-SA 4.0, via Wikimedia Commons",
  },
  bir: {
    image: placeBir,
    srcSet: `${placeBir768} 768w, ${placeBir} 1200w`,
    credit: "Photo: Michael Hermann, CC BY-SA 4.0, via Wikimedia Commons",
  },
  reserve: {
    image: placeReserve,
    srcSet: `${placeReserve768} 768w, ${placeReserve} 1200w`,
    credit: "Photo: Roland Unger, CC BY-SA 3.0, via Wikimedia Commons",
  },
  museum: {
    image: placeMuseum,
    srcSet: `${placeMuseum} 710w`,
    credit: "Photo: Roland Unger, CC BY-SA 3.0, via Wikimedia Commons",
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

// Responsive hero: without srcSet every phone downloads the full
// 1400w file (about 170 kB) as the LCP image instead of the 768w
// variant (about 50 kB) the other interior heroes already serve.
export const HERO = {
  src: shaliImage,
  srcSet: `${shaliImage768} 768w, ${shaliImage} 1400w`,
};
