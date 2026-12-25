import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { z } from "zod";

import { staffContacts } from "@/composition";
import { currentActor, listStaff } from "@/modules/identity";
import {
  getThread,
  listMySignatures,
  listOutgoing,
  listThreadAssignees,
  type ThreadView,
} from "@/modules/mail";
import { MailThreadScreen } from "@/modules/mail/ui/thread-screen";
import type { ThreadQueue } from "@/modules/mail/ui/types";
import { listBuyers } from "@/modules/procurement";
import { type ActorContext, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { NotFound } from "@/platform/problem";
import { sortByLabel } from "@/ui";

import { departmentLabeller } from "../../../projects/_lib";
import { MailCreateMenu } from "../../_components/create-menu";
import { clientNames, inboxStaff, outgoingEntry, saveTargets, threadLinks } from "../../_lib";
import {
  assignThreadAction,
  attachmentStatusesAction,
  changeThreadAction,
  closeThreadAction,
  createIdleFromMailAction,
  createRequestFromMailAction,
  createTaskFromMailAction,
  discardMailAction,
  linkThreadClientAction,
  requestAttachmentsAction,
  retryMailAction,
  saveAttachmentAction,
  searchMailClientsAction,
  searchMailElevatorsAction,
  searchMailProjectsAction,
  sendMailAction,
  unlinkThreadClientAction,
} from "../../actions";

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
  const tn = await getTranslations("nav");
  const [signatures, outgoing, targets, queue, links, create] = await Promise.all([
    view.canWork ? listMySignatures(db, actor, { contacts: staffContacts }) : [],
    listOutgoing(db, actor, { mailboxId: view.mailbox.id, threadId: view.id }),
    saveTargets(db, actor, tn("myFiles")),
    threadQueue(actor, view),
    threadLinks(db, actor, view.id),
    view.canWork ? createMenu(actor, locale, view) : null,
  ]);
  const label =
    view.mailbox.kind === "personal"
      ? t("myMailbox")
      : (view.mailbox.displayName ?? view.mailbox.address);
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
          label,
          address: view.mailbox.address,
          active: view.mailbox.status === "active",
        },
        // Without register.read no client is named or linked.
        clients: view.clients.flatMap((c) => {
          const name = names.get(c.clientId);
          return name ? [{ id: c.clientId, name, match: c.match }] : [];
        }),
        canWork: view.canWork,
        queue,
        links,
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
            contentId: a.contentId,
            state: a.state,
          })),
        })),
      }}
      change={changeThreadAction}
      attachments={{
        request: requestAttachmentsAction,
        statuses: attachmentStatusesAction,
        save: saveAttachmentAction,
      }}
      saveTargets={targets}
      sender={
        view.canWork
          ? {
              mailboxId: view.mailbox.id,
              address: view.mailbox.address,
              label,
              signatureHtml: signatures.find((s) => s.mailboxId === view.mailbox.id)?.html ?? null,
            }
          : null
      }
      canAttach={can(actor, "mail.connect")}
      send={sendMailAction}
      outgoing={outgoing.map(outgoingEntry)}
      retry={retryMailAction}
      discard={discardMailAction}
      showClientLinks={can(actor, "register.read")}
      queueActions={{ assign: assignThreadAction, close: closeThreadAction }}
      clientActions={
        can(actor, "register.read")
          ? {
              link: linkThreadClientAction,
              unlink: unlinkThreadClientAction,
              search: searchMailClientsAction,
            }
          : null
      }
      create={create}
    />
  );
}

/** Where a shared inbox's conversation stands and who can take it; null in a personal mailbox. */
async function threadQueue(actor: ActorContext, view: ThreadView): Promise<ThreadQueue | null> {
  if (view.status === null) return null;
  const db = getDb();
  const [memberIds, staff] = await Promise.all([
    view.canWork
      ? listThreadAssignees(db, actor, { mailboxId: view.mailbox.id })
      : Promise.resolve<string[]>([]),
    inboxStaff(db, actor),
  ]);
  const name = staff.find((s) => s.value === view.assigneeId)?.label ?? "—";
  return {
    status: view.status,
    version: view.version,
    assignee: view.assigneeId ? { value: view.assigneeId, label: name } : null,
    members: sortByLabel(staff.filter((s) => memberIds.includes(s.value))),
  };
}

/** "Create", with only what this user may record. */
async function createMenu(actor: ActorContext, locale: string, view: ThreadView) {
  const db = getDb();
  const mayRequest = can(actor, "procurement.request.create");
  const mayTask = can(actor, "projects.task.write") && can(actor, "projects.read");
  const [buyers, workers, department] = await Promise.all([
    mayRequest ? listBuyers(db, actor) : [],
    mayTask ? listStaff(db, actor, { permission: "projects.task.work" }) : [],
    departmentLabeller(locale),
  ]);
  return (
    <MailCreateMenu
      threadId={view.id}
      subject={view.subject}
      today={todayInChisinau(new Date())}
      idle={
        can(actor, "servicing.idle.write") && can(actor, "register.read")
          ? { create: createIdleFromMailAction, search: searchMailElevatorsAction }
          : null
      }
      request={
        mayRequest
          ? {
              create: createRequestFromMailAction,
              buyers: buyers.map((b) => ({ value: b.id, label: b.name })),
            }
          : null
      }
      task={
        mayTask
          ? {
              create: createTaskFromMailAction,
              search: searchMailProjectsAction,
              assignees: sortByLabel(workers.map((s) => ({ value: s.id, label: s.name }))),
              departments: sortByLabel(
                [...new Set(workers.map((s) => s.roleCode))].map((code) => ({
                  value: code,
                  label: department(code),
                })),
              ),
            }
          : null
      }
    />
  );
}
