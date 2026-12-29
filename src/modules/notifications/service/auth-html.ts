import { escapeHtml } from "@/platform/html";

/** The one value an auth email carries: a link with its button, or a code. */
export type AuthHighlight =
  { kind: "link"; url: string; button: string; fallback: string } | { kind: "code"; code: string };

// Mail programs read no stylesheet or variables, so the brand's light colours
// (docs/DESIGN-SYSTEM.md, section 2.1) are written out inline here.
const BLUE = "#1f4fb8";
const INK = "#16181b";
const MUTED = "#53575e";
const PAGE = "#ececea";
const FONT = "font-family:Inter,Arial,Helvetica,sans-serif";

const paragraph = (html: string, style = `color:${INK};font-size:15px;line-height:23px`) =>
  `<p style="margin:0 0 16px;${style};${FONT}">${html}</p>`;

function highlightHtml(highlight: AuthHighlight): string {
  if (highlight.kind === "code") {
    return paragraph(
      escapeHtml(highlight.code),
      `color:${INK};font-size:32px;line-height:40px;font-weight:700;letter-spacing:6px`,
    );
  }
  const url = escapeHtml(highlight.url);
  // Only a web address becomes clickable; anything else stays text.
  if (!/^https?:\/\//i.test(highlight.url)) return paragraph(url);
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr>`,
    `<td bgcolor="${BLUE}" style="border-radius:8px">`,
    `<a href="${url}" style="display:inline-block;padding:12px 24px;color:#ffffff;font-size:15px;line-height:20px;font-weight:600;text-decoration:none;${FONT}">${escapeHtml(highlight.button)}</a>`,
    `</td></tr></table>`,
    paragraph(
      `${escapeHtml(highlight.fallback)}<br><a href="${url}" style="color:${BLUE};word-break:break-all">${url}</a>`,
      `color:${MUTED};font-size:13px;line-height:19px`,
    ),
  ].join("");
}

/**
 * The HTML part of an auth email, next to its plain text. Every value is
 * escaped; there are no pictures, scripts or outside addresses but the link.
 */
export function authEmailHtml(input: {
  locale: string;
  subject: string;
  /** The email's paragraphs; the one that is the link or the code becomes the highlight. */
  paragraphs: readonly string[];
  highlight: AuthHighlight;
}): string {
  const { highlight } = input;
  const value = highlight.kind === "code" ? highlight.code : highlight.url;
  const body = input.paragraphs
    .map((p) => (p === value ? highlightHtml(highlight) : paragraph(escapeHtml(p))))
    .join("");
  return [
    `<!doctype html><html lang="${escapeHtml(input.locale)}"><head><meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width"><title>${escapeHtml(input.subject)}</title></head>`,
    `<body style="margin:0;padding:0;background:${PAGE}">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}"><tr>`,
    `<td align="center" style="padding:24px 12px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:520px;border-radius:12px"><tr>`,
    `<td style="padding:28px 28px 12px">${body}</td>`,
    `</tr></table></td></tr></table></body></html>`,
  ].join("");
}
