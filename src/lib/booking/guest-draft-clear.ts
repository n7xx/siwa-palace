// Draft clearing is used by the root auth provider on identity changes.
// Keep it schema-free so zod stays out of the initial public bundle.
export const GUEST_DRAFT_PREFIX = "siwapalace.guest-draft.";

export function clearGuestDrafts() {
  try {
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith(GUEST_DRAFT_PREFIX))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    /* Storage may be unavailable. */
  }
}
