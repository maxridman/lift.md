import { getTranslations } from "next-intl/server";

import { can, type ActorContext, type PermissionCode } from "@/platform/actor";
import { RouteTabs } from "@/ui";

/**
 * Sibling pages that share one Administration menu link (Max 2026-12-19,
 * ADR-067 amended): "Users & Roles" and "Telegram". The strip shows only the
 * pages the user may open, and nothing when that is just one.
 */
const SIBLINGS = {
  people: [
    { href: "/admin/users", labelKey: "users", permission: "identity.user.manage" },
    { href: "/admin/roles", labelKey: "roles", permission: "identity.role.manage" },
  ],
  telegram: [
    { href: "/admin/telegram", labelKey: "telegramGroups", permission: "telegram.chats.manage" },
    { href: "/admin/telegram/users", labelKey: "telegramUsers", permission: "telegram.users.read" },
  ],
} as const satisfies Record<
  string,
  readonly { href: string; labelKey: string; permission: PermissionCode }[]
>;

export type AdminTabSet = keyof typeof SIBLINGS;

/** The first sibling page the actor may open, for a menu link that lands on one they can't. */
export function firstAllowedSibling(actor: ActorContext, set: AdminTabSet): string | undefined {
  return SIBLINGS[set].find((page) => can(actor, page.permission))?.href;
}

export async function AdminTabs({
  actor,
  locale,
  set,
}: {
  actor: ActorContext;
  locale: string;
  set: AdminTabSet;
}) {
  const t = await getTranslations({ locale, namespace: "nav" });
  const tabs = SIBLINGS[set]
    .filter((page) => can(actor, page.permission))
    .map((page) => ({ href: page.href, label: t(page.labelKey) }));
  return <RouteTabs tabs={tabs} label={t("adminTabs")} />;
}
