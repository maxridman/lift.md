import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { RoleEditor } from "@/modules/identity/ui/role-editor";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";

import { labelledRoles } from "../../../_lib/role-labels";
import { editorCatalog } from "../_editor-props";

export const dynamic = "force-dynamic";

/** Admin: one role, its sign-in class and permissions (identity.role.manage, ADR-045). */
export default async function RolePage({
  params,
}: {
  params: Promise<{ locale: string; code: string }>;
}) {
  const { locale, code } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user" || !can(actor, "identity.role.manage")) notFound();
  const role = (await labelledRoles(actor, locale)).find((r) => r.code === code);
  if (!role) notFound();
  return (
    <RoleEditor
      key={`${role.code}:${role.permissions.join(",")}:${role.sessionClass}`}
      role={role}
      isOwnRole={actor.role === role.code}
      {...editorCatalog}
    />
  );
}
