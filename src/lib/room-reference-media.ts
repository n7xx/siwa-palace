import type { RoomCategory } from "./types";

/**
 * Room-type preference links (/rooms/preference-single etc.) shown while
 * no saleable category exists. Owner room photographs are the only room
 * imagery on the public site; there is no reference/stock fallback.
 */
export function roomPreferenceCategory(id: string): RoomCategory | undefined {
  if (id === "preference-single") return "single";
  if (id === "preference-double") return "double";
  if (id === "preference-triple") return "triple";
  return undefined;
}
