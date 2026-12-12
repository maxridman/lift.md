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
