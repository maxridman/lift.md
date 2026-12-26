"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { Link } from "@/i18n/navigation";
import {
  Badge,
  buttonVariants,
  DataTable,
  type DataTableColumn,
  defineTableState,
  FilterBar,
  PageHeader,
  type QuerySpec,
  runQuery,
  useTableUrlState,
} from "@/ui";

import type { SessionClass } from "../engine/session-policy";

/** A role row handed from the server page (ADR-045). */
export interface RoleRowView {
  code: string;
  label: string;
  isBuiltin: boolean;
  sessionClass: SessionClass;
  permissionCount: number;
  userCount: number;
}

const tableDef = defineTableState({
  sortable: ["name", "users"],
  defaultSort: [{ id: "name", desc: false }],
  filters: {},
  pageSizes: [50, 100],
  defaultPageSize: 50,
});

const spec: QuerySpec<RoleRowView> = {
  id: (r) => r.code,
  search: (r) => r.label,
  sort: { name: (r) => r.label, users: (r) => r.userCount },
  filter: {},
};

export function RolesScreen({ roles }: { roles: RoleRowView[] }) {
  const t = useTranslations("roleAdmin");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(tableDef);
  const page = useMemo(() => runQuery(roles, state, spec), [roles, state]);

  const columns: DataTableColumn<RoleRowView>[] = [
    {
      id: "name",
      header: t("name"),
      sortable: true,
      card: "title",
      hideable: false,
      cell: (r) => r.label,
    },
    {
      id: "type",
      header: t("type"),
      card: "badge",
      cell: (r) => (
        <Badge tone={r.isBuiltin ? "neutral" : "info"}>
          {t(r.isBuiltin ? "builtin" : "custom")}
        </Badge>
      ),
    },
    { id: "signIn", header: t("signIn"), cell: (r) => t(`sessionClasses.${r.sessionClass}`) },
    {
      id: "permissions",
      header: t("permissions"),
      align: "end",
      cell: (r) => <span className="numeric">{r.permissionCount}</span>,
    },
    {
      id: "users",
      header: t("users"),
      sortable: true,
      align: "end",
      cell: (r) => <span className="numeric">{r.userCount}</span>,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description", { count: roles.length })}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("title") }]}
        actions={
          <Link
            data-guide="roles.new"
            href="/admin/roles/new"
            className={buttonVariants({ variant: "primary" })}
          >
            <Plus aria-hidden />
            {t("new")}
          </Link>
        }
      />
      <DataTable
        tableId="admin-roles"
        label={t("title")}
        columns={columns}
        page={page}
        getRowId={(r) => r.code}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(r) => `/admin/roles/${r.code}`}
        linkAs={Link}
        empty={{ title: t("empty") }}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("search")}
            filters={[]}
          />
        }
      />
    </>
  );
}
