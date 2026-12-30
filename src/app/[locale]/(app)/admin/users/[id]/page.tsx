import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import {
  canEndSessions,
  canSetPhoto,
  currentActor,
  getUser,
  listUserSessions,
} from "@/modules/identity";
import { UserDetailScreen } from "@/modules/identity/ui/user-detail-screen";
import { listLinkedTelegram } from "@/modules/telegram";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { DomainError } from "@/platform/problem";

import { EntityHistoryCard } from "../../../_history/entity-history-card";
import { roleOptions } from "../../../_lib/role-labels";

export const dynamic = "force-dynamic";

/** Admin: one user, their role and the permission matrix (identity.user.manage). */
export default async function UserPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "identity.user.manage")) notFound();
  const user = await getUser(getDb(), actor, id).catch((error: unknown) => {
    // An unknown or malformed id is a 404, like any id the caller may not see.
    if (error instanceof DomainError || (error as { name?: string }).name === "ZodError") {
      notFound();
    }
    throw error;
  });
  const [sessions, links] = await Promise.all([
    listUserSessions(getDb(), actor, { userId: user.id }),
    can(actor, "telegram.users.read") ? listLinkedTelegram(getDb(), actor) : null,
  ]);
  return (
    <>
      <UserDetailScreen
        canSetPhoto={can(actor, "identity.self.manage") && canSetPhoto(actor, user.id)}
        canEndSessions={canEndSessions(actor, user.role)}
        sessions={sessions.map((s) => ({
          ...s,
          signedInAt: s.signedInAt.toISOString(),
          lastSeenAt: s.lastSeenAt.toISOString(),
          endsAt: s.endsAt.toISOString(),
        }))}
        roles={await roleOptions(actor, locale)}
        isSelf={actor.kind === "user" && actor.userId === user.id}
        user={{
          id: user.id,
          name: user.name,
          email: user.email,
          phoneNumber: user.phoneNumber,
          image: user.image,
          role: user.role,
          locale: user.locale,
          status: user.status,
          createdAt: user.createdAt.toISOString(),
          telegram: links ? (links.find((l) => l.userId === user.id) ?? "none") : null,
          roleDefaults: user.roleDefaults,
          effective: user.effective,
          overrides: user.overrides.map((o) => ({
            permission: o.permission,
            effect: o.effect,
            reason: o.reason,
            lastDay: o.lastDay,
            active: o.active,
            createdByName: o.createdByName,
          })),
        }}
      />
      <EntityHistoryCard actor={actor} query={{ entityType: "user", entityId: user.id }} folded />
    </>
  );
}
