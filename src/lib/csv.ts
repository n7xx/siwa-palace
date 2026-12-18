/**
 * CSV cell encoding with spreadsheet formula-injection defense.
 * Guest-controlled text (names, notes, references) that starts with a
 * formula trigger (= + - @ | % tab CR, optionally after whitespace) is
 * prefixed with an apostrophe so Excel/Sheets render it as text.
 */
export function csvCell(value: unknown): string {
  const raw = value == null ? "" : String(value);
  const guarded = /^\s*[=+\-@|%\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${guarded.replaceAll('"', '""')}"`;
}

export function toCsv(rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
