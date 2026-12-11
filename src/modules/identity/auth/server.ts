import { createSecretBox, parseMasterKeys } from "@/platform/crypto";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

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
  });
  return auth;
}
