import shaliImg from "@/assets/siwa-place-shali.webp";
import shali768 from "@/assets/siwa-place-shali-768.webp";
import oracleImg from "@/assets/siwa-place-oracle.webp";
import oracle768 from "@/assets/siwa-place-oracle-768.webp";
import mawtaImg from "@/assets/siwa-place-mawta-mountain.webp";
import mawta384 from "@/assets/siwa-place-mawta-mountain-384.webp";
import ummImg from "@/assets/siwa-place-umm.webp";
import saltImg from "@/assets/siwa-place-salt.webp";
import salt768 from "@/assets/siwa-place-salt-768.webp";
import cleopatraImg from "@/assets/siwa-place-cleopatra.webp";
import cleopatra768 from "@/assets/siwa-place-cleopatra-768.webp";
import fatnasImg from "@/assets/siwa-place-fatnas.webp";
import fatnas768 from "@/assets/siwa-place-fatnas-768.webp";
import dunesImg from "@/assets/siwa-great-sand-sea-golden-rippled.webp";
import dunes768 from "@/assets/siwa-great-sand-sea-golden-rippled-768.webp";
import dakrourImg from "@/assets/siwa-place-dakrour.webp";
import dakrour768 from "@/assets/siwa-place-dakrour-768.webp";
import reserveImg from "@/assets/siwa-place-reserve.webp";
import reserve768 from "@/assets/siwa-place-reserve-768.webp";
import birImg from "@/assets/siwa-place-bir-wahed.webp";
import bir540 from "@/assets/siwa-place-bir-wahed-540.webp";
import museumImg from "@/assets/siwa-place-museum.webp";

/**
 * Bundled high-resolution landmark photographs.
 *
 * The dashboard gallery slots for several places only carry small
 * renditions (399-480px wide), which look blurred when a phone card
 * renders them at 2-3x device pixel ratio. These local originals are
 * the same owner/heritage photographs at full size, so landmark cards
 * on the home page and the destination guide use them directly.
 */
export type PlaceImage = { src: string; srcSet: string; width: number; height: number };

export type PlaceId =
  | "shali"
  | "oracle"
  | "mawta"
  | "umm"
  | "salt"
  | "cleopatra"
  | "fatnas"
  | "dunes"
  | "dakrour"
  | "reserve"
  | "bir"
  | "museum";

export const PLACE_IMAGES: Record<PlaceId, PlaceImage> = {
  shali: { src: shaliImg, srcSet: `${shali768} 768w, ${shaliImg} 1200w`, width: 1200, height: 900 },
  oracle: {
    src: oracleImg,
    srcSet: `${oracle768} 768w, ${oracleImg} 1200w`,
    width: 1200,
    height: 900,
  },
  mawta: { src: mawtaImg, srcSet: `${mawta384} 384w, ${mawtaImg} 547w`, width: 547, height: 365 },
  umm: { src: ummImg, srcSet: `${ummImg} 710w`, width: 710, height: 532 },
  salt: { src: saltImg, srcSet: `${salt768} 768w, ${saltImg} 1200w`, width: 1200, height: 900 },
  cleopatra: {
    src: cleopatraImg,
    srcSet: `${cleopatra768} 768w, ${cleopatraImg} 1200w`,
    width: 1200,
    height: 900,
  },
  fatnas: {
    src: fatnasImg,
    srcSet: `${fatnas768} 768w, ${fatnasImg} 1200w`,
    width: 1200,
    height: 900,
  },
  dunes: { src: dunesImg, srcSet: `${dunes768} 768w, ${dunesImg} 1400w`, width: 1400, height: 664 },
  dakrour: {
    src: dakrourImg,
    srcSet: `${dakrour768} 768w, ${dakrourImg} 1200w`,
    width: 1200,
    height: 900,
  },
  reserve: {
    src: reserveImg,
    srcSet: `${reserve768} 768w, ${reserveImg} 1200w`,
    width: 1200,
    height: 900,
  },
  bir: { src: birImg, srcSet: `${bir540} 540w, ${birImg} 675w`, width: 675, height: 453 },
  museum: { src: museumImg, srcSet: `${museumImg} 710w`, width: 710, height: 533 },
};
