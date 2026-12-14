import QRCode from "qrcode";

/**
 * A picture of what a ZPL job prints, for the demo printer (ADR-072). Pure:
 * it reads only the commands our labels use (`^PW`, `^LL`, `^FO`, `^A0`,
 * `^BQ`, `^FD`, `^FS`) and skips the rest. The QR is encoded again from the
 * field data, as the printer would.
 */
export interface PreviewText {
  x: number;
  y: number;
  size: number;
  text: string;
}

export interface PreviewQr {
  x: number;
  y: number;
  /** Dots per QR module (`^BQN,2,<scale>`). */
  scale: number;
  data: string;
  /** One string per row, "1" for a dark module. */
  rows: string[];
}

export interface LabelPreview {
  width: number;
  height: number;
  texts: PreviewText[];
  qrs: PreviewQr[];
}

/** 70 x 32 mm at 203 dpi, when a label doesn't say. */
const DEFAULT_SIZE = { width: 560, height: 256 };
/** A demo job shows at most this many labels. */
export const MAX_PREVIEW_LABELS = 100;

function qrRows(data: string): string[] {
  const { modules } = QRCode.create(data, { errorCorrectionLevel: "M" });
  const rows: string[] = [];
  for (let r = 0; r < modules.size; r += 1) {
    let row = "";
    for (let c = 0; c < modules.size; c += 1) row += modules.get(r, c) ? "1" : "0";
    rows.push(row);
  }
  return rows;
}

const int = (value: string | undefined, fallback: number) => {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) ? n : fallback;
};

function previewLabel(body: string): LabelPreview {
  const label: LabelPreview = { ...DEFAULT_SIZE, texts: [], qrs: [] };
  let origin = { x: 0, y: 0 };
  let font = 0;
  let qrScale = 0;
  for (const command of body.split("^").slice(1)) {
    const code = command.slice(0, 2).toUpperCase();
    const args = command.slice(2).trim();
    if (code === "PW") label.width = int(args, label.width);
    else if (code === "LL") label.height = int(args, label.height);
    else if (code === "FO") {
      const [x, y] = args.split(",");
      origin = { x: int(x, 0), y: int(y, 0) };
    } else if (code === "A0") font = int(args.replace(/^N,?/, "").split(",")[0], 0);
    else if (code === "BQ") qrScale = int(args.split(",")[2], 2);
    else if (code === "FD") {
      const data = command.slice(2);
      if (qrScale > 0) {
        const url = data.replace(/^[A-Z]{2},/, "");
        label.qrs.push({ ...origin, scale: qrScale, data: url, rows: qrRows(url) });
      } else if (font > 0) label.texts.push({ ...origin, size: font, text: data });
    } else if (code === "FS") {
      font = 0;
      qrScale = 0;
    }
  }
  return label;
}

/** Every `^XA ... ^XZ` label in the job, at most MAX_PREVIEW_LABELS. */
export function previewZpl(zpl: string): LabelPreview[] {
  const labels: LabelPreview[] = [];
  for (const match of zpl.matchAll(/\^XA([\s\S]*?)\^XZ/g)) {
    if (labels.length >= MAX_PREVIEW_LABELS) break;
    labels.push(previewLabel(match[1]!));
  }
  return labels;
}
