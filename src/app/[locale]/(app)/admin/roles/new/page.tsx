import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { RoleEditor } from "@/modules/identity/ui/role-editor";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";

import { editorCatalog } from "../_editor-props";

export const dynamic = "force-dynamic";

/** Admin: a new custom role (identity.role.manage, ADR-045). */
export default async function NewRolePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "identity.role.manage")) notFound();
  return <RoleEditor role={null} isOwnRole={false} {...editorCatalog} />;
}
