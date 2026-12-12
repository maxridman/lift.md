/**
 * QR sticker tokens and label sheets (docs/ARCHITECTURE.md section 6). Pure:
 * randomness comes in as bytes and the QR images come in as SVG strings.
 */
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567";
export const QR_TOKEN_PATTERN = /^[a-z2-7]{16}$/;
export const QR_TOKEN_BYTES = 10;

/** 16 lowercase base32 characters from 10 random bytes (80 bits). */
export function qrToken(bytes: Uint8Array): string {
  if (bytes.length !== QR_TOKEN_BYTES) throw new Error(`need ${QR_TOKEN_BYTES} random bytes`);
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return out;
}

/** The URL a sticker encodes: `{origin}/e/{token}`. */
export function qrUrl(origin: string, token: string): string {
  return `${new URL(origin).origin}/e/${token}`;
}

/** A4 sheet of 24 labels, 3 columns by 8 rows of 70 x 37 mm (Max may pick another size). */
export const LABEL_SHEET = {
  columns: 3,
  rows: 8,
  widthMm: 70,
  heightMm: 37,
  topMm: 0.5,
  leftMm: 0,
} as const;
export const LABELS_PER_PAGE = LABEL_SHEET.columns * LABEL_SHEET.rows;

export interface StickerLabel {
  internalCode: string;
  address: string;
  entrance: string | null;
  /** SVG markup from the QR encoder (trusted, not user input). */
  qrSvg: string;
}

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** Self-contained HTML for Gotenberg: no scripts, no external requests. */
export function labelSheetHtml(
  labels: readonly StickerLabel[],
  texts: { entrance: string; phone: string | null; lang: string },
): string {
  const s = LABEL_SHEET;
  const pages: string[] = [];
  for (let start = 0; start < labels.length; start += LABELS_PER_PAGE) {
    const cells = labels
      .slice(start, start + LABELS_PER_PAGE)
      .map(
        (label) => `<div class="label">
  <div class="qr">${label.qrSvg}</div>
  <div class="text">
    <div class="code">${escape(label.internalCode)}</div>
    <div class="address">${escape(label.address)}</div>
    ${label.entrance ? `<div class="entrance">${escape(texts.entrance)} ${escape(label.entrance)}</div>` : ""}
    ${texts.phone ? `<div class="phone">lift.md · ${escape(texts.phone)}</div>` : `<div class="phone">lift.md</div>`}
  </div>
</div>`,
      )
      .join("\n");
    pages.push(`<section class="page">\n${cells}\n</section>`);
  }
  return `<!doctype html>
<html lang="${escape(texts.lang)}">
<head>
<meta charset="utf-8">
<title>QR</title>
<style>
@page { size: A4; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: "Noto Sans", "DejaVu Sans", Arial, sans-serif; color: #000; }
.page {
  width: 210mm; height: 297mm; padding: ${s.topMm}mm 0 0 ${s.leftMm}mm;
  display: grid; grid-template-columns: repeat(${s.columns}, ${s.widthMm}mm);
  grid-auto-rows: ${s.heightMm}mm; page-break-after: always; break-after: page;
}
.page:last-child { page-break-after: auto; break-after: auto; }
.label { display: flex; align-items: center; gap: 2mm; padding: 2.5mm; overflow: hidden; }
.qr { flex: none; width: ${s.heightMm - 5}mm; height: ${s.heightMm - 5}mm; }
.qr svg { width: 100%; height: 100%; display: block; }
.text { min-width: 0; display: flex; flex-direction: column; gap: 0.8mm; }
.code { font-size: 13pt; font-weight: 700; letter-spacing: 0.02em; }
.address { font-size: 7.5pt; line-height: 1.2; max-height: 3.6em; overflow: hidden; }
.entrance { font-size: 7.5pt; }
.phone { font-size: 7pt; font-weight: 700; white-space: nowrap; }
</style>
</head>
<body>
${pages.join("\n")}
</body>
</html>
`;
}
