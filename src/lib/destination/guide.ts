import shali from '@/assets/siwa-guide/shali.jpg.asset.json';
import oracle from '@/assets/siwa-guide/oracle.jpg.asset.json';
import mawta from '@/assets/siwa-guide/mawta.jpg.asset.json';
import umm from '@/assets/siwa-guide/umm.jpg.asset.json';
import salt from '@/assets/siwa-guide/salt.jpg.asset.json';
import cleopatra from '@/assets/siwa-guide/cleopatra.jpg.asset.json';
import fatnas from '@/assets/siwa-guide/fatnas.jpg.asset.json';
import dunes from '@/assets/siwa-guide/dunes.jpg.asset.json';
import dakrour from '@/assets/siwa-guide/dakrour.jpg.asset.json';
import reserve from '@/assets/siwa-guide/reserve.jpg.asset.json';
import bir from '@/assets/siwa-guide/bir.jpg.asset.json';
import museum from '@/assets/siwa-guide/museum.jpg.asset.json';
import research from './research.json';

export const CATEGORIES = ['history', 'water', 'adventure', 'culture'] as const;
export type Category = typeof CATEGORIES[number];
const assets = { shali, oracle, mawta, umm, salt, cleopatra, fatnas, dunes, dakrour, reserve, bir, museum };
export type PlaceId = keyof typeof assets;

export const SOURCES = research.sources;
export const PLACES = research.places.map(place => {
  const id = place.id as PlaceId;
  return {
    ...place,
    id,
    category: place.category as Category,
    image: assets[id].url,
    photo: research.photos[id],
    mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place.mapQuery)}`,
  };
});
export type GuidePlace = typeof PLACES[number];

export function placesIn(category: Category): GuidePlace[] {
  return PLACES.filter(place => place.category === category);
}

export const HERO = { src: shali.url, credit: research.photos.shali };