"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { Link } from "@/i18n/navigation";
import {
  Badge,
  Button,
  DataTable,
  defineTableState,
  FilterBar,
  inList,
  PageHeader,
  runQuery,
  sortByLabel,
  StatusBadge,
  type DataTableColumn,
  type QuerySpec,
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
  role: string;
  status: "active" | "invited" | "deactivated";
}

const tableDef = defineTableState({
  sortable: ["name", "email", "role", "status"],
  defaultSort: [{ id: "name", desc: false }],
  filters: { role: "multi", status: "multi" },
  pageSizes: [25, 50, 100],
  defaultPageSize: 50,
});

const STATUS_ORDER = { active: 0, invited: 1, deactivated: 2 } as const;

const spec: QuerySpec<UserRowView> = {
  id: (u) => u.id,
  search: (u) => `${u.name} ${u.email} ${u.phoneNumber ?? ""}`,
  sort: {
    name: (u) => u.name,
    email: (u) => u.email,
    role: (u) => u.role,
    status: (u) => STATUS_ORDER[u.status],
  },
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
  const page = useMemo(() => runQuery(users, state, spec), [users, state]);

  const columns: DataTableColumn<UserRowView>[] = [
    {
      id: "name",
      header: t("name"),
      sortable: true,
      card: "title",
      hideable: false,
      cell: (u) => u.name,
    },
    { id: "email", header: t("email"), sortable: true, card: "subtitle", cell: (u) => u.email },
    {
      id: "phone",
      header: t("phone"),
      nowrap: true,
      cell: (u) => (u.phoneNumber ? <span className="numeric">{u.phoneNumber}</span> : "—"),
    },
    {
      id: "role",
      header: t("role"),
      sortable: true,
      cell: (u) => <Badge>{roleName.get(u.role) ?? u.role}</Badge>,
    },
    {
      id: "status",
      header: t("status"),
      sortable: true,
      card: "badge",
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
        page={page}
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
