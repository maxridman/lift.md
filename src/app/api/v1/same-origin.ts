import { serverEnv } from "@/platform/env";

/** A POST only from the app's own pages: anything else is 403. */
export function sameOrigin(request: Request): boolean {
  const expected = new URL(serverEnv().APP_URL ?? request.url).origin;
  return request.headers.get("origin") === expected;
}
