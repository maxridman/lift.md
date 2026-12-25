import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { staffContacts } from "@/composition";
import { currentActor } from "@/modules/identity";
import { listInboxMailboxes, listMySignatures } from "@/modules/mail";
import { MailComposeScreen } from "@/modules/mail/ui/compose-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { sendMailAction } from "../actions";

export const dynamic = "force-dynamic";

/** New Message (M9 phase 6, ADR-065), from the user's mailbox or a shared inbox they work in. */
export default async function MailComposePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ mailbox?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !(can(actor, "mail.connect") || can(actor, "mail.inbox.work"))) notFound();
  const { mailbox } = await searchParams;
  const db = getDb();
  const [mailboxes, signatures, t] = await Promise.all([
    listInboxMailboxes(db, actor),
    listMySignatures(db, actor, { contacts: staffContacts }),
    getTranslations("mail.inbox"),
  ]);
  const html = new Map(signatures.map((s) => [s.mailboxId, s.html]));
  return (
    <MailComposeScreen
      senders={mailboxes
        .filter((m) => m.canWork && m.status === "active")
        .map((m) => ({
          mailboxId: m.id,
          address: m.address,
          label: m.kind === "personal" ? t("myMailbox") : (m.displayName ?? m.address),
          signatureHtml: html.get(m.id) ?? null,
        }))}
      mailboxId={mailbox ?? null}
      canAttach={can(actor, "mail.connect")}
      send={sendMailAction}
    />
  );
}
