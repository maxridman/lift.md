import { createSecretBox, parseMasterKeys } from "@/platform/crypto";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";
import { clientIp } from "@/platform/http";

import { actorForSession } from "../service/actor";
import { type Auth, createAuth } from "./config";

let auth: Auth | undefined;

/** The app's Better Auth instance, built once from the environment. Server-only. */
export function getAuth(): Auth {
  if (auth) return auth;
  const env = serverEnv();
  if (!env.APP_URL || !env.BETTER_AUTH_SECRET || !env.CREDENTIALS_MASTER_KEY) {
    throw new Error("APP_URL, BETTER_AUTH_SECRET and CREDENTIALS_MASTER_KEY are required");
  }
  auth = createAuth({
    db: getDb(),
    secret: env.BETTER_AUTH_SECRET,
    appUrl: env.APP_URL,
    box: createSecretBox(parseMasterKeys(env.CREDENTIALS_MASTER_KEY)),
    ipHeader: env.CLIENT_IP_HEADER,
  });
  return auth;
}

/**
 * The actor of the current request, or null (docs/SECURITY.md section 3).
 * Better Auth verifies the signed cookie; actorForSession then applies
 * deactivation, the idle limit and sliding expiry, and loads permissions.
 */
export async function currentActor(requestHeaders: Headers, requestId: string) {
  const found = await getAuth().api.getSession({
    headers: requestHeaders,
    query: { disableRefresh: true },
  });
  if (!found) return null;
  const forwarded = clientIp(requestHeaders, serverEnv().CLIENT_IP_HEADER);
  const userAgent = requestHeaders.get("user-agent")?.slice(0, 300);
  return actorForSession(getDb(), {
    sessionToken: found.session.token,
    requestId,
    now: new Date(),
    ...(forwarded ? { ip: forwarded } : {}),
    ...(userAgent ? { userAgent } : {}),
  });
}

/** What issuing a set-password link needs, from the environment. Server-only. */
export function linkDeps() {
  const env = serverEnv();
  if (!env.APP_URL || !env.CREDENTIALS_MASTER_KEY) {
    throw new Error("APP_URL and CREDENTIALS_MASTER_KEY are required");
  }
  return {
    appUrl: env.APP_URL,
    box: createSecretBox(parseMasterKeys(env.CREDENTIALS_MASTER_KEY)),
  };
}
