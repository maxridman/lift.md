import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { locales } from "@/i18n/routing";
import { currentActor } from "@/modules/identity";
import { newId } from "@/platform/ids";
import { safeNextPath, withLocalePrefix } from "@/platform/http";

export const dynamic = "force-dynamic";

/**
 * Where the login form goes after a successful sign-in: opens `next` in the
 * user's own language (docs/FRONTEND-ARCHITECTURE.md section 7), so the
 * language follows the user to another browser. `next` is checked again here.
 */
export default async function StartPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const [{ locale }, { next }] = await Promise.all([params, searchParams]);
  const fallback = `/${(locales as readonly string[]).includes(locale) ? locale : "ro"}`;
  const target = safeNextPath(typeof next === "string" ? next : undefined, fallback);
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user" || !actor.locale) redirect(target);
  redirect(withLocalePrefix(target, actor.locale));
}
