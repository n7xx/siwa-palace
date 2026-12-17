import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as Flags from "country-flag-icons/react/3x2";
import { COUNTRY_CODES, countryOptions, matchCountry, searchCountries } from "@/lib/countries";

describe("worldwide country suggestions", () => {
  it("offers every ISO country/territory and Kosovo with a rendered flag", () => {
    expect(COUNTRY_CODES).toHaveLength(250);
    expect(new Set(COUNTRY_CODES).size).toBe(250);
    expect(COUNTRY_CODES.filter((code) => !(code in Flags))).toEqual([]);
  });
  it("matches typed partial country names and stable ISO selections", () => {
    const options = countryOptions("en");
    expect(searchCountries("egyp", options).map((country) => country.code)).toEqual(["EG"]);
    expect(matchCountry("Egypt", options)?.code).toBe("EG");
    expect(matchCountry("EG", options)?.code).toBe("EG");
    expect(searchCountries("zzzzzz", options)).toEqual([]);
  });
  it("localizes selected countries and supports Arabic typed suggestions", () => {
    const options = countryOptions("ar");
    expect(matchCountry("EG", options)?.name).toBe("مصر");
    expect(searchCountries("مصر", options).map((country) => country.code)).toEqual(["EG"]);
  });

  it("never imports the Node entry that dynamically requires locale JSON", () => {
    // Regression: bare "i18n-iso-countries" resolves to entry-node.js on
    // the server, which require()s ./langs/<code>.json for every locale.
    // The Nitro bundle cannot trace those files, so staging logged
    // "Cannot find module './langs/br.json'" during checkout.
    const source = readFileSync("src/lib/countries.ts", "utf8");
    expect(source).not.toContain('from "i18n-iso-countries"');
    expect(source).toContain('from "i18n-iso-countries/index"');
  });
});
