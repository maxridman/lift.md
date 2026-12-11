"use client";
import { Mail, Pencil, Phone, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  Alert,
  Badge,
  Button,
  buttonVariants,
  Card,
  DateText,
  DescriptionList,
  FinancialSummary,
  KpiCard,
  MoneyText,
  PageHeader,
  PermissionGate,
  StatusBadge,
  Tabs,
  usePermissions,
} from "@/ui";
import { clients, elevators, statements } from "../fixtures";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";

export { previewMarker };

export function ClientDetailScreen({ id }: { id: string }) {
  const t = useTranslations("preview.client");
  const tl = useTranslations("preview.clients");
  const tc = useTranslations("preview.common");
  const te = useTranslations("preview.elevators");
  const tf = useTranslations("preview.finance");
  const permissions = usePermissions();
  const billing = permissions.has("billing.read");
  const receivables = billing || permissions.has("billing.receivables.read");
  const client = clients.find((c) => c.id === id) ?? clients[0]!;
  const own = elevators.filter((e) => e.clientId === client.id);
  const docs = statements.filter((s) => s.clientId === client.id).reverse();
  const latest = docs[0];

  return (
    <>
      <PageHeader
        title={client.name}
        status={<StatusBadge domain="contract" status={client.contractStatus} size="md" />}
        breadcrumbs={[
          { label: tc("register") },
          { label: tl("title"), href: screenHref("clients") },
          { label: client.name },
        ]}
        meta={
          <>
            <span className="numeric">IDNO {client.idno}</span>
            <span>{tl(`kinds.${client.kind}`)}</span>
            <span>{`${client.address}, ${tc(`city.${client.city}`)}`}</span>
          </>
        }
        actions={
          <>
            <PermissionGate permissions={permissions} permission="register.client.write">
              <Link href={screenHref("forms")} className={buttonVariants({ variant: "secondary" })}>
                <Pencil />
                {tc("edit")}
              </Link>
            </PermissionGate>
            <PermissionGate permissions={permissions} permission="register.elevator.write">
              <Button iconLeft={<Plus />}>{te("new")}</Button>
            </PermissionGate>
          </>
        }
      />

      {receivables && client.overdueBani > 0 ? (
        <Alert tone="warning" title={t("overdueTitle")}>
          {t("overdueBody", {
            months: Math.max(1, Math.round(client.overdueBani / client.monthlyFeeBani)),
          })}
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          label={t("elevators")}
          value={own.length}
          hint={t("active", { n: own.filter((e) => e.status !== "decommissioned").length })}
        />
        {billing ? (
          <KpiCard
            label={t("monthlyFee")}
            value={<MoneyText bani={client.monthlyFeeBani} />}
            hint={t(`building.${client.buildingType}`)}
          />
        ) : null}
        {receivables ? (
          <KpiCard
            label={t("outstanding")}
            value={<MoneyText bani={client.outstandingBani} toneNegative={false} />}
            hint={client.overdueBani > 0 ? t("overdueHint") : t("upToDate")}
          />
        ) : null}
        <KpiCard label={t("clientSince")} value={<DateText value={client.createdAt} />} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={t("details")} className="xl:col-span-2">
          <DescriptionList
            columns={2}
            items={[
              { label: t("legalName"), value: client.name, wide: true },
              { label: "IDNO", value: <span className="numeric">{client.idno}</span> },
              { label: "IBAN", value: <span className="break-all numeric">{client.iban}</span> },
              { label: t("bank"), value: client.bank },
              {
                label: t("contractNo"),
                value: `${client.contractNo} · ${t("since")} ${client.contractFrom.split("-").reverse().join(".")}`,
              },
              { label: t("contact"), value: client.contactName },
              {
                label: t("phoneEmail"),
                value: (
                  <span className="flex flex-col gap-0.5">
                    <a
                      href={`tel:${client.phone.replace(/\s/g, "")}`}
                      className="inline-flex min-h-6 items-center gap-1.5 text-primary underline underline-offset-4"
                    >
                      <Phone aria-hidden="true" className="size-3.5" />
                      {client.phone}
                    </a>
                    <a
                      href={`mailto:${client.email}`}
                      className="inline-flex min-h-6 items-center gap-1.5 text-primary underline underline-offset-4"
                    >
                      <Mail aria-hidden="true" className="size-3.5" />
                      {client.email}
                    </a>
                  </span>
                ),
              },
            ]}
          />
        </Card>
        {billing && latest ? (
          <Card title={t("lastStatement", { period: latest.period })} description={latest.number}>
            <FinancialSummary
              rows={[
                { label: t("net"), bani: latest.netBani },
                { label: latest.vatBani ? t("vat20") : t("vatExempt"), bani: latest.vatBani },
                { label: t("total"), bani: latest.totalBani, emphasis: true },
                { label: t("paid"), bani: latest.paidBani, tone: "success" },
                {
                  label: t("due"),
                  bani: latest.totalBani - latest.paidBani,
                  emphasis: true,
                  tone: latest.totalBani > latest.paidBani ? "danger" : "default",
                },
              ]}
            />
          </Card>
        ) : null}
      </div>

      <Tabs
        items={[
          {
            value: "elevators",
            label: t("tabs.elevators"),
            count: own.length,
            content: (
              <Card padding="none">
                <ul className="divide-y divide-border">
                  {own.map((e) => (
                    <li
                      key={e.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-card py-3"
                    >
                      <div className="flex min-w-0 flex-col">
                        <Link
                          href={screenHref(`elevators/${e.id}`)}
                          className="font-medium text-text numeric underline underline-offset-4 hover:text-primary"
                        >
                          {e.code}
                        </Link>
                        <span className="text-secondary text-text-muted">
                          {`${e.address}, ${te("entrance", { n: e.entrance })} · ${e.manufacturer} ${e.model}`}
                        </span>
                      </div>
                      <div className="flex items-center gap-4">
                        {billing ? (
                          <MoneyText bani={e.monthlyFeeBani} className="text-body" />
                        ) : null}
                        <StatusBadge domain="elevator" status={e.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              </Card>
            ),
          },
          ...(billing
            ? [
                {
                  value: "statements",
                  label: t("tabs.statements"),
                  count: docs.length,
                  content: (
                    <Card padding="none">
                      <div className="overflow-x-auto">
                        <table className="w-full text-table">
                          <caption className="sr-only">{t("tabs.statements")}</caption>
                          <thead className="bg-surface-muted text-table-head text-text-muted">
                            <tr>
                              <th scope="col" className="h-control-md px-4 text-start">
                                {tf("number")}
                              </th>
                              <th scope="col" className="px-3 text-start">
                                {tf("period")}
                              </th>
                              <th scope="col" className="px-3 text-end">
                                {tf("total")}
                              </th>
                              <th scope="col" className="px-3 text-start">
                                {tf("status")}
                              </th>
                              <th scope="col" className="px-4 text-start">
                                {tf("payment")}
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {docs.map((s) => (
                              <tr key={s.id} className="h-row-comfortable border-t border-border">
                                <td className="px-4 numeric">{s.number}</td>
                                <td className="px-3 numeric">
                                  {s.period.split("-").reverse().join(".")}
                                </td>
                                <td className="px-3 text-end">
                                  <MoneyText bani={s.totalBani} />
                                </td>
                                <td className="px-3">
                                  <StatusBadge domain="statementVersion" status={s.status} />
                                </td>
                                <td className="px-4">
                                  <StatusBadge domain="payment" status={s.payment} />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </Card>
                  ),
                },
              ]
            : []),
          {
            value: "contacts",
            label: t("tabs.contacts"),
            content: (
              <Card>
                <ul className="flex flex-col gap-3">
                  <li className="flex flex-wrap items-center gap-3">
                    <span className="text-body text-text">{client.contactName}</span>
                    <Badge tone="primary">{t("primaryContact")}</Badge>
                    <span className="text-secondary text-text-muted">{client.phone}</span>
                  </li>
                </ul>
              </Card>
            ),
          },
        ]}
      />
    </>
  );
}
