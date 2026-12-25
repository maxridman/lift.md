/**
 * What a scanned QR code or a typed text opens in the field app (ADR-066):
 * only our own sticker links (`<origin>/e/<16-character token>`, the format
 * of register QR tokens) and lift codes. Anything else opens nothing, so a
 * foreign code can't send the phone elsewhere. Pure and safe in the browser.
 */
export type ScannedTarget = { kind: "sticker"; path: string } | { kind: "code"; code: string };

const TOKEN_PATH = /^\/e\/([a-z2-7]{16})$/;
const LIFT_CODE = /^[LEPTX][1-9][0-9]{4}$/i;

export function scannedTarget(text: string, origins: readonly string[]): ScannedTarget | null {
  const value = text.trim();
  if (value.length === 0 || value.length > 2000) return null;
  if (LIFT_CODE.test(value)) return { kind: "code", code: value.toUpperCase() };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    return null;
  }
  if (!origins.includes(url.origin)) return null;
  const match = TOKEN_PATH.exec(url.pathname);
  return match ? { kind: "sticker", path: `/e/${match[1]}` } : null;
}
