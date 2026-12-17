// Import the browser entry explicitly. The package's Node entry
// (entry-node.js) dynamically requires every langs/*.json file, which the
// Nitro server bundle cannot trace into .output; that produced runtime
// "Cannot find module './langs/br.json'" errors on staging. We only need
// the alpha-2 code list here, and country names come from
// Intl.DisplayNames below, so no locale JSON is needed at all.
import countries from "i18n-iso-countries/index";

export const COUNTRY_CODES = [
  ...new Set([...Object.keys(countries.getAlpha2Codes()), "XK"]),
].sort();
export interface CountryOption {
  code: string;
  name: string;
  english: string;
}

export function countryOptions(locale: string): CountryOption[] {
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const english = new Intl.DisplayNames(["en"], { type: "region" });
  return COUNTRY_CODES.map((code) => ({
    code,
    name: names.of(code) ?? code,
    english: english.of(code) ?? code,
  })).sort((a, b) => a.name.localeCompare(b.name, locale));
}
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLocaleLowerCase();
export function matchCountry(value: string, options: CountryOption[]): CountryOption | undefined {
  const text = normalize(value);
  return options.find((option) =>
    [option.code, option.name, option.english].some((name) => normalize(name) === text),
  );
}
export function searchCountries(value: string, options: CountryOption[]): CountryOption[] {
  const text = normalize(value);
  return options.filter((option) =>
    [option.code, option.name, option.english].some((name) => normalize(name).includes(text)),
  );
}
