"use client";

import { Ban, Check } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  type BadgeTone,
  Button,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  PageHeader,
  SchemaFormDrawer,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { chatDecisionSchema } from "../schemas";
import type { TelegramGroup } from "../service/chats";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});

const STATUS_TONE: Record<TelegramGroup["status"], BadgeTone> = {
  pending: "warning",
  approved: "success",
  blocked: "neutral",
};

/**
 * Telegram Groups (M5, ADR-063): the groups the bot was added to. Nothing
 * from a group is kept until an admin approves it with a context
 * (Maintenance: lifts; Installation: projects); Block stops it again.
 */
export function TelegramGroupsScreen({
  groups,
  approve,
  block,
}: {
  groups: TelegramGroup[];
  approve: Action;
  block: Action;
}) {
  const t = useTranslations("telegram.groups");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [approving, setApproving] = useState<TelegramGroup | null>(null);
  const [blocking, setBlocking] = useState<TelegramGroup | null>(null);

  const columns: SortableColumn<TelegramGroup>[] = [
    {
      id: "title",
      header: t("group"),
      card: "title",
      hideable: false,
      sortValue: (g) => g.title,
      cell: (g) => <span className="font-medium">{g.title ?? t("untitled")}</span>,
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (g) => t(`statuses.${g.status}`),
      cell: (g) => <Badge tone={STATUS_TONE[g.status]}>{t(`statuses.${g.status}`)}</Badge>,
    },
    {
      id: "context",
      header: t("context"),
      card: "subtitle",
      sortValue: (g) => (g.context ? t(`contexts.${g.context}`) : null),
      cell: (g) => (g.context ? t(`contexts.${g.context}`) : ""),
    },
    {
      id: "bot",
      header: t("bot"),
      sortValue: (g) => g.botMember,
      cell: (g) =>
        g.botMember === "left" ? (
          <Badge tone="neutral">{t("botLeft")}</Badge>
        ) : g.botMember === "member" && g.status === "approved" && g.context === "maintenance" ? (
          // Bot v2: without "Delete messages" a closed visit's messages stay in the group.
          <Badge tone="warning">{t("botCannotDelete")}</Badge>
        ) : null,
    },
    {
      id: "added",
      header: t("added"),
      nowrap: true,
      sortValue: (g) => g.createdAt,
      cell: (g) => <DateText value={g.createdAt} />,
    },
    {
      id: "actions",
      header: t("actions"),
      align: "end",
      sortable: false,
      cell: (g) => (
        <span className="inline-flex gap-1">
          <Button
            data-guide="telegram.group-approve"
            size="sm"
            variant="ghost"
            iconLeft={<Check />}
            onClick={() => setApproving(g)}
          >
            {g.status === "approved" ? t("changeContext") : t("approve")}
          </Button>
          {g.status !== "blocked" ? (
            <Button
              data-guide="telegram.group-block"
              size="sm"
              variant="ghost"
              iconLeft={<Ban />}
              onClick={() => setBlocking(g)}
            >
              {t("block")}
            </Button>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
      />
      <DataTable
        tableId="telegram-groups"
        label={t("title")}
        columns={columns}
        rows={groups}
        getRowId={(g) => g.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty"), description: t("emptyHint") }}
      />
      {approving ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setApproving(null)}
          formId="telegram-group-approve"
          title={t("approveTitle", { title: approving.title ?? t("untitled") })}
          intro={t("approveIntro")}
          schema={chatDecisionSchema}
          defaults={{ chatId: approving.id, context: approving.context ?? "maintenance" }}
          fields={[
            {
              name: "context",
              label: t("context"),
              kind: "select",
              required: true,
              options: [
                {
                  value: "installation",
                  label: t("contexts.installation"),
                  hint: t("contextHints.installation"),
                },
                {
                  value: "maintenance",
                  label: t("contexts.maintenance"),
                  hint: t("contextHints.maintenance"),
                },
              ],
            },
          ]}
          action={approve}
          success={t("approved")}
        />
      ) : null}
      <ConfirmDialog
        guideId="telegram.group-block-yes"
        open={blocking !== null}
        onOpenChange={(o) => !o && setBlocking(null)}
        title={t("blockTitle")}
        description={t("blockDescription")}
        confirmLabel={t("block")}
        tone="danger"
        onConfirm={async () => {
          if (!blocking) return;
          await run(() => block({ chatId: blocking.id }), t("blocked"));
          setBlocking(null);
        }}
      />
    </>
  );
}
