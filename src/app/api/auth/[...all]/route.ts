import { getAuth } from "@/modules/identity";

/**
 * Better Auth's HTTP endpoints (sign-in, sign-out, password reset). Its rate
 * limiter runs here; the server-side `auth.api` calls skip it. The instance
 * is built on first request, so `next build` needs no secrets.
 */
export const dynamic = "force-dynamic";

export function GET(request: Request): Promise<Response> {
  return getAuth().handler(request);
}

export function POST(request: Request): Promise<Response> {
  return getAuth().handler(request);
}
