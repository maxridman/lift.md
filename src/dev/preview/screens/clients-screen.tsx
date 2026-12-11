"use client";
import { Download, Plus, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  Badge,
  Button,
  buttonVariants,
  DataTable,
  FilterBar,
  MoneyText,
  PageHeader,
  PermissionGate,
  StatusBadge,
  usePermissions,
  useTableUrlState,
  type DataTableColumn,
} from "@/ui";
import { countQuery } from "../data-source";
import { clients, clientSpec, clientTableDef, type PreviewClient } from "../fixtures";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";
import { usePreviewQuery } from "../use-preview-query";

export { previewMarker };

export function ClientsScreen() {
  const t = useTranslations("preview.clients");
  const tc = useTranslations("preview.common");
  const tContract = useTranslations("status.contract");
  const permissions = usePermissions();
  const money = permissions.has("billing.read") || permissions.has("billing.receivables.read");
  const [state, setState] = useTableUrlState(clientTableDef);
  const { status, page, error, retry } = usePreviewQuery(clients, state, clientSpec);
  const total = countQuery(clients, state, clientSpec);

  const columns: DataTableColumn<PreviewClient>[] = [
    {
      id: "name",
      header: t("name"),
      sortable: true,
      card: "title",
      hideable: false,
      cell: (c) => (
        <span className="block max-w-80 truncate" title={c.name}>
          {c.name}
        </span>
      ),
    },
    {
      id: "idno",
      nowrap: true,
      header: t("idno"),
      sortable: true,
      cell: (c) => <span className="numeric">{c.idno}</span>,
      card: "subtitle",
    },
    {
      id: "kind",
      header: t("kind"),
      cell: (c) => <Badge>{t(`kinds.${c.kind}`)}</Badge>,
      card: "hidden",
    },
    { id: "city", header: tc("cityLabel"), sortable: true, cell: (c) => tc(`city.${c.city}`) },
    {
      id: "elevators",
      header: t("elevators"),
      sortable: true,
      align: "end",
      cell: (c) => c.elevatorCount,
    },
    ...(permissions.has("billing.read")
      ? [
          {
            id: "fee",
            header: t("monthlyFee"),
            sortable: true,
            align: "end" as const,
            cell: (c: PreviewClient) => <MoneyText bani={c.monthlyFeeBani} />,
          },
        ]
      : []),
    ...(money
      ? [
          {
            id: "outstanding",
            header: t("outstanding"),
            sortable: true,
            align: "end" as const,
            card: "badge" as const,
            cell: (c: PreviewClient) =>
              c.outstandingBani === 0 ? (
                <span className="text-text-subtle">—</span>
              ) : (
                <MoneyText
                  bani={c.outstandingBani}
                  className={c.overdueBani > 0 ? "text-danger" : undefined}
                />
              ),
          },
        ]
      : []),
    {
      id: "contract",
      nowrap: true,
      header: t("contract"),
      cell: (c) => <StatusBadge domain="contract" status={c.contractStatus} />,
    },
    { id: "contact", header: t("contact"), cell: (c) => c.contactName, defaultHidden: true },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description", { count: clients.length })}
        breadcrumbs={[{ label: tc("register") }, { label: t("title") }]}
        actions={
          <>
            <PermissionGate permissions={permissions} permission="register.import">
              <Button variant="secondary" iconLeft={<Upload />}>
                {t("import")}
              </Button>
            </PermissionGate>
            <Button variant="secondary" iconLeft={<Download />}>
              {tc("export")}
            </Button>
            <PermissionGate permissions={permissions} permission="register.client.write">
              <Link href={screenHref("forms")} className={buttonVariants()}>
                <Plus />
                {t("new")}
              </Link>
            </PermissionGate>
          </>
        }
      />
      <DataTable
        tableId="preview-clients"
        label={t("title")}
        columns={columns}
        page={page}
        getRowId={(c) => c.id}
        state={state}
        onStateChange={setState}
        status={status}
        error={error}
        onRetry={retry}
        rowHref={(c) => screenHref(`clients/${c.id}`)}
        linkAs={Link}
        summary={tc("totalRows", { count: total })}
        bulkActions={[
          { id: "export", label: tc("exportSelected"), icon: <Download />, onRun: () => undefined },
        ]}
        toolbar={
          <FilterBar
            state={state}
            onStateChange={setState}
            searchPlaceholder={t("search")}
            filters={[
              {
                id: "city",
                label: tc("cityLabel"),
                kind: "multi",
                options: (["chisinau", "balti"] as const).map((c) => ({
                  value: c,
                  label: tc(`city.${c}`),
                })),
              },
              {
                id: "kind",
                label: t("kind"),
                kind: "multi",
                options: (["ascp", "srl", "ip"] as const).map((k) => ({
                  value: k,
                  label: t(`kinds.${k}`),
                })),
              },
              {
                id: "contract",
                label: t("contract"),
                kind: "multi",
                options: (["draft", "active", "terminated"] as const).map((k) => ({
                  value: k,
                  label: tContract(k),
                })),
              },
              ...(money
                ? [
                    {
                      id: "debt",
                      label: t("debt"),
                      kind: "boolean" as const,
                      trueLabel: t("withDebt"),
                      falseLabel: t("noDebt"),
                    },
                  ]
                : []),
            ]}
          />
        }
      />
    </>
  );
}
