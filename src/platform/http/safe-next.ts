/**
 * The `next` value after login: only a path on this site. Anything that a
 * browser could read as another origin (`//evil`, `/\evil`, `https://...`,
 * control characters) falls back to the home page of the locale.
 */
export function safeNextPath(value: string | null | undefined, fallback: string): string {
  if (!value || value.length > 2000) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return fallback;
  try {
    const parsed = new URL(value, "http://same.invalid");
    if (parsed.origin !== "http://same.invalid") return fallback;
    const path = parsed.pathname + parsed.search + parsed.hash;
    // Dot segments can normalize "/a/..//evil" into "//evil": check the result too.
    if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return fallback;
    return path;
  } catch {
    return fallback;
  }
}

const LOCALE_SEGMENT = /^\/(ro|ru|en)(?=$|[/?#])/;

/**
 * The same page in another language: swaps a leading `/ro`, `/ru` or `/en`
 * segment. Other paths (not localized) are returned as they are. Expects a
 * path already checked by safeNextPath.
 */
export function withLocalePrefix(path: string, locale: "ro" | "ru" | "en"): string {
  if (!LOCALE_SEGMENT.test(path)) return path;
  const rest = path.replace(LOCALE_SEGMENT, "");
  if (rest === "" || rest === "/") return `/${locale}`;
  // rest is "/path...", "?query" or "#hash": all follow the prefix directly.
  return `/${locale}${rest}`;
}
