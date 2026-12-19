import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { RolesScreen } from "@/modules/identity/ui/roles-screen";
import { can } from "@/platform/actor";
import { newId } from "@/platform/ids";

import { labelledRoles } from "../../_lib/role-labels";
import { AdminTabs } from "../_lib/admin-tabs";

export const dynamic = "force-dynamic";

/** Admin: roles (identity.role.manage, ADR-045). Without the permission the page does not exist. */
export default async function RolesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "identity.role.manage")) notFound();
  const roles = await labelledRoles(actor, locale);
  return (
    <>
      <AdminTabs actor={actor} locale={locale} set="people" />
      <RolesScreen
        roles={roles.map((r) => ({
          code: r.code,
          label: r.label,
          isBuiltin: r.isBuiltin,
          sessionClass: r.sessionClass,
          permissionCount: r.permissions.length,
          userCount: r.userCount,
        }))}
      />
    </>
  );
}
