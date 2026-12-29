"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import {
  DataTable,
  type DataTableColumn,
  DateText,
  FilterBar,
  PageHeader,
  useTableUrlState,
} from "@/ui";

import type { AuditModule } from "../service/audit";
import { auditTableDef, entityHref } from "./audit-table";

/** One entry ready for the browser: names resolved, no before/after values. */
export interface AuditRowView {
  id: string;
  at: string;
  /** Who acted: a person in the CRM, the system (worker, CLI) or a Telegram message. */
  actorType: "user" | "system" | "telegram";
  /** The person's name; null for the system or a user no longer found. */
  by: string | null;
  onBehalfOf: string | null;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
}

export interface AuditScreenProps {
  page: { items: AuditRowView[]; nextCursor: string | null };
  people: readonly { value: string; label: string }[];
  modules: readonly AuditModule[];
}

/**
 * Administration > Audit (plan audit-log-page): every recorded change and
 * download, newest first unless sorted by a column, filtered by person, module,
 * period and text.
 * The server page fetches each filter state from the URL.
 */
export function AuditScreen({ page, people, modules }: AuditScreenProps) {
  const t = useTranslations("audit");
  const tn = useTranslations("nav");
  const [state, setState, pending] = useTableUrlState(auditTableDef);

  const actionLabel = (action: string) => {
    const key = `actions.${action.replaceAll(".", "_")}`;
    return t.has(key) ? t(key) : action;
  };
  const entityLabel = (type: string) => {
    const key = `entities.${type}`;
    return t.has(key) ? t(key) : type;
  };
  const who = (r: AuditRowView) => {
    if (r.actorType === "user") return r.by ?? t("page.formerUser");
    if (r.actorType === "telegram")
      return r.by ? t("page.viaTelegram", { name: r.by }) : "Telegram";
    return r.onBehalfOf ? t("systemFor", { name: r.onBehalfOf }) : t("system");
  };

  const columns: DataTableColumn<AuditRowView>[] = [
    {
      id: "at",
      header: t("page.when"),
      sortable: true,
      nowrap: true,
      card: "subtitle",
      hideable: false,
      cell: (r) => <DateText value={r.at} format="datetime" />,
    },
    { id: "who", header: t("page.who"), sortable: true, card: "title", hideable: false, cell: who },
    {
      id: "action",
      header: t("page.action"),
      sortable: true,
      card: "badge",
      cell: (r) => <span title={r.action}>{actionLabel(r.action)}</span>,
    },
    {
      id: "entity",
      header: t("page.object"),
      sortable: true,
      cell: (r) => {
        const href = entityHref(r.entityType, r.entityId);
        const label = entityLabel(r.entityType);
        return (
          <span className="flex flex-col">
            {href ? (
              <Link href={href} className="text-primary hover:underline">
                {label}
              </Link>
            ) : (
              <span>{label}</span>
            )}
            <span className="text-xs break-all text-text-muted">{r.entityId}</span>
          </span>
        );
      },
    },
    {
      id: "reason",
      header: t("page.note"),
      sortable: true,
      cell: (r) => (r.reason ? <span className="break-words">{r.reason}</span> : "—"),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("page.title")}
        description={t("page.description")}
        breadcrumbs={[{ label: tn("groupAdmin") }, { label: t("page.title") }]}
      />
      <DataTable
        tableId="audit-log"
        label={t("page.title")}
        columns={columns}
        page={page}
        singleSort
        getRowId={(r) => r.id}
        state={state}
        onStateChange={setState}
        status={pending ? "loading" : "ready"}
        empty={{ title: t("page.empty"), description: t("page.emptyHint") }}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("page.search")}
            filters={[
              { id: "actor", label: t("page.who"), kind: "single", options: people },
              {
                id: "module",
                label: t("page.module"),
                kind: "multi",
                options: modules.map((m) => ({ value: m, label: t(`modules.${m}`) })),
              },
              { id: "period", label: t("page.period"), kind: "dateRange" },
            ]}
          />
        }
      />
    </>
  );
}
