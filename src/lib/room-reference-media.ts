import room01 from "@/assets/siwa-room-reference-01.webp";
import room01768 from "@/assets/siwa-room-reference-01-768.webp";
import room02 from "@/assets/siwa-room-reference-02.webp";
import room02768 from "@/assets/siwa-room-reference-02-768.webp";
import room03 from "@/assets/siwa-room-reference-03.webp";
import room03768 from "@/assets/siwa-room-reference-03-768.webp";
import room04 from "@/assets/siwa-room-reference-04.webp";
import room04768 from "@/assets/siwa-room-reference-04-768.webp";
import room05 from "@/assets/siwa-room-reference-05.webp";
import room05768 from "@/assets/siwa-room-reference-05-768.webp";
import room06 from "@/assets/siwa-room-reference-06.webp";
import room06768 from "@/assets/siwa-room-reference-06-768.webp";
import room07 from "@/assets/siwa-room-reference-07.webp";
import room07768 from "@/assets/siwa-room-reference-07-768.webp";
import room08 from "@/assets/siwa-room-reference-08.webp";
import room08768 from "@/assets/siwa-room-reference-08-768.webp";
import room09 from "@/assets/siwa-room-reference-09.webp";
import room09768 from "@/assets/siwa-room-reference-09-768.webp";
import room10 from "@/assets/siwa-room-reference-10.webp";
import type { RoomCategory } from "./types";
import type { CopyKey } from "./site-copy";

/**
 * Temporary illustrative room photographs approved by the owner until real
 * Siwa Palace photography is uploaded. They do not depict Siwa Palace and
 * every public use keeps the temporary-photo label. Owner photographs always
 * take precedence in the room, booking and gallery surfaces.
 *
 * Each photograph is used under the Pexels License, resized and converted
 * to WebP. Full source details live in docs/image-licenses.md.
 */
export interface RoomReferencePhoto {
  id: string;
  url: string;
  srcSet: string;
  w: number;
  h: number;
  alt: string;
  /** Site-copy key for the localized alt/caption text. */
  altKey: CopyKey;
  credit: string;
  source: string;
}

const pexelsCredit = (author: string) => `Photo: ${author}, Pexels License, via Pexels`;

export const ROOM_REFERENCES: RoomReferencePhoto[] = [
  {
    id: "room-reference-01",
    url: room01,
    srcSet: `${room01768} 768w, ${room01} 1125w`,
    w: 1125,
    h: 750,
    alt: "Temporary illustrative photo of a double bed with warm bedside lighting, not Siwa Palace",
    altKey: "room.refAlt1",
    credit: pexelsCredit("Faheem Ahamad"),
    source: "https://www.pexels.com/photo/elegant-hotel-room-with-cozy-bedding-40624417/",
  },
  {
    id: "room-reference-02",
    url: room02,
    srcSet: `${room02768} 768w, ${room02} 1124w`,
    w: 1124,
    h: 750,
    alt: "Temporary illustrative photo of a bed and warm bedside lamp, not Siwa Palace",
    altKey: "room.refAlt2",
    credit: pexelsCredit("Curtis Adams"),
    source: "https://www.pexels.com/photo/lamp-by-hotel-room-bed-14715787/",
  },
  {
    id: "room-reference-03",
    url: room03,
    srcSet: `${room03768} 768w, ${room03} 1125w`,
    w: 1125,
    h: 750,
    alt: "Temporary illustrative photo of a twin-bed hotel room, not Siwa Palace",
    altKey: "room.refAlt3",
    credit: pexelsCredit("Engin Akyurt"),
    source: "https://www.pexels.com/photo/a-warm-and-comfortable-place-3688261/",
  },
  {
    id: "room-reference-04",
    url: room04,
    srcSet: `${room04768} 768w, ${room04} 1125w`,
    w: 1125,
    h: 750,
    alt: "Temporary illustrative photo of a double room in morning light, not Siwa Palace",
    altKey: "room.refAlt4",
    credit: pexelsCredit("Eliezer Muller"),
    source: "https://www.pexels.com/photo/cozy-modern-hotel-room-with-morning-light-36162677/",
  },
  {
    id: "room-reference-05",
    url: room05,
    srcSet: `${room05768} 768w, ${room05} 1125w`,
    w: 1125,
    h: 749,
    alt: "Temporary illustrative photo of a textile-lined desert camp bedroom, not Siwa Palace",
    altKey: "room.refAlt5",
    credit: pexelsCredit("Prince Desert Camp"),
    source: "https://www.pexels.com/photo/a-bedroom-with-textile-ceiling-and-wall-9497620/",
  },
  {
    id: "room-reference-06",
    url: room06,
    srcSet: `${room06768} 768w, ${room06} 1124w`,
    w: 1124,
    h: 750,
    alt: "Temporary illustrative photo of a wooden room with a canopy bed, not Siwa Palace",
    altKey: "room.refAlt6",
    credit: pexelsCredit("Quang Nguyen Vinh"),
    source: "https://www.pexels.com/photo/sheer-curtain-over-a-wooden-bed-14025908/",
  },
  {
    id: "room-reference-07",
    url: room07,
    srcSet: `${room07768} 768w, ${room07} 1125w`,
    w: 1125,
    h: 750,
    alt: "Temporary illustrative photo of a warmly lit double bedroom, not Siwa Palace",
    altKey: "room.refAlt7",
    credit: pexelsCredit("Optical Chemist"),
    source: "https://www.pexels.com/photo/cozy-bedroom-interior-with-warm-lighting-36583428/",
  },
  {
    id: "room-reference-08",
    url: room08,
    srcSet: `${room08768} 768w, ${room08} 1124w`,
    w: 1124,
    h: 750,
    alt: "Temporary illustrative photo of a spacious wooden twin room, not Siwa Palace",
    altKey: "room.refAlt8",
    credit: pexelsCredit("Quang Nguyen Vinh"),
    source: "https://www.pexels.com/photo/twin-bedroom-in-hotel-room-14025032/",
  },
  {
    id: "room-reference-09",
    url: room09,
    srcSet: `${room09768} 768w, ${room09} 1125w`,
    w: 1125,
    h: 749,
    alt: "Temporary illustrative photo of a desert camp bedroom seating area, not Siwa Palace",
    altKey: "room.refAlt9",
    credit: pexelsCredit("Prince Desert Camp"),
    source: "https://www.pexels.com/photo/bedroom-interior-in-glamping-tent-9497611/",
  },
  {
    id: "room-reference-10",
    url: room10,
    srcSet: `${room10} 501w`,
    w: 501,
    h: 750,
    alt: "Temporary illustrative photo of twin beds under a woven lamp, not Siwa Palace",
    altKey: "room.refAlt10",
    credit: pexelsCredit("Luis Zambrano"),
    source: "https://www.pexels.com/photo/two-beds-in-bedroom-16436954/",
  },
];

export const ROOM_REFERENCE_CREDITS: string[] = [
  ...new Set(ROOM_REFERENCES.map((photo) => photo.credit)),
];

export function roomReferencePhotos(category: RoomCategory) {
  const offset = category === "single" ? 1 : category === "triple" ? 2 : 0;
  return [...ROOM_REFERENCES.slice(offset), ...ROOM_REFERENCES.slice(0, offset)];
}

export function roomPreferenceCategory(id: string): RoomCategory | undefined {
  if (id === "preference-single") return "single";
  if (id === "preference-double") return "double";
  if (id === "preference-triple") return "triple";
  return undefined;
}
