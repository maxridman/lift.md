/**
 * The voice line's own hosts (ADR-123): a call to the secretary connects the
 * browser to the provider directly. The addresses are fixed in its client library.
 */
export const CALL_ORIGINS = [
  "https://api.elevenlabs.io",
  "wss://api.elevenlabs.io",
  "https://livekit.rtc.elevenlabs.io",
  "wss://livekit.rtc.elevenlabs.io",
] as const;

/**
 * Per-request Content Security Policy for pages (docs/SECURITY.md section 7).
 * Scripts run only with the request's nonce ('strict-dynamic' lets them load
 * their chunks); styles allow inline because Tailwind and next-themes set
 * style attributes. Development adds 'unsafe-eval' for React's dev tooling.
 */
export function buildCsp(
  nonce: string,
  options: {
    dev: boolean;
    filesOrigin?: string | undefined;
    /** Background map tiles, label fonts and icons (ADR-071, `@/platform/map`). */
    mapOrigins?: readonly string[] | undefined;
  },
): string {
  if (!/^[A-Za-z0-9+/=_-]{16,}$/.test(nonce)) throw new Error("invalid nonce");
  const files = filesSource(options.filesOrigin);
  const maps = (options.mapOrigins ?? []).map(filesSource).join("");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${options.dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob:${files}${maps}`,
    `media-src 'self' blob:${files}`,
    "font-src 'self'",
    `connect-src 'self'${files}${maps} ${CALL_ORIGINS.join(" ")}${options.dev ? " ws:" : ""}`,
    // The map library's web worker, served from /map/ (ADR-071). 'strict-dynamic' ignores
    // 'self' in script-src, so workers need their own directive.
    "worker-src 'self'",
    // The statement PDF preview: our file route redirects to the storage's presigned URL.
    `frame-src 'self'${files}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");
}

/**
 * The object storage's origin (S3_PUBLIC_ENDPOINT), where the browser PUTs
 * direct uploads and loads photos and videos through presigned URLs
 * (ADR-022), or a map origin. Only an http(s) origin; anything else adds
 * nothing.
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
