import { getTranslations } from "next-intl/server";

import { getOwnRole, listRoles, type RoleSummary } from "@/modules/identity";
import type { RoleOption } from "@/modules/identity/ui/role-option";
import type { ActorContext } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { sortByLabel } from "@/ui";

type Locale = "ro" | "ru" | "en";

/**
 * A role's display name (ADR-045): a custom role's own name in the page's
 * language, a built-in role's translation (`roles.<code>`), else its code.
 */
async function labeller(locale: string) {
  const t = await getTranslations({ locale, namespace: "roles" });
  return (role: Pick<RoleSummary, "code" | "names">): string =>
    role.names?.[locale as Locale] ?? (t.has(role.code) ? t(role.code) : role.code);
}

/** Every role as a select option, alphabetical (ADR-044). */
export async function roleOptions(actor: ActorContext, locale: string): Promise<RoleOption[]> {
  const label = await labeller(locale);
  const roles = await listRoles(getDb(), actor);
  return sortByLabel(roles.map((r) => ({ value: r.code, label: label(r) })));
}

/** Roles with their display names, for the role admin pages. */
export async function labelledRoles(
  actor: ActorContext,
  locale: string,
): Promise<(RoleSummary & { label: string })[]> {
  const label = await labeller(locale);
  const roles = await listRoles(getDb(), actor);
  return sortByLabel(roles.map((r) => ({ ...r, label: label(r) })));
}

/** The signed-in user's own role name. */
export async function ownRoleLabel(actor: ActorContext, locale: string): Promise<string> {
  const label = await labeller(locale);
  const own = await getOwnRole(getDb(), actor);
  return own ? label(own) : "";
}
