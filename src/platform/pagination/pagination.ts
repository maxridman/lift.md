/*
 * Keyset pagination (docs/API.md): a page holds its items and an opaque
 * cursor = base64url(JSON {k: last sort key values, id: last id}).
 * Cursors come from clients: decode defensively and never trust their shape.
 */
export type Page<T> = { items: T[]; nextCursor: string | null };

export type CursorKey = string | number | boolean | null;
export type Cursor = { k: CursorKey[]; id: string };

const MAX_CURSOR_LENGTH = 512;

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): string {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

export function encodeCursor(cursor: Cursor): string {
  return toBase64Url(JSON.stringify(cursor));
}

export function decodeCursor(raw: string | null | undefined): Cursor | null {
  if (!raw || raw.length > MAX_CURSOR_LENGTH || !/^[A-Za-z0-9_-]+$/.test(raw)) return null;
  try {
    const value: unknown = JSON.parse(fromBase64Url(raw));
    if (
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Array.isArray((value as Cursor).k) &&
      typeof (value as Cursor).id === "string" &&
      (value as Cursor).k.every(
        (v) => v === null || ["string", "number", "boolean"].includes(typeof v),
      )
    ) {
      return { k: (value as Cursor).k, id: (value as Cursor).id };
    }
    return null;
  } catch {
    return null;
  }
}
