"use client";

import { Unlink } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  DateText,
  defineTableState,
  PageHeader,
  Tabs,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import type { Team, TelegramUser } from "../service/links";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const tableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});

type TabId = Team | "other";

/**
 * Telegram Users (F12, Max 2026-12-13): staff who linked their Telegram
 * account, by team (Maintenance, Installation; a person can be in both).
 * Admins (telegram.chats.manage) can unlink an account.
 */
export function TelegramUsersScreen({
  users,
  roleLabels,
  unlink,
}: {
  users: TelegramUser[];
  roleLabels: Record<string, string>;
  /** Present only for admins. */
  unlink?: Action;
}) {
  const t = useTranslations("telegram.users");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [tab, setTab] = useState<TabId>("maintenance");
  const [unlinking, setUnlinking] = useState<TelegramUser | null>(null);

  const inTab = (u: TelegramUser) =>
    tab === "other" ? u.teams.length === 0 : u.teams.includes(tab);
  const count = (id: TabId) =>
    users.filter((u) => (id === "other" ? u.teams.length === 0 : u.teams.includes(id))).length;

  const columns: DataTableColumn<TelegramUser>[] = [
    {
      id: "name",
      header: t("name"),
      card: "title",
      hideable: false,
      cell: (u) => <span className="font-medium">{u.name}</span>,
    },
    {
      id: "role",
      header: t("role"),
      card: "subtitle",
      cell: (u) => roleLabels[u.roleCode] ?? u.roleCode,
    },
    {
      id: "telegram",
      header: t("telegram"),
      cell: (u) => (
        <span>
          {u.tgName}
          {u.tgUsername ? <span className="text-text-muted"> @{u.tgUsername}</span> : null}
        </span>
      ),
    },
    {
      id: "groups",
      header: t("groups"),
      cell: (u) => (
        <span className="inline-flex flex-wrap gap-1">
          {u.groups.map((g) => (
            <Badge key={g} tone="neutral">
              {g}
            </Badge>
          ))}
        </span>
      ),
    },
    {
      id: "linked",
      header: t("linked"),
      nowrap: true,
      cell: (u) => <DateText value={u.linkedAt} />,
    },
    {
      id: "lastSeen",
      header: t("lastSeen"),
      nowrap: true,
      cell: (u) => (u.lastSeenAt ? <DateText value={u.lastSeenAt} format="relative" /> : ""),
    },
    ...(unlink
      ? [
          {
            id: "actions",
            header: t("actions"),
            align: "end" as const,
            cell: (u: TelegramUser) => (
              <Button
                data-guide="telegram.unlink"
                size="sm"
                variant="ghost"
                iconLeft={<Unlink />}
                onClick={() => setUnlinking(u)}
              >
                {t("unlink")}
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
      />
      <Tabs<TabId>
        value={tab}
        onValueChange={setTab}
        panels={false}
        items={(["maintenance", "installation", "other"] as const).map((id) => ({
          value: id,
          label: t(`teams.${id}`),
          count: count(id),
        }))}
      />
      <DataTable
        tableId="telegram-users"
        label={t("title")}
        columns={columns}
        page={{ items: users.filter(inTab), nextCursor: null }}
        getRowId={(u) => u.userId}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty"), description: t("emptyHint") }}
      />
      {unlink ? (
        <ConfirmDialog
          guideId="telegram.unlink-yes"
          open={unlinking !== null}
          onOpenChange={(o) => !o && setUnlinking(null)}
          title={t("unlinkTitle", { name: unlinking?.name ?? "" })}
          description={t("unlinkDescription")}
          confirmLabel={t("unlink")}
          tone="danger"
          onConfirm={async () => {
            if (!unlinking) return;
            await run(() => unlink({ userId: unlinking.userId }), t("unlinked"));
            setUnlinking(null);
          }}
        />
      ) : null}
    </>
  );
}
