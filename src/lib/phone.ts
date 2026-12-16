import { getCountryCallingCode, isSupportedCountry } from "libphonenumber-js/min";

export function dialCode(country: string): string {
  return country && isSupportedCountry(country) ? `+${getCountryCallingCode(country)}` : "";
}

/** Split "+20 1207861308" into dial country and local number. `hint` breaks ties for shared codes (e.g. +1). */
export function splitPhone(
  value: string,
  hint: string,
  countries: string[],
): { country: string; local: string } {
  const text = value.trim();
  if (!text.startsWith("+")) return { country: hint, local: text };
  const digits = text.slice(1).replace(/\D/g, "");
  if (hint && dialCode(hint) && digits.startsWith(dialCode(hint).slice(1)))
    return { country: hint, local: text.slice(1 + dialCode(hint).length - 1).trim() };
  for (let len = 4; len >= 1; len--) {
    const code = digits.slice(0, len);
    const match = countries.find((c) => dialCode(c) === `+${code}`);
    if (match)
      return {
        country: match,
        local: text
          .replace(/^\+\s*/, "")
          .slice(code.length)
          .trim(),
      };
  }
  return { country: hint, local: text };
}

export function joinPhone(country: string, local: string): string {
  const number = local.trim().replace(/^0+/, "");
  if (!number) return "";
  const code = dialCode(country);
  return code ? `${code} ${number}` : number;
}
