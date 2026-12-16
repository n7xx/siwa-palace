import { PLACEHOLDER_IMAGE as placeholder } from "./placeholder-image";
import type { RoomCategory } from "./types";

// The former hosted-CDN reference photographs were intentionally retired
// with the move to fully independent infrastructure. Ten placeholder
// entries preserve the gallery layout and rotation behavior until new
// room photography is added; they are not represented as real rooms.
export const ROOM_REFERENCES = Array.from({ length: 10 }, (_, index) => ({
  url: `${placeholder}#room-reference-${index + 1}`,
  alt: "Room photo placeholder",
}));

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
