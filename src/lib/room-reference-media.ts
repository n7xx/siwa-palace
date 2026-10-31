import riad from "@/assets/room-reference-15531322.jpg.asset.json";
import traditional from "@/assets/room-reference-34672582.jpg.asset.json";
import tent from "@/assets/room-reference-30374226.jpg.asset.json";
import lake from "@/assets/room-reference-31111373.jpg.asset.json";
import suite from "@/assets/room-reference-34645131.jpg.asset.json";
import doorway from "@/assets/room-reference-15531115.jpg.asset.json";
import seating from "@/assets/room-reference-34645169.jpg.asset.json";
import courtyard from "@/assets/room-reference-15531325.jpg.asset.json";
import manissa from "@/assets/room-reference-24839180.jpg.asset.json";
import arches from "@/assets/room-reference-18320914.jpg.asset.json";
import type { RoomCategory } from "./types";

// Real reference photography, never represented as Siwa Palace rooms.
// Pexels license: https://www.pexels.com/license/
export const ROOM_REFERENCES = [
  { url: riad.url, alt: "Traditional Moroccan riad bedroom with carved doorway, woven textiles and lanterns", credit: "Moussa Idrissi / Pexels", source: "https://www.pexels.com/photo/15531322/" },
  { url: traditional.url, alt: "Moroccan guest bedroom with patterned textiles, rugs and wooden furnishings", credit: "Moussa Idrissi / Pexels", source: "https://www.pexels.com/photo/34672582/" },
  { url: tent.url, alt: "Berber desert tent bedroom with woven walls, patterned rugs and lanterns", credit: "Moussa Idrissi / Pexels", source: "https://www.pexels.com/photo/30374226/" },
  { url: lake.url, alt: "Guest bedroom overlooking a Moroccan lake with warm bedding and curtains", credit: "Casa Lalla Takerkoust / Pexels", source: "https://www.pexels.com/photo/31111373/" },
  { url: suite.url, alt: "Moroccan hotel bedroom with white linens, red curtains and a wooden floor", credit: "Moussa Idrissi / Pexels", source: "https://www.pexels.com/photo/34645131/" },
  { url: doorway.url, alt: "View through a carved wooden doorway into a Moroccan hotel bedroom", credit: "Moussa Idrissi / Pexels", source: "https://www.pexels.com/photo/15531115/" },
  { url: seating.url, alt: "Traditional guest room seating detail with warm woven cushions", credit: "Moussa Idrissi / Pexels", source: "https://www.pexels.com/photo/34645169/" },
  { url: courtyard.url, alt: "Riad Palais Sebban courtyard with carved plasterwork and geometric tiles", credit: "Moussa Idrissi / Pexels", source: "https://www.pexels.com/photo/15531325/" },
  { url: manissa.url, alt: "Riad Manissa courtyard with warm earthen walls, plants and hanging lantern", credit: "Lea’s gallery / Pexels", source: "https://www.pexels.com/photo/24839180/" },
  { url: arches.url, alt: "Traditional Moroccan courtyard with carved arches, wooden balconies and tilework", credit: "IslandHopper X / Pexels", source: "https://www.pexels.com/photo/18320914/" },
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