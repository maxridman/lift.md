"use client";

import { Plus, UserMinus, UserPlus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { z } from "zod";

import {
  Alert,
  Button,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  SchemaFormDrawer,
  SearchableSelect,
} from "@/ui";

import { MailboxCard } from "./mailbox-card";
import type { MailMode, SharedInboxItem } from "./types";
import { type MailAction, useMailAction } from "./use-mail-action";

type Action<T = unknown> = MailAction<T>;

/** The form's own shape; the service validates again. */
const connectSharedForm = z.object({
  address: z.email().max(254),
  displayName: z.string().trim().max(120).optional(),
});

/**
 * Shared Inboxes (Administration, `mail.inbox.manage`; M9, ADR-065): connect a
 * real Workspace mailbox such as office@ with Google, then choose who reads
 * it. Only members see its mail, a Global Admin included.
 */
export function SharedInboxesScreen({
  mode,
  inboxes,
  staff,
  connect,
  pause,
  disconnect,
  addMember,
  removeMember,
}: {
  mode: MailMode;
  inboxes: SharedInboxItem[];
  /** People who may read shared inboxes (`mail.inbox.read`), by name. */
  staff: { id: string; name: string }[];
  connect: Action<{ url: string }>;
  pause: Action;
  disconnect: Action;
  addMember: Action;
  removeMember: Action;
}) {
  const t = useTranslations("mail.inboxes");
  const tn = useTranslations("nav");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Record<string, string | null>>({});
  const { busy, run, connectAndGo } = useMailAction();
  const nameOf = new Map(staff.map((s) => [s.id, s.name]));

  const reconnect = (inbox: SharedInboxItem) => () =>
    connectAndGo(connect, {
      kind: "shared",
      address: inbox.address,
      displayName: inbox.displayName ?? undefined,
    });

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <Button
            data-guide="inboxes.connect"
            iconLeft={<Plus />}
            disabled={mode === "off"}
            onClick={() => setOpen(true)}
          >
            {t("connect")}
          </Button>
        }
      />
      <div className="flex flex-col gap-section">
        {mode === "off" ? <Alert tone="info" title={t("off")} /> : null}
        {mode === "fake" ? <Alert tone="warning" title={t("fakeMode")} /> : null}
        {inboxes.length === 0 ? (
          <Card>
            <EmptyState title={t("empty")} description={t("emptyHint")} />
          </Card>
        ) : (
          inboxes.map((inbox) => {
            const candidates = staff
              .filter((s) => !inbox.memberIds.includes(s.id))
              .map((s) => ({ value: s.id, label: s.name }));
            return (
              <MailboxCard
                key={inbox.id}
                mailbox={inbox}
                title={inbox.displayName ?? inbox.address}
                pause={pause}
                disconnect={disconnect}
                reconnect={mode === "off" ? undefined : reconnect(inbox)}
              >
                <section aria-label={t("members")} className="flex flex-col gap-3">
                  <h3 className="text-sm font-semibold">{t("members")}</h3>
                  {inbox.memberIds.length === 0 ? (
                    <p className="text-sm text-text-muted">{t("noMembers")}</p>
                  ) : (
                    <ul className="flex flex-col divide-y divide-border">
                      {inbox.memberIds.map((id) => (
                        <li key={id} className="flex items-center justify-between gap-2 py-2">
                          <span>{nameOf.get(id) ?? t("formerUser")}</span>
                          <IconButton
                            label={t("removeMember")}
                            variant="ghost"
                            disabled={busy}
                            onClick={() =>
                              void run(removeMember, { mailboxId: inbox.id, userId: id })
                            }
                          >
                            <UserMinus />
                          </IconButton>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="min-w-64 flex-1">
                      <SearchableSelect
                        aria-label={t("addMember")}
                        options={candidates}
                        value={picked[inbox.id] ?? null}
                        onChange={(v) => setPicked((p) => ({ ...p, [inbox.id]: v }))}
                        placeholder={t("pickPerson")}
                        disabled={busy || candidates.length === 0}
                      />
                    </div>
                    <Button
                      variant="secondary"
                      iconLeft={<UserPlus />}
                      disabled={busy || !picked[inbox.id]}
                      onClick={() =>
                        void run(addMember, { mailboxId: inbox.id, userId: picked[inbox.id] }).then(
                          (ok) => ok && setPicked((p) => ({ ...p, [inbox.id]: null })),
                        )
                      }
                    >
                      {t("addMember")}
                    </Button>
                  </div>
                </section>
              </MailboxCard>
            );
          })
        )}
      </div>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="mail-connect-shared"
          title={t("connect")}
          intro={t("connectIntro")}
          submitLabel={t("continueToGoogle")}
          schema={connectSharedForm}
          defaults={{ address: "", displayName: "" }}
          fields={[
            { name: "address", label: t("address"), required: true, hint: t("addressHint") },
            { name: "displayName", label: t("name") },
          ]}
          action={(values) => {
            const v = values as z.infer<typeof connectSharedForm>;
            return connect({
              kind: "shared",
              address: v.address,
              displayName: v.displayName || undefined,
            });
          }}
          success={t("redirecting")}
          onDone={(data) => window.location.assign(data.url)}
        />
      ) : null}
    </>
  );
}
