import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { redirect } from "@/i18n/navigation";
import { currentActor, listUsers } from "@/modules/identity";
import { UsersScreen } from "@/modules/identity/ui/users-screen";
import { listLinkedTelegram } from "@/modules/telegram";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { roleOptions } from "../../_lib/role-labels";
import { AdminTabs, firstAllowedSibling } from "../_lib/admin-tabs";

export const dynamic = "force-dynamic";

/** Admin: staff users (identity.user.manage). Without the permission the page does not exist. */
export default async function UsersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor) notFound();
  if (!can(actor, "identity.user.manage")) {
    // The menu's "Users & Roles" link lands here; send those without this page to its sibling.
    const sibling = firstAllowedSibling(actor, "people");
    if (!sibling) notFound();
    return redirect({ href: sibling, locale });
  }
  const [users, links] = await Promise.all([
    listUsers(getDb(), actor),
    can(actor, "telegram.users.read") ? listLinkedTelegram(getDb(), actor) : null,
  ]);
  const linked = links && new Set(links.map((l) => l.userId));
  return (
    <>
      <AdminTabs actor={actor} locale={locale} set="people" />
      <UsersScreen
        roles={await roleOptions(actor, locale)}
        users={users.map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          phoneNumber: u.phoneNumber,
          image: u.image,
          role: u.role,
          status: u.status,
          telegramLinked: linked ? linked.has(u.id) : null,
        }))}
      />
    </>
  );
}
