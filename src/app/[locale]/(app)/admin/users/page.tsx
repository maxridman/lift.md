import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor, listUsers } from "@/modules/identity";
import { UsersScreen } from "@/modules/identity/ui/users-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { roleOptions } from "../../_lib/role-labels";

export const dynamic = "force-dynamic";

/** Admin: staff users (identity.user.manage). Without the permission the page does not exist. */
export default async function UsersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "identity.user.manage")) notFound();
  const users = await listUsers(getDb(), actor);
  return (
    <UsersScreen
      roles={await roleOptions(actor, locale)}
      users={users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        phoneNumber: u.phoneNumber,
        role: u.role,
        status: u.status,
      }))}
    />
  );
}
