import {
  getCountryCallingCode,
  isSupportedCountry,
  parsePhoneNumber,
  type CountryCode,
} from "libphonenumber-js/min";

export function dialCode(country: string): string {
  return country && isSupportedCountry(country) ? `+${getCountryCallingCode(country)}` : "";
}

function supportedCountry(country: string | undefined): CountryCode | undefined {
  if (typeof country !== "string") return undefined;
  const code = country.trim().toUpperCase();
  if (code === "EGYPT") return "EG";
  return code && isSupportedCountry(code) ? (code as CountryCode) : undefined;
}

function parseValid(value: string, country?: CountryCode): string | null {
  try {
    const parsed = parsePhoneNumber(value, country);
    return parsed?.isValid() ? parsed.number : null;
  } catch {
    return null;
  }
}

/**
 * Normalize a supplied phone number to E.164 (`+201207861308`).
 *
 * International input is accepted as `+...`, `00...`, or bare digits that
 * already include the calling code, so pasting a full international number
 * into a field that also shows a dial-code picker never doubles the code.
 * Local input is interpreted in `defaultCountry` when one is known.
 * Empty input stays empty because the booking phone is optional; anything
 * that cannot be read as a real dialable number returns null.
 */
export function normalizePhone(value: string, defaultCountry?: string): string | null {
  const text = value.trim();
  if (!text) return "";
  if (!/^[+()\-.\s\d]+$/.test(text)) return null;
  // A plus sign is only meaningful as the international prefix.
  if (text.slice(1).includes("+")) return null;

  const digits = text.replace(/\D/g, "");
  if (text.startsWith("+")) return parseValid(`+${digits}`);
  if (digits.startsWith("00")) return parseValid(`+${digits.slice(2)}`);

  const country = supportedCountry(defaultCountry);
  if (country) {
    const national = parseValid(text, country);
    if (national) return national;
  }
  // Bare international digits, e.g. a pasted 201207861308 or 442071234567
  // whose calling code differs from the picker's current country.
  return digits.length >= 8 ? parseValid(`+${digits}`) : null;
}

/** Split "+201207861308" (or the legacy "+20 1207861308") into dial country and local number. `hint` breaks ties for shared codes (e.g. +1). */
export function splitPhone(
  value: string,
  hint: string,
  countries: string[],
): { country: string; local: string } {
  const text = value.trim();
  const international = text.startsWith("+")
    ? text
    : /^00[\d\s\-().]+$/.test(text)
      ? `+${text.slice(2).trim()}`
      : null;
  if (!international) return { country: hint, local: text };
  const digits = international.slice(1).replace(/\D/g, "");
  const hintCode = dialCode(hint).slice(1);
  if (hintCode && digits.startsWith(hintCode))
    return { country: hint, local: digits.slice(hintCode.length) };
  for (let len = 4; len >= 1; len--) {
    const code = digits.slice(0, len);
    const match = countries.find((c) => dialCode(c) === `+${code}`);
    if (match) return { country: match, local: digits.slice(code.length) };
  }
  return { country: hint, local: text };
}

export function joinPhone(country: string, local: string): string {
  const text = local.trim();
  if (!text) return "";
  const normalized = normalizePhone(text, country);
  if (normalized) return normalized;
  // Partial or invalid input is preserved in the picker's current country
  // so typing can continue and validation can reject the finished value,
  // instead of silently dropping digits. International partials keep their
  // plus sign for the same reason.
  if (text.startsWith("+") || text.startsWith("00")) return text;
  const number = text.replace(/^0+/, "");
  if (!number) return "";
  const code = dialCode(country);
  return code ? `${code} ${number}` : number;
}

/**
 * Checkout phone validation. Empty stays allowed because phone is optional,
 * but a supplied international number must be a real dialable number. In
 * particular the dial-code picker must not turn a short local fragment such
 * as "123" into an apparently long "+20 123" value that passes a
 * length-only check. A local number with no known country keeps the legacy
 * length acceptance; callers that know the country get exact validation.
 */
export function isValidPhone(value: string, defaultCountry?: string): boolean {
  const text = value.trim();
  if (!text) return true;
  if (!/^[+()\-.\s\d]+$/.test(text) || text.slice(1).includes("+")) return false;
  if (
    text.startsWith("+") ||
    text.replace(/\D/g, "").startsWith("00") ||
    supportedCountry(defaultCountry)
  )
    return normalizePhone(text, defaultCountry) !== null;
  const digits = text.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}
