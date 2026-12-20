export type ExportCell = string | number | boolean | null | undefined;
export interface ExportSheet {
  name: string;
  columns: string[];
  rows: ExportCell[][];
}
export interface ExportRange {
  from: string;
  to: string;
}

const xml = (value: unknown) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

const html = (value: unknown) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function safeText(value: ExportCell): string {
  const raw = value == null ? "" : String(value);
  return /^\s*[=+@|%\t\r]/.test(raw) || /^\s*-(?![0-9])/.test(raw) ? `'${raw}` : raw;
}

function columnName(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sheetName(name: string, used: Set<string>): string {
  const base = (name.replace(/[\\/?*[\]:]/g, " ").trim() || "Sheet").slice(0, 31);
  let candidate = base;
  let i = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = ` ${i++}`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function cellXml(value: ExportCell, row: number, col: number, header = false): string {
  const ref = `${columnName(col)}${row}`;
  const style = header ? ' s="1"' : "";
  if (typeof value === "number" && Number.isFinite(value))
    return `<c r="${ref}"${style}><v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${ref}" t="b"${style}><v>${value ? 1 : 0}</v></c>`;
  const text = safeText(value);
  return text
    ? `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(text)}</t></is></c>`
    : `<c r="${ref}"${style}/>`;
}

function sheetXml(sheet: ExportSheet): string {
  const allRows = [sheet.columns, ...sheet.rows];
  const widths = sheet.columns.map((column, col) => {
    const longest = allRows.reduce(
      (max, row) => Math.max(max, String(row[col] ?? "").length),
      column.length,
    );
    return Math.min(48, Math.max(12, longest + 2));
  });
  const rows = allRows
    .map(
      (row, r) =>
        `<row r="${r + 1}">${sheet.columns.map((_, c) => cellXml(row[c], r + 1, c, r === 0)).join("")}</row>`,
    )
    .join("");
  const last = `${columnName(Math.max(0, sheet.columns.length - 1))}${Math.max(1, allRows.length)}`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" rightToLeft="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${rows}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStored(files: { name: string; content: string }[]): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.content);
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, 0, true);
    local.setUint16(12, 0x21, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(local.buffer), name, data);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, 0, true);
    cd.setUint16(14, 0x21, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, data.length, true);
    cd.setUint32(24, data.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, chunk) => sum + chunk.length, 0));
  let pos = 0;
  for (const chunk of all) {
    out.set(chunk, pos);
    pos += chunk.length;
  }
  return out;
}

/** Dependency-free .xlsx workbook (stored ZIP + SpreadsheetML). */
export function createXlsx(sheets: ExportSheet[]): Uint8Array {
  const used = new Set<string>();
  const normalized = (sheets.length ? sheets : [{ name: "Sheet", columns: [], rows: [] }]).map(
    (sheet) => ({ ...sheet, name: sheetName(sheet.name, used) }),
  );
  const workbookSheets = normalized
    .map((sheet, i) => `<sheet name="${xml(sheet.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
    .join("");
  const rels = normalized
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join("");
  const overrides = normalized
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("");
  return zipStored([
    {
      name: "[Content_Types].xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${overrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookView rightToLeft="1"/><sheets>${workbookSheets}</sheets></workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}<Relationship Id="rId${normalized.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      name: "xl/styles.xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3B2416"/><bgColor rgb="FF3B2416"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`,
    },
    ...normalized.map((sheet, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      content: sheetXml(sheet),
    })),
  ]);
}

export function printReportHtml(
  title: string,
  sheets: ExportSheet[],
  lang: string,
  range?: ExportRange,
): string {
  const rtl = lang === "ar";
  const generated = new Intl.DateTimeFormat(rtl ? "ar-EG" : "en-GB", {
    dateStyle: "full",
    timeStyle: "medium",
    timeZone: "Africa/Cairo",
  }).format(new Date());
  const rangeText =
    range?.from || range?.to
      ? `<p>${rtl ? "الفترة" : "Period"}: ${html(range.from || "…")} — ${html(range.to || "…")}</p>`
      : "";
  const sections = sheets
    .map(
      (sheet) =>
        `<section><h2>${html(sheet.name)}</h2><table><thead><tr>${sheet.columns
          .map((column) => `<th>${html(column)}</th>`)
          .join("")}</tr></thead><tbody>${sheet.rows
          .map(
            (row) =>
              `<tr>${sheet.columns.map((_, i) => `<td>${html(row[i] ?? "")}</td>`).join("")}</tr>`,
          )
          .join("")}</tbody></table></section>`,
    )
    .join("");
  return `<!doctype html><html lang="${html(lang)}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><title>${html(title)}</title><style>
@page{size:A4 landscape;margin:12mm}body{font-family:Arial,Tahoma,sans-serif;color:#24160f;margin:0}h1{font-size:22px;margin:0 0 6px}h2{font-size:16px;margin:22px 0 8px}p{color:#5c4a3d;margin:3px 0}table{width:100%;border-collapse:collapse;font-size:10.5px}th{background:#3b2416;color:#fff;text-align:start}th,td{border:1px solid #d8c8bd;padding:5px 6px;vertical-align:top;word-break:break-word}tbody tr:nth-child(even){background:#faf3ee}thead{display:table-header-group}tr{break-inside:avoid}</style></head><body><h1>${html(title)}</h1><p>Siwa Palace · ${html(generated)} (${rtl ? "بتوقيت القاهرة" : "Africa/Cairo"})</p>${rangeText}${sections}</body></html>`;
}

export function downloadXlsx(filename: string, sheets: ExportSheet[]) {
  const bytes = createXlsx(sheets);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename.endsWith(".xlsx") ? filename : `${filename}.xlsx`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function printPdfReport(
  title: string,
  sheets: ExportSheet[],
  lang: string,
  range?: ExportRange,
) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;inset:0;width:0;height:0;border:0;visibility:hidden";
  iframe.srcdoc = printReportHtml(title, sheets, lang, range);
  iframe.onload = () => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    window.setTimeout(() => iframe.remove(), 60_000);
  };
  document.body.appendChild(iframe);
}

export function inExportRange(value: string | null | undefined, range: ExportRange): boolean {
  if (!range.from && !range.to) return true;
  if (!value) return false;
  const day = value.slice(0, 10);
  return (!range.from || day >= range.from) && (!range.to || day <= range.to);
}
