import hero from "@/assets/siwa-hero.webp";
import hero768 from "@/assets/siwa-hero-768.webp";
import hero1200 from "@/assets/siwa-hero-1200.webp";
import salt from "@/assets/siwa-salt-lake.webp";
import salt640 from "@/assets/siwa-salt-lake-640.webp";
import kershef from "@/assets/siwa-kershef.webp";
import kershef540 from "@/assets/siwa-kershef-540.webp";
import kershef720 from "@/assets/siwa-kershef-720.webp";
import palms from "@/assets/siwa-palms.webp";
import palms540 from "@/assets/siwa-palms-540.webp";
import palms720 from "@/assets/siwa-palms-720.webp";
import dunes from "@/assets/siwa-dunes.webp";
import dunes768 from "@/assets/siwa-dunes-768.webp";
import spring from "@/assets/siwa-spring.webp";
import spring768 from "@/assets/siwa-spring-768.webp";
import shali from "@/assets/siwa-shali.webp";
import shali768 from "@/assets/siwa-shali-768.webp";
import dusk from "@/assets/siwa-dusk.webp";
import dusk768 from "@/assets/siwa-dusk-768.webp";
import type { CopyKey } from "./site-copy";

/**
 * Contextual destination imagery of Siwa Oasis. These are ILLUSTRATIVE and do
 * not depict Siwa Palace — every public use must show the "illustrative" label.
 * Verified property photos come only from owner uploads (Admin → Gallery).
 *
 * Every photograph below is a freely licensed Wikimedia Commons image,
 * resized, cropped and converted to WebP for this site. Full source,
 * author and licence details live in docs/image-licenses.md and the
 * short credits are rendered in the public footer.
 */
export interface EditorialImage {
  id: string;
  src: string;
  srcSet: string;
  w: number;
  h: number;
  caption: CopyKey;
  kind: "destination";
  credit: string;
}

const WALA = "Photo: ولاء, public domain, via Wikimedia Commons";
const ARGENBERG = "Photo: Vyacheslav Argenberg, CC BY 4.0, via Wikimedia Commons";
const KHALED = "Photo: Khaled E. Ahmed, CC BY-SA 4.0, via Wikimedia Commons";
const UNGER = "Photo: Roland Unger, CC BY-SA 3.0, via Wikimedia Commons";

export const DEST = {
  hero: {
    id: "d-hero",
    src: hero,
    srcSet: `${hero768} 768w, ${hero1200} 1200w, ${hero} 1600w`,
    w: 1600,
    h: 900,
    caption: "img.hero",
    kind: "destination",
    credit: WALA,
  },
  salt: {
    id: "d-salt",
    src: salt,
    srcSet: `${salt640} 640w, ${salt} 1200w`,
    w: 1200,
    h: 800,
    caption: "img.salt",
    kind: "destination",
    credit: ARGENBERG,
  },
  kershef: {
    id: "d-kershef",
    src: kershef,
    srcSet: `${kershef540} 540w, ${kershef720} 720w, ${kershef} 900w`,
    w: 900,
    h: 1200,
    caption: "img.kershef",
    kind: "destination",
    credit: WALA,
  },
  palms: {
    id: "d-palms",
    src: palms,
    srcSet: `${palms540} 540w, ${palms720} 720w, ${palms} 900w`,
    w: 900,
    h: 1200,
    caption: "img.palms",
    kind: "destination",
    credit: KHALED,
  },
  dunes: {
    id: "d-dunes",
    src: dunes,
    srcSet: `${dunes768} 768w, ${dunes} 1400w`,
    w: 1400,
    h: 933,
    caption: "img.dunes",
    kind: "destination",
    credit: UNGER,
  },
  spring: {
    id: "d-spring",
    src: spring,
    srcSet: `${spring768} 768w, ${spring} 1200w`,
    w: 1200,
    h: 675,
    caption: "img.spring",
    kind: "destination",
    credit: KHALED,
  },
  shali: {
    id: "d-shali",
    src: shali,
    srcSet: `${shali768} 768w, ${shali} 1400w`,
    w: 1400,
    h: 933,
    caption: "img.shali",
    kind: "destination",
    credit: WALA,
  },
  dusk: {
    id: "d-dusk",
    src: dusk,
    srcSet: `${dusk768} 768w, ${dusk} 1400w`,
    w: 1400,
    h: 933,
    caption: "img.dusk",
    kind: "destination",
    credit: WALA,
  },
} satisfies Record<string, EditorialImage>;

export const DEST_LIST: EditorialImage[] = Object.values(DEST);

/** Unique short credits for the public footer. */
export const EDITORIAL_CREDITS: string[] = [...new Set(DEST_LIST.map((image) => image.credit))];
