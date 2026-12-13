import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";

import { currentActor } from "@/modules/identity";
import { getThread } from "@/modules/mail";
import { MailThreadScreen } from "@/modules/mail/ui/thread-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { NotFound } from "@/platform/problem";

import { clientNames } from "../../_lib";
import { changeThreadAction } from "../../actions";

export const dynamic = "force-dynamic";

/** One mail thread (M9 phase 4). 404 unless the user reads its mailbox. */
export default async function MailThreadPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !(can(actor, "mail.connect") || can(actor, "mail.inbox.read"))) notFound();
  if (!z.uuid().safeParse(id).success) notFound();
  const db = getDb();
  const view = await getThread(db, actor, { threadId: id }).catch((error: unknown) => {
    if (error instanceof NotFound) notFound();
    throw error;
  });
  const t = await getTranslations("mail.inbox");
  const names = await clientNames(
    db,
    actor,
    view.clients.map((c) => c.clientId),
  );
  return (
    <MailThreadScreen
      thread={{
        id: view.id,
        subject: view.subject,
        mailbox: {
          id: view.mailbox.id,
          kind: view.mailbox.kind,
          label:
            view.mailbox.kind === "personal"
              ? t("myMailbox")
              : (view.mailbox.displayName ?? view.mailbox.address),
        },
        // Without register.read no client is named or linked.
        clients: view.clients.flatMap((c) => {
          const name = names.get(c.clientId);
          return name ? [{ id: c.clientId, name, match: c.match }] : [];
        }),
        canWork: view.canWork,
        messages: view.messages.map((m) => ({
          id: m.id,
          direction: m.direction,
          sentAt: m.sentAt.toISOString(),
          fromName: m.fromName,
          bodyText: m.bodyText,
          bodyHtml: m.bodyHtml,
          unread: m.unread,
          trashed: m.trashed,
          inInbox: m.inInbox,
          participants: m.participants,
          attachments: m.attachments.map((a) => ({
            id: a.id,
            filename: a.filename,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
            inline: a.contentId !== null && a.mimeType.startsWith("image/"),
            state: a.state,
          })),
        })),
      }}
      change={changeThreadAction}
      showClientLinks={can(actor, "register.read")}
    />
  );
}
