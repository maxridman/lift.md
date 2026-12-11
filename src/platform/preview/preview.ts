/**
 * Dev-only preview isolation (ADR-030, docs/FRONTEND-ARCHITECTURE.md section 8).
 * Preview routes are `page.preview.tsx` files; Next.js compiles them only when
 * the build runs with ENABLE_UI_PREVIEW=1. The fixture marker lives in
 * ./marker.ts so that importing this file never leaks it.
 */

type Env = Record<string, string | undefined>;

export function isPreviewEnabled(env: Env): boolean {
  return env.ENABLE_UI_PREVIEW === "1";
}

export function pageExtensions(env: Env): string[] {
  const base = ["tsx", "ts"];
  return isPreviewEnabled(env) ? ["preview.tsx", ...base] : base;
}
