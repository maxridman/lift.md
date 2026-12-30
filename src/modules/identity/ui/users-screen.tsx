"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  Avatar,
  Badge,
  Button,
  DataTable,
  defineTableState,
  FilterBar,
  inList,
  PageHeader,
  filterRows,
  sortByLabel,
  StatusBadge,
  type SortableColumn,
  type FilterSpec,
  useTableUrlState,
} from "@/ui";

import { CreateUserDrawer } from "./create-user-drawer";
import type { RoleOption } from "./role-option";

/** Serializable list row (dates as ISO strings) handed from the server page. */
export interface UserRowView {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  image: string | null;
  role: string;
  status: "active" | "invited" | "deactivated";
  /** null when the reader may not see Telegram links. */
  telegramLinked: boolean | null;
}

const tableDef = defineTableState({
  defaultSort: [{ id: "name", desc: false }],
  filters: { role: "multi", status: "multi" },
  pageSizes: [25, 50, 100],
  defaultPageSize: 50,
});

const STATUS_ORDER = { active: 0, invited: 1, deactivated: 2 } as const;

const spec: FilterSpec<UserRowView> = {
  search: (u) => `${u.name} ${u.email} ${u.phoneNumber ?? ""}`,
  filter: {
    role: (u, v) => inList(v, u.role),
    status: (u, v) => inList(v, u.status),
  },
};

export function UsersScreen({ users, roles }: { users: UserRowView[]; roles: RoleOption[] }) {
  const t = useTranslations("users");
  const roleName = new Map(roles.map((r) => [r.value, r.label]));
  const ts = useTranslations("status.user");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(tableDef);
  const [creating, setCreating] = useState(false);
  const found = useMemo(() => filterRows(users, state, spec), [users, state]);

  const columns: SortableColumn<UserRowView>[] = [
    {
      id: "name",
      header: t("name"),
      card: "title",
      hideable: false,
      sortValue: (u) => u.name,
      cell: (u) => (
        <span className="flex items-center gap-2">
          <span aria-hidden="true" className="flex">
            <Avatar name={u.name} src={u.image ?? undefined} size="sm" />
          </span>
          {u.name}
        </span>
      ),
    },
    {
      id: "email",
      header: t("email"),
      card: "subtitle",
      sortValue: (u) => u.email,
      cell: (u) => u.email,
    },
    {
      id: "phone",
      header: t("phone"),
      nowrap: true,
      sortValue: (u) => u.phoneNumber,
      cell: (u) => (u.phoneNumber ? <span className="numeric">{u.phoneNumber}</span> : "—"),
    },
    {
      id: "role",
      header: t("role"),
      sortValue: (u) => roleName.get(u.role) ?? u.role,
      cell: (u) => <Badge>{roleName.get(u.role) ?? u.role}</Badge>,
    },
    ...(users.some((u) => u.telegramLinked !== null)
      ? [
          {
            id: "telegram",
            header: t("telegram"),
            nowrap: true,
            sortValue: (u: UserRowView) => (u.telegramLinked ? 0 : 1),
            cell: (u: UserRowView) => (
              <Badge tone={u.telegramLinked ? "success" : "neutral"}>
                {t(u.telegramLinked ? "telegramLinked" : "telegramNotLinked")}
              </Badge>
            ),
          },
        ]
      : []),
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (u) => STATUS_ORDER[u.status],
      cell: (u) => <StatusBadge domain="user" status={u.status} />,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description", { count: users.length })}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <Button data-guide="users.new" iconLeft={<Plus />} onClick={() => setCreating(true)}>
            {t("new")}
          </Button>
        }
      />
      <DataTable
        tableId="admin-users"
        label={t("title")}
        columns={columns}
        rows={found}
        getRowId={(u) => u.id}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(u) => `/admin/users/${u.id}`}
        linkAs={Link}
        empty={{ title: t("empty") }}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("search")}
            filters={[
              {
                id: "role",
                label: t("role"),
                kind: "multi",
                options: roles,
              },
              {
                id: "status",
                label: t("status"),
                kind: "multi",
                options: sortByLabel(
                  (["active", "invited", "deactivated"] as const).map((s) => ({
                    value: s,
                    label: ts(s),
                  })),
                ),
              },
            ]}
          />
        }
      />
      <CreateUserDrawer open={creating} onOpenChange={setCreating} roles={roles} />
    </>
  );
}
