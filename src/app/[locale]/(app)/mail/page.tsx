import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { z } from "zod";

import { currentActor } from "@/modules/identity";
import { listInboxMailboxes, listOutgoing, listThreads } from "@/modules/mail";
import { MailInboxScreen } from "@/modules/mail/ui/inbox-screen";
import { folderOf } from "@/modules/mail/ui/types";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { clientNames, inboxStaff, outgoingEntry, threadItem } from "./_lib";
import { discardMailAction, retryMailAction } from "./actions";

export const dynamic = "force-dynamic";

const isUuid = (v: string | undefined) => z.uuid().safeParse(v).success;
const isCursor = (v: string | undefined) =>
  !!v && /^-?\d{1,15}_/.test(v) && isUuid(v.slice(v.indexOf("_") + 1));

/** Mail (M9 phase 4, ADR-065): the user's mailbox and shared inboxes, by folder. */
export default async function MailPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ mailbox?: string; folder?: string; q?: string; cursor?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !(can(actor, "mail.connect") || can(actor, "mail.inbox.read"))) notFound();
  const sp = await searchParams;
  const db = getDb();
  const mailboxes = await listInboxMailboxes(db, actor);
  const chosen =
    mailboxes.find((m) => isUuid(sp.mailbox) && m.id === sp.mailbox) ?? mailboxes[0] ?? null;
  const folder = folderOf(chosen?.kind ?? "personal", sp.folder);
  const q = (sp.q ?? "").slice(0, 200);
  const page = chosen
    ? await listThreads(db, actor, {
        mailboxId: chosen.id,
        folder,
        q: q || undefined,
        cursor: isCursor(sp.cursor) ? sp.cursor : undefined,
      })
    : { items: [], nextCursor: null };
  const outgoing = chosen ? await listOutgoing(db, actor, { mailboxId: chosen.id }) : [];
  const names = await clientNames(
    db,
    actor,
    page.items.flatMap((i) => i.clientIds),
  );
  const staff = new Map(
    chosen?.kind === "shared"
      ? (await inboxStaff(db, actor)).map((s) => [s.value, s.label] as const)
      : [],
  );
  return (
    <MailInboxScreen
      mailboxes={mailboxes}
      mailboxId={chosen?.id ?? null}
      folder={folder}
      q={q}
      paged={isCursor(sp.cursor)}
      threads={page.items.map((i) => threadItem(i, names, staff))}
      nextCursor={page.nextCursor}
      outgoing={outgoing.map(outgoingEntry)}
      retry={retryMailAction}
      discard={discardMailAction}
    />
  );
}
