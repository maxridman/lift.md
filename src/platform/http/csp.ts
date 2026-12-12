/**
 * Per-request Content Security Policy for pages (docs/SECURITY.md section 7).
 * Scripts run only with the request's nonce ('strict-dynamic' lets them load
 * their chunks); styles allow inline because Tailwind and next-themes set
 * style attributes. Development adds 'unsafe-eval' for React's dev tooling.
 */
export function buildCsp(
  nonce: string,
  options: { dev: boolean; filesOrigin?: string | undefined },
): string {
  if (!/^[A-Za-z0-9+/=_-]{16,}$/.test(nonce)) throw new Error("invalid nonce");
  const files = filesSource(options.filesOrigin);
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${options.dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${files}`,
    `media-src 'self' blob:${files}`,
    "font-src 'self'",
    `connect-src 'self'${files}${options.dev ? " ws:" : ""}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

/**
 * The object storage's origin (S3_PUBLIC_ENDPOINT), where the browser PUTs
 * direct uploads and loads photos and videos through presigned URLs
 * (ADR-022). Only an http(s) origin; anything else adds nothing.
 */
function filesSource(origin: string | undefined): string {
  if (!origin) return "";
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return ` ${url.origin}`;
  } catch {
    return "";
  }
}

/** 16 random bytes, base64. */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
