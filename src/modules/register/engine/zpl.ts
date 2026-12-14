/**
 * QR stickers in ZPL for a Zebra label printer (ADR-071). Pure: the sticker
 * URL comes from `qrUrl`, the texts from the caller. One label is 70 x 32 mm
 * at 203 dpi (8 dots per mm): the QR on the left, the lift code, the address
 * (two lines at most), the entrance and a footer on the right.
 */
export const LABEL_ROLL = {
  widthMm: 70,
  heightMm: 32,
  widthDots: 560,
  heightDots: 256,
} as const;

export interface RollLabel {
  url: string;
  internalCode: string;
  address: string;
  entrance: string | null;
}

export interface RollTexts {
  /** "Scara" (the documents' language). */
  entrance: string;
  /** "lift.md" or "lift.md · <service phone>". */
  footer: string;
}

/** Text column: x, line pitch and how many characters fit at each font size. */
const TEXT_X = 240;
const CODE = { y: 22, size: 40, chars: 13 };
const ADDRESS = { y: 76, size: 24, pitch: 26, chars: 23, lines: 2 };
const ENTRANCE = { y: 136, size: 24, chars: 23 };
const FOOTER = { y: 216, size: 20, chars: 27 };
/** QR: 7 dots a module keeps a version 3 code (29 modules) at 203 dots, about 25 mm. */
const QR = { x: 16, y: 26, magnification: 7 };

/**
 * Field data a printer can't mistake for a command: `^` and `~` start ZPL
 * commands, control characters have no place on a sticker.
 */
export function zplText(text: string): string {
  // eslint-disable-next-line no-control-regex -- control characters are what we remove
  return text.replace(/[\^~\u0000-\u001f\u007f]/g, " ");
}

/** Word-wraps text to at most `lines` lines of `chars` characters; an overflow ends in "…". */
export function wrapText(text: string, chars: number, lines: number): string[] {
  const out: string[] = [];
  let rest = text.split(/\s+/).filter(Boolean);
  while (rest.length > 0 && out.length < lines) {
    const remaining = rest.join(" ");
    if (out.length === lines - 1) {
      out.push(
        remaining.length <= chars ? remaining : `${remaining.slice(0, chars - 1).trimEnd()}…`,
      );
      break;
    }
    const first = rest[0]!;
    if (first.length > chars) {
      out.push(first.slice(0, chars));
      rest = [first.slice(chars), ...rest.slice(1)];
      continue;
    }
    let line = first;
    let used = 1;
    while (used < rest.length && `${line} ${rest[used]}`.length <= chars) {
      line = `${line} ${rest[used]}`;
      used += 1;
    }
    out.push(line);
    rest = rest.slice(used);
  }
  return out;
}

const fit = (text: string, chars: number) => wrapText(zplText(text), chars, 1)[0] ?? "";

/** The sticker URL goes into the QR as is, so only a plain https URL (or local http) passes. */
function safeUrl(url: string): string {
  const https = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?\/e\/[a-z2-7]+$/;
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?\/e\/[a-z2-7]+$/;
  if (!https.test(url) && !local.test(url)) throw new Error("sticker URL not printable");
  return url;
}

const field = (y: number, size: number, text: string) =>
  `^FO${TEXT_X},${y}^A0N,${size},${size}^FD${text}^FS`;

/** One label, from `^XA` to `^XZ`. */
export function labelZpl(label: RollLabel, texts: RollTexts): string {
  const lines = [
    "^XA",
    "^CI28",
    "^MTT",
    `^PW${LABEL_ROLL.widthDots}`,
    `^LL${LABEL_ROLL.heightDots}`,
    "^LH0,0",
    `^FO${QR.x},${QR.y}^BQN,2,${QR.magnification}^FDMA,${safeUrl(label.url)}^FS`,
    field(CODE.y, CODE.size, fit(label.internalCode, CODE.chars)),
    ...wrapText(zplText(label.address), ADDRESS.chars, ADDRESS.lines).map((line, i) =>
      field(ADDRESS.y + i * ADDRESS.pitch, ADDRESS.size, line),
    ),
  ];
  const entrance = zplText(label.entrance ?? "").trim();
  if (entrance) {
    lines.push(
      field(ENTRANCE.y, ENTRANCE.size, fit(`${texts.entrance} ${entrance}`, ENTRANCE.chars)),
    );
  }
  lines.push(field(FOOTER.y, FOOTER.size, fit(texts.footer, FOOTER.chars)), "^XZ");
  return lines.join("\n");
}

/** A print job: the labels one after another, each ending in a newline. */
export function labelsZpl(labels: readonly RollLabel[], texts: RollTexts): string {
  return labels.map((label) => `${labelZpl(label, texts)}\n`).join("");
}
