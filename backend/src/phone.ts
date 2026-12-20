/**
 * Server-side phone validation and E.164 normalization for booking guest
 * details.
 *
 * Phone is optional, so empty is allowed. A supplied number must contain
 * enough digits to be dialable: international numbers carry a country code
 * plus a national number, and local numbers need at least seven digits.
 * This rejects fragments such as "123" and "+20 123" even if a client-side
 * dial-code picker made the fragment look longer.
 *
 * The backend deliberately stays more permissive than the checkout's
 * libphonenumber check: staff record numbers exactly as OTA and messaging
 * channels supply them, and a format-valid number must not be refused
 * because its national pattern is unassigned. Normalization therefore
 * canonicalizes the format to E.164 (`+201207861308`) without inventing a
 * stricter validity rule.
 */

function isEgypt(country: string | undefined): boolean {
  if (typeof country !== "string") return false;
  const code = country.trim().toUpperCase();
  return code === "EG" || code === "EGYPT";
}

function e164(digits: string): string | null {
  // E.164 country codes never start with zero, and the shortest real
  // international numbers still have a national part beyond the code.
  return digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0") ? `+${digits}` : null;
}

/**
 * Normalize a booking phone for storage.
 *
 * Accepts `+20 120 786 1308`, `00201207861308`, bare calling-code digits
 * for Egypt (`201207861308`), and Egyptian local numbers (`01207861308`,
 * with or without an explicit EG guest country, matching the checkout
 * picker's Egypt default). Other local numbers keep their digits when the
 * guest country has no known calling code here, rather than guessing a
 * country and corrupting the number. Returns "" for empty and null for a
 * supplied value that is not dialable.
 */
export function normalizePhone(value: string, country?: string): string | null {
  const text = value.trim();
  if (!text) return "";
  if (!/^[+()\-.\s\d]+$/.test(text)) return null;
  // A plus sign is only meaningful as the international prefix.
  if (text.slice(1).includes("+")) return null;

  const digits = text.replace(/\D/g, "");
  if (text.startsWith("+")) return e164(digits);
  if (digits.startsWith("00")) return e164(digits.slice(2));
  if (digits.length < 7 || digits.length > 15) return null;

  if (isEgypt(country)) {
    // Trunk-zero local (01207861308, 02...), bare national (1207861308),
    // or bare international (201207861308) all land on the same E.164.
    if (digits.startsWith("0")) return e164(`20${digits.slice(1)}`);
    if (digits.startsWith("20") && digits.length > 10) return e164(digits);
    return e164(`20${digits}`);
  }
  if (typeof country !== "string" || !country.trim()) {
    // No guest country: only the unambiguous Egyptian shapes are read as
    // Egyptian, matching the website picker's default. A foreign local
    // number is preserved digit-only instead of being misattributed.
    if (/^01[0125]\d{8}$/.test(digits)) return e164(`20${digits.slice(1)}`);
    if (/^20\d{10}$/.test(digits)) return e164(digits);
  }
  return digits;
}

export function isValidPhone(value: string, country?: string): boolean {
  return normalizePhone(value, country) !== null;
}
