/**
 * Server-side phone validation for booking guest details.
 *
 * Phone is optional, so empty is allowed. A supplied number must contain
 * enough digits to be dialable: international numbers carry a country code
 * plus a national number, and local numbers need at least seven digits.
 * This rejects fragments such as "123" and "+20 123" even if a client-side
 * dial-code picker made the fragment look longer.
 */
export function isValidPhone(value: string): boolean {
  const text = value.trim();
  if (!text) return true;
  if (!/^[+()\-. \d]+$/.test(text)) return false;
  const digits = text.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return false;
  if (text.startsWith("+")) {
    // E.164 country codes never start with zero, and the shortest real
    // international numbers still have a national part beyond the code.
    return !digits.startsWith("0") && digits.length >= 8;
  }
  return true;
}
