import hero from "@/assets/siwa-hero.jpg";
import salt from "@/assets/siwa-salt-lake.jpg";
import kershef from "@/assets/siwa-kershef.jpg";
import palms from "@/assets/siwa-palms.jpg";
import dunes from "@/assets/siwa-dunes.jpg";
import spring from "@/assets/siwa-spring.jpg";
import shali from "@/assets/siwa-shali.jpg";
import dusk from "@/assets/siwa-dusk.jpg";
import type { CopyKey } from "./site-copy";

/**
 * Contextual destination imagery of Siwa Oasis. These are ILLUSTRATIVE and do
 * not depict Siwa Palace — every public use must show the "illustrative" label.
 * Verified property photos come only from owner uploads (Admin → Gallery).
 */
export interface EditorialImage {
  id: string;
  src: string;
  w: number;
  h: number;
  caption: CopyKey;
  kind: "destination";
}

export const DEST = {
  hero: { id: "d-hero", src: hero, w: 1920, h: 1088, caption: "img.hero", kind: "destination" },
  salt: { id: "d-salt", src: salt, w: 1600, h: 1072, caption: "img.salt", kind: "destination" },
  kershef: {
    id: "d-kershef",
    src: kershef,
    w: 1072,
    h: 1600,
    caption: "img.kershef",
    kind: "destination",
  },
  palms: { id: "d-palms", src: palms, w: 1072, h: 1600, caption: "img.palms", kind: "destination" },
  dunes: { id: "d-dunes", src: dunes, w: 1600, h: 1072, caption: "img.dunes", kind: "destination" },
  spring: {
    id: "d-spring",
    src: spring,
    w: 1600,
    h: 1072,
    caption: "img.spring",
    kind: "destination",
  },
  shali: { id: "d-shali", src: shali, w: 1600, h: 1072, caption: "img.shali", kind: "destination" },
  dusk: { id: "d-dusk", src: dusk, w: 1600, h: 1072, caption: "img.dusk", kind: "destination" },
} satisfies Record<string, EditorialImage>;

export const DEST_LIST: EditorialImage[] = Object.values(DEST);
