/**
 * Checkout idempotency key that survives a page reload for the same stay.
 * A fresh UUID per mount meant reload-then-resubmit created a second
 * reservation for one intent; keying sessionStorage by the stay
 * fingerprint makes the backend replay the original instead. Cleared on
 * success so a genuinely new booking of the same stay gets a fresh key.
 */
const PREFIX = "siwapalace.checkout-request.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function checkoutRequestId(
  fingerprint: string,
  storage: Pick<Storage, "getItem" | "setItem"> | null = typeof sessionStorage !== "undefined"
    ? sessionStorage
    : null,
  mint: () => string = () => crypto.randomUUID(),
): string {
  const key = PREFIX + fingerprint;
  try {
    const existing = storage?.getItem(key);
    if (existing && UUID.test(existing)) return existing;
    const created = mint();
    storage?.setItem(key, created);
    return created;
  } catch {
    return mint();
  }
}

export function clearCheckoutRequestId(
  fingerprint: string,
  storage: Pick<Storage, "removeItem"> | null = typeof sessionStorage !== "undefined"
    ? sessionStorage
    : null,
): void {
  try {
    storage?.removeItem(PREFIX + fingerprint);
  } catch {
    // Storage unavailable: the key simply stays for the session.
  }
}

export function stayFingerprint(parts: {
  categoryId?: string;
  ratePlanId?: string;
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  rooms?: number;
}): string {
  return [
    parts.categoryId ?? "",
    parts.ratePlanId ?? "",
    parts.checkIn ?? "",
    parts.checkOut ?? "",
    parts.adults ?? "",
    parts.children ?? "",
    parts.rooms ?? "",
  ].join("|");
}
