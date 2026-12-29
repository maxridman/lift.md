import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { mailSetup, staffContacts } from "@/composition";
import { currentActor } from "@/modules/identity";
import { listMyMailboxes, listMySignatures } from "@/modules/mail";
import { MailAccountsScreen } from "@/modules/mail/ui/accounts-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import {
  connectMailboxAction,
  connectZohoAction,
  disconnectMailboxAction,
  setMailboxPausedAction,
} from "../actions";

export const dynamic = "force-dynamic";

const RESULT = /^[a-z_]{1,40}$/;

/** Mail Accounts: the user's own mailbox and their shared inboxes (M9, ADR-065). */
export default async function MailAccountsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ result?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !(can(actor, "mail.connect") || can(actor, "mail.inbox.read"))) notFound();
  const { result } = await searchParams;
  const [mailboxes, signatures] = await Promise.all([
    listMyMailboxes(getDb(), actor),
    listMySignatures(getDb(), actor, { contacts: staffContacts }),
  ]);
  return (
    <MailAccountsScreen
      setup={mailSetup()}
      mailboxes={mailboxes.map((m) => ({ ...m, lastSyncAt: m.lastSyncAt?.toISOString() ?? null }))}
      signatures={Object.fromEntries(signatures.map((s) => [s.mailboxId, s.html]))}
      canConnect={can(actor, "mail.connect")}
      result={result && RESULT.test(result) ? result : null}
      connect={connectMailboxAction}
      connectZoho={connectZohoAction}
      pause={setMailboxPausedAction}
      disconnect={disconnectMailboxAction}
    />
  );
}
