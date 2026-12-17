/**
 * Shared Siwa Palace transactional email design.
 *
 * Email clients are not browsers: this deliberately uses table layout and
 * inline styles only, with the site's desert-and-sky identity (earth, rust,
 * terracotta, sky and mist from src/styles.css). No external image, font,
 * script or tracking pixel is required for the message to look complete,
 * so it still renders when images are blocked or Staging is private.
 */

export const EMAIL_BRAND = {
  earth: "#531E0E",
  rust: "#783215",
  terracotta: "#C16630",
  sky: "#5684B0",
  mist: "#C3D1E6",
  paper: "#FBF7EF",
  sand: "#F1E7D7",
  ink: "#3A2115",
  muted: "#7A5B47",
  line: "#E3D3BE",
  white: "#FFFFFF",
} as const;

export const escapeEmailHtml = (value: unknown): string =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

export interface EmailDetail {
  label: string;
  value: string;
  /** Render the value right-to-left (Arabic labels/values). */
  rtl?: boolean;
}

export interface BrandedEmailContent {
  /** Inbox preview text; hidden in the opened message. */
  preheader: string;
  /** Small label above the title, e.g. "Reservation confirmed". */
  eyebrow: string;
  title: string;
  /** Plain-text paragraphs. Escaped before HTML rendering. */
  paragraphs: string[];
  /** Optional Arabic paragraph rendered RTL under the English copy. */
  arabicParagraph?: string;
  details?: EmailDetail[];
  cta?: { label: string; url: string };
  /** Small print under the CTA, e.g. link expiry / ignore-if-unexpected. */
  note?: string;
  senderName?: string;
  siteUrl?: string;
}

const safeSiteUrl = (value?: string): string => {
  if (!value) return "https://siwapalace.com";
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.origin
      : "https://siwapalace.com";
  } catch {
    return "https://siwapalace.com";
  }
};

const safeCtaUrl = (value: string): string | null => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
};

/** Plain-text twin of the branded layout; every HTML mail ships with it. */
export function brandedEmailText(content: BrandedEmailContent): string {
  const senderName = content.senderName?.trim() || "Siwa Palace";
  const siteUrl = safeSiteUrl(content.siteUrl);
  const lines = [
    senderName.toUpperCase(),
    "Siwa Oasis, Egypt",
    "",
    content.title,
    "",
    ...content.paragraphs.flatMap((paragraph) => [paragraph, ""]),
  ];
  if (content.arabicParagraph) lines.push(content.arabicParagraph, "");
  for (const detail of content.details ?? []) {
    if (detail.value) lines.push(`${detail.label}: ${detail.value}`);
  }
  if (content.details?.some((detail) => detail.value)) lines.push("");
  const ctaUrl = content.cta ? safeCtaUrl(content.cta.url) : null;
  if (content.cta && ctaUrl) lines.push(`${content.cta.label}: ${ctaUrl}`, "");
  if (content.note) lines.push(content.note, "");
  lines.push("—", `${senderName} · Siwa Oasis, Egypt`, siteUrl);
  return lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function renderBrandedEmail(content: BrandedEmailContent): { html: string; text: string } {
  const b = EMAIL_BRAND;
  const senderName = content.senderName?.trim() || "Siwa Palace";
  const siteUrl = safeSiteUrl(content.siteUrl);
  const ctaUrl = content.cta ? safeCtaUrl(content.cta.url) : null;
  const details = (content.details ?? []).filter((detail) => detail.value);
  const paragraphs = content.paragraphs
    .filter(Boolean)
    .map(
      (paragraph) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:${b.ink}">${escapeEmailHtml(paragraph)}</p>`,
    )
    .join("");
  const arabic = content.arabicParagraph
    ? `<p dir="rtl" lang="ar" style="margin:0 0 20px;padding:14px 16px;background:${b.paper};border-right:3px solid ${b.terracotta};border-radius:6px;font-size:15px;line-height:1.8;color:${b.ink};text-align:right">${escapeEmailHtml(content.arabicParagraph)}</p>`
    : "";
  const detailRows = details
    .map(
      (detail, index) => `<tr>
        <td style="padding:11px 16px;${index ? `border-top:1px solid ${b.line};` : ""}font-size:12px;line-height:1.45;letter-spacing:.08em;text-transform:uppercase;color:${b.muted};vertical-align:top;width:42%">${escapeEmailHtml(detail.label)}</td>
        <td ${detail.rtl ? 'dir="rtl" lang="ar"' : ""} style="padding:11px 16px;${index ? `border-top:1px solid ${b.line};` : ""}font-size:15px;line-height:1.5;font-weight:700;color:${b.earth};vertical-align:top;word-break:break-word">${escapeEmailHtml(detail.value)}</td>
      </tr>`,
    )
    .join("");
  const detailsTable = details.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 24px;background:${b.paper};border:1px solid ${b.line};border-radius:10px;border-collapse:separate;overflow:hidden">${detailRows}</table>`
    : "";
  const cta =
    content.cta && ctaUrl
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:2px 0 18px"><tr><td style="border-radius:999px;background:${b.rust}">
          <a href="${escapeEmailHtml(ctaUrl)}" style="display:inline-block;padding:14px 28px;font-size:15px;font-weight:700;line-height:1;color:${b.white};text-decoration:none;border-radius:999px">${escapeEmailHtml(content.cta.label)} &nbsp;→</a>
        </td></tr></table>`
      : "";
  const note = content.note
    ? `<p style="margin:0;font-size:13px;line-height:1.65;color:${b.muted}">${escapeEmailHtml(content.note)}</p>`
    : "";

  const html = `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeEmailHtml(content.title)} · ${escapeEmailHtml(senderName)}</title>
<style>
  @media only screen and (max-width:680px){
    .siwa-shell{padding:0!important}
    .siwa-card{border-radius:0!important;border-left:0!important;border-right:0!important}
    .siwa-pad{padding-left:22px!important;padding-right:22px!important}
    .siwa-title{font-size:30px!important}
  }
</style>
</head>
<body style="margin:0;padding:0;background:${b.sand};font-family:Jost,'Segoe UI',Arial,Helvetica,sans-serif;color:${b.ink}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeEmailHtml(content.preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${b.sand}">
<tr><td class="siwa-shell" align="center" style="padding:32px 16px">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" class="siwa-card" style="width:100%;max-width:640px;background:${b.white};border:1px solid ${b.line};border-radius:18px;overflow:hidden">
  <tr><td style="height:6px;background:${b.sky};font-size:0;line-height:0">&nbsp;</td></tr>
  <tr>
    <td class="siwa-pad" style="padding:30px 40px 26px;background:${b.earth};color:${b.white}">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="vertical-align:middle">
          <div style="font-family:'Cormorant Garamond',Georgia,'Times New Roman',serif;font-size:34px;line-height:1.05;font-weight:600;letter-spacing:.02em">${escapeEmailHtml(senderName)}</div>
          <div style="margin-top:7px;font-size:11px;line-height:1.5;letter-spacing:.24em;text-transform:uppercase;color:${b.mist}">Siwa Oasis · Egypt</div>
        </td>
        <td align="right" style="vertical-align:middle;font-size:22px;letter-spacing:.35em;color:${b.terracotta}">◆◆◆</td>
      </tr></table>
    </td>
  </tr>
  <tr>
    <td class="siwa-pad" style="padding:36px 40px 34px">
      <div style="margin:0 0 12px;font-size:11px;font-weight:700;line-height:1.5;letter-spacing:.22em;text-transform:uppercase;color:${b.terracotta}">${escapeEmailHtml(content.eyebrow)}</div>
      <h1 class="siwa-title" style="margin:0 0 20px;font-family:'Cormorant Garamond',Georgia,'Times New Roman',serif;font-size:38px;line-height:1.12;font-weight:600;color:${b.earth}">${escapeEmailHtml(content.title)}</h1>
      ${paragraphs}
      ${arabic}
      ${detailsTable}
      ${cta}
      ${note}
    </td>
  </tr>
  <tr>
    <td class="siwa-pad" style="padding:24px 40px 30px;background:${b.paper};border-top:1px solid ${b.line}">
      <div style="font-family:'Cormorant Garamond',Georgia,serif;font-size:21px;font-weight:600;color:${b.earth}">${escapeEmailHtml(senderName)}</div>
      <p style="margin:6px 0 0;font-size:13px;line-height:1.65;color:${b.muted}">Salt lakes, palm groves and kershef walls in the heart of Siwa Oasis.<br>
      <a href="${escapeEmailHtml(siteUrl)}" style="color:${b.sky};font-weight:700;text-decoration:none">${escapeEmailHtml(siteUrl.replace(/^https?:\/\//, ""))}</a>
      &nbsp;·&nbsp; <span dir="rtl" lang="ar">قصر سيوة، واحة سيوة، مصر</span></p>
    </td>
  </tr>
</table>
<p style="margin:18px 0 0;font-size:11px;line-height:1.6;color:${b.muted}">Transactional email from ${escapeEmailHtml(senderName)}. Please keep it for your records.</p>
</td></tr>
</table>
</body>
</html>`;
  return { html, text: brandedEmailText(content) };
}
