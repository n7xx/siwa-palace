const KEY = "siwapalace.lookup.";

/** Remembers which email made a booking in this tab so its confirmation can be shown without retyping. */
export function rememberGuestLookup(reference: string, email: string) {
  try {
    sessionStorage.setItem(KEY + reference.toUpperCase(), email.toLowerCase());
  } catch {
    /* storage unavailable */
  }
}
export function recallGuestLookup(reference: string): string | null {
  try {
    return sessionStorage.getItem(KEY + reference.toUpperCase());
  } catch {
    return null;
  }
}
