import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { mailSetup } from "@/composition";
import { currentActor, listStaff } from "@/modules/identity";
import { listSharedInboxes } from "@/modules/mail";
import { SharedInboxesScreen } from "@/modules/mail/ui/shared-inboxes-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import {
  addInboxMemberAction,
  connectMailboxAction,
  connectZohoAction,
  disconnectMailboxAction,
  removeInboxMemberAction,
  setMailboxPausedAction,
} from "../../mail/actions";

export const dynamic = "force-dynamic";

/** Administration > Shared Inboxes (`mail.inbox.manage`; M9, ADR-065). */
export default async function SharedInboxesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "mail.inbox.manage")) notFound();
  const db = getDb();
  const [inboxes, staff] = await Promise.all([
    listSharedInboxes(db, actor),
    can(actor, "mail.inbox.read")
      ? listStaff(db, actor, { permission: "mail.inbox.read" })
      : Promise.resolve([]),
  ]);
  return (
    <SharedInboxesScreen
      setup={mailSetup()}
      inboxes={inboxes.map((m) => ({ ...m, lastSyncAt: m.lastSyncAt?.toISOString() ?? null }))}
      staff={staff.map((s) => ({ id: s.id, name: s.name }))}
      connect={connectMailboxAction}
      connectZoho={connectZohoAction}
      pause={setMailboxPausedAction}
      disconnect={disconnectMailboxAction}
      addMember={addInboxMemberAction}
      removeMember={removeInboxMemberAction}
    />
  );
}
