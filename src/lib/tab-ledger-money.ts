const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const EASTERN_ARABIC_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/**
 * Parse a USD amount typed by staff into minor units.
 * Accepts plain decimals, thousands separators in either common style
 * (1,032.48 and 1.032,48), a decimal comma (1032,48), Arabic-Indic
 * digits, and Arabic decimal/thousands separators. Returns NaN for
 * anything that is not a non-negative amount with at most two decimals.
 */
export function moneyToMinor(value: string): number {
  let normalized = value
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(EASTERN_ARABIC_DIGITS.indexOf(digit)))
    .replace(/٫/g, ".")
    .replace(/٬/g, ",")
    .replace(/[\s\u00a0\u202f]/g, "")
    .replace(/^(?:USD|\$)/i, "")
    .replace(/(?:USD|\$)$/i, "");
  if (!normalized) return Number.NaN;

  const hasDot = normalized.includes(".");
  const hasComma = normalized.includes(",");
  const validThousands = (value: string, separator: string) => {
    const [integer = ""] = value.split(separator === "," ? "." : ",");
    const groups = integer.split(separator);
    return (
      groups.length > 1 &&
      /\d{1,3}/.test(groups[0] ?? "") &&
      groups[0]!.length <= 3 &&
      groups.slice(1).every((group) => /^\d{3}$/.test(group))
    );
  };
  if (hasDot && hasComma) {
    // The last separator is the decimal separator; the other groups thousands.
    if (normalized.lastIndexOf(",") > normalized.lastIndexOf(".")) {
      if (!validThousands(normalized, ".")) return Number.NaN;
      normalized = normalized.replace(/\./g, "").replace(",", ".");
    } else {
      if (!validThousands(normalized, ",")) return Number.NaN;
      normalized = normalized.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = normalized.split(",");
    const isThousands =
      parts.length > 2 || (parts.length === 2 && parts[1]?.length === 3 && parts[0] !== "0");
    if (isThousands && !validThousands(normalized, ",")) return Number.NaN;
    normalized = isThousands ? parts.join("") : normalized.replace(",", ".");
  }

  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return Number.NaN;
  const [whole, fraction = ""] = normalized.split(".");
  const minor = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return Number.isSafeInteger(minor) ? minor : Number.NaN;
}

export function minorToInput(value: number): string {
  return (value / 100).toFixed(2);
}
