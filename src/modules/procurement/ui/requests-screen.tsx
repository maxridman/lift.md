"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Alert,
  Button,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  PageHeader,
  StatusBadge,
  type StatusOf,
  Tabs,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { RequestDrawer } from "./request-drawer";
import { REQUEST_TABS, type RequestTab } from "./view";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** One purchase request in the list (serializable, names already resolved). */
export interface RequestRowView {
  id: string;
  number: string;
  status: StatusOf<"purchaseRequest">;
  origin: string;
  /** "Contactor +2". */
  items: string;
  supplier: string | null;
  requester: string;
  neededBy: string | null;
  createdAt: string;
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

/**
 * Purchase requests by status (M4 phase 7, ADR-058). "New Request" shows with
 * procurement.request.create; the service checks again.
 */
export function RequestsScreen({
  tab,
  late = false,
  rows,
  limit,
  canCreate,
  create,
  buyers = [],
  projectsOnly = false,
}: {
  tab: RequestTab;
  /** Only late orders (expected before today), from the overview's link. */
  late?: boolean;
  rows: RequestRowView[];
  limit: number;
  canCreate: boolean;
  create: Action;
  /** Who may buy, for the new request's Buyer (PR G). */
  buyers?: { value: string; label: string }[];
  /** Installation > Material Requests: only requests for projects (PR G). */
  projectsOnly?: boolean;
}) {
  const t = useTranslations("procurement.requests");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useTableUrlState(tableDef);
  const [creating, setCreating] = useState(false);
  const statusLabel = useStatusLabel();
  const columns: SortableColumn<RequestRowView>[] = [
    {
      id: "number",
      header: t("number"),
      card: "title",
      hideable: false,
      nowrap: true,
      sortValue: (r) => r.number,
      cell: (r) => <span className="font-medium numeric">{r.number}</span>,
    },
    {
      id: "origin",
      header: t("origin"),
      card: "subtitle",
      sortValue: (r) => r.origin,
      cell: (r) => r.origin,
    },
    { id: "items", header: t("items"), sortValue: (r) => r.items, cell: (r) => r.items },
    {
      id: "supplier",
      header: t("supplier"),
      sortValue: (r) => r.supplier,
      cell: (r) => r.supplier ?? "—",
    },
    {
      id: "requester",
      header: t("requester"),
      sortValue: (r) => r.requester,
      cell: (r) => r.requester || "—",
    },
    {
      id: "neededBy",
      header: t("neededBy"),
      nowrap: true,
      sortValue: (r) => r.neededBy,
      cell: (r) => (r.neededBy ? <DateText value={r.neededBy} /> : "—"),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (r) => statusLabel("purchaseRequest", r.status),
      cell: (r) => <StatusBadge domain="purchaseRequest" status={r.status} />,
    },
  ];
  return (
    <>
      <PageHeader
        title={projectsOnly ? t("materialsTitle") : t("title")}
        description={projectsOnly ? t("materialsDescription") : t("description")}
        breadcrumbs={[
          { label: tn(projectsOnly ? "groupInstallation" : "groupProcurement") },
          { label: projectsOnly ? t("materialsTitle") : t("title") },
        ]}
        actions={
          // Materials for a project are asked for on the project's page.
          canCreate && !projectsOnly ? (
            <Button
              data-guide="requests.new"
              variant="primary"
              iconLeft={<Plus />}
              onClick={() => setCreating(true)}
            >
              {t("new")}
            </Button>
          ) : null
        }
      />
      <Tabs
        guideId="requests.tab"
        panels={false}
        value={tab}
        onValueChange={(v) => router.push(`${pathname}?tab=${v}`)}
        items={REQUEST_TABS.map((v) => ({ value: v, label: t(`tabs.${v}`), content: null }))}
      />
      {late ? (
        <Alert
          tone="info"
          title={t("lateOnly")}
          action={
            <Link href="/procurement/requests?tab=ordered" className="text-primary hover:underline">
              {t("showAll")}
            </Link>
          }
        />
      ) : null}
      <DataTable
        tableId={`procurement-${projectsOnly ? "materials" : "requests"}-${tab}`}
        label={t(`tabs.${tab}`)}
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(r) => `/procurement/requests/${r.id}`}
        linkAs={Link}
        empty={{ title: t(`empty.${tab}`) }}
      />
      {rows.length >= limit ? (
        <p className="text-label text-text-muted">{t("limited", { count: limit })}</p>
      ) : null}
      {creating ? (
        <RequestDrawer onOpenChange={setCreating} action={create} buyers={buyers} />
      ) : null}
    </>
  );
}
