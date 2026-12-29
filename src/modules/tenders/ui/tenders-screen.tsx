"use client";

import { ExternalLink, Settings } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo } from "react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import {
  buttonVariants,
  DataTable,
  type SortableColumn,
  DateText,
  defineTableState,
  FilterBar,
  PageHeader,
  type FilterSpec,
  filterRows,
  StatusBadge,
  Tabs,
  useTableUrlState,
  useStatusLabel,
} from "@/ui";

import { daysUntil, TENDER_TABS } from "../engine/tenders";
import { TenderValue } from "./tender-value";
import { mtenderUrl, type TenderRowView, type TenderTab } from "./view";

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [50, 200],
  defaultPageSize: 50,
});

const spec: FilterSpec<TenderRowView> = {
  search: (r) => `${r.title} ${r.buyer ?? ""} ${r.region ?? ""} ${r.ocid}`,
  filter: {},
};

/**
 * Projects > Procurement > Tenders (ADR-095): MTender tenders for
 * elevators, escalators, travelators and lifting platforms, as suggestions
 * the procurement department accepts or declines. Rows open the tender.
 */
export function TendersScreen({
  tab,
  rows,
  counts,
  limit,
  now,
  canSettings,
}: {
  tab: TenderTab;
  rows: TenderRowView[];
  counts: Record<TenderTab, number>;
  limit: number;
  /** The page's time, so days left match the server's tab split. */
  now: string;
  canSettings: boolean;
}) {
  const t = useTranslations("tenders");
  const tn = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useTableUrlState(tableDef);
  const found = useMemo(() => filterRows(rows, state, spec), [rows, state]);
  const nowAt = new Date(now);

  const daysLeft = (deadline: string | null) => {
    if (!deadline) return null;
    const days = daysUntil(new Date(deadline), nowAt);
    return days >= 0 ? t("daysLeft", { count: days }) : null;
  };

  const statusLabel = useStatusLabel();
  const columns: SortableColumn<TenderRowView>[] = [
    {
      id: "title",
      header: t("tender"),
      card: "title",
      hideable: false,
      sortValue: (r) => r.title,
      cell: (r) => <span className="line-clamp-2 font-medium">{r.title}</span>,
    },
    {
      id: "buyer",
      header: t("buyer"),
      card: "subtitle",
      sortValue: (r) => r.buyer,
      cell: (r) => r.buyer ?? "—",
    },
    { id: "region", header: t("region"), sortValue: (r) => r.region, cell: (r) => r.region ?? "—" },
    {
      id: "value",
      header: t("value"),
      align: "end",
      nowrap: true,
      sortValue: (r) => r.valueBani,
      cell: (r) => <TenderValue bani={r.valueBani} currency={r.currency} />,
    },
    {
      id: "deadline",
      header: t("bidDeadline"),
      nowrap: true,
      sortValue: (r) => r.bidDeadline,
      cell: (r) =>
        r.bidDeadline ? (
          <span className="flex flex-col">
            <DateText value={r.bidDeadline} format="datetime" />
            {tab === "suggestions" || tab === "participating" ? (
              <span className="text-label text-text-muted">{daysLeft(r.bidDeadline)}</span>
            ) : null}
          </span>
        ) : (
          "—"
        ),
    },
    {
      id: "cpv",
      header: t("cpv"),
      nowrap: true,
      sortValue: (r) => r.cpv,
      cell: (r) => r.cpv ?? "—",
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (r) =>
        r.bidStatus ? statusLabel("tenderBid", r.bidStatus) : statusLabel("tender", r.decision),
      cell: (r) =>
        r.bidStatus ? (
          <StatusBadge domain="tenderBid" status={r.bidStatus} />
        ) : (
          <StatusBadge domain="tender" status={r.decision} />
        ),
    },
    ...(tab === "participating"
      ? [
          {
            id: "lead",
            header: t("lead"),
            sortValue: (r: TenderRowView) => r.lead,
            cell: (r: TenderRowView) => r.lead ?? "—",
          },
        ]
      : []),
    ...(tab === "declined"
      ? [
          {
            id: "reason",
            header: t("declineReason"),
            sortValue: (r: TenderRowView) =>
              r.declineReason ? t(`reasons.${r.declineReason}`) : null,
            cell: (r: TenderRowView) => (r.declineReason ? t(`reasons.${r.declineReason}`) : "—"),
          },
        ]
      : []),
    {
      id: "source",
      header: t("onMtender"),
      nowrap: true,
      sortable: false as const,
      cell: (r) => (
        <a
          href={mtenderUrl(r.ocid)}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="relative z-10 inline-flex items-center gap-1 text-primary hover:underline"
          aria-label={t("openOnMtenderFor", { title: r.title })}
        >
          <ExternalLink className="size-4" aria-hidden />
          MTender
        </a>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupProcurement") }, { label: t("title") }]}
        actions={
          canSettings ? (
            <Link
              href="/procurement/tenders/settings"
              className={buttonVariants({ variant: "secondary" })}
            >
              <Settings aria-hidden />
              {t("settings.title")}
            </Link>
          ) : null
        }
      />
      <Tabs
        guideId="tenders.tab"
        panels={false}
        value={tab}
        onValueChange={(v) => router.push(`${pathname}?tab=${v}`)}
        items={TENDER_TABS.map((v) => ({
          value: v,
          label: t(`tabs.${v}`),
          count: counts[v],
          content: null,
        }))}
      />
      <DataTable
        tableId={`tenders-${tab}`}
        label={t(`tabs.${tab}`)}
        columns={columns}
        rows={found}
        getRowId={(r) => r.id}
        state={state}
        onStateChange={setState}
        status="ready"
        rowHref={(r) => `/procurement/tenders/${r.id}`}
        linkAs={Link}
        empty={{ title: t(`empty.${tab}`), description: t(`emptyHint.${tab}`) }}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("search")}
            filters={[]}
          />
        }
      />
      {rows.length >= limit ? (
        <p className="text-label text-text-muted">{t("limited", { count: limit })}</p>
      ) : null}
    </>
  );
}
