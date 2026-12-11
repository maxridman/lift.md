"use client";
import {
  AlertTriangle,
  ArrowUpDown,
  Building2,
  CircleAlert,
  FileWarning,
  PauseCircle,
  Send,
  Wallet,
  Wrench,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import {
  Alert,
  BarChart,
  Card,
  DateText,
  DonutChart,
  KpiCard,
  LineChart,
  MoneyText,
  PageHeader,
  Timeline,
  usePermissions,
} from "@/ui";
import {
  clients,
  elevators,
  idlePeriods,
  monthlyFinance,
  partRequests,
  statements,
} from "../fixtures";
import { previewMarker } from "../marker";
import { screenHref } from "../preview-shell";
import { useMonthLabel } from "./finance-screen";

export { previewMarker };

export function DashboardScreen({ userName }: { userName: string }) {
  const t = useTranslations("preview.dashboard");
  const ts = useTranslations("status.elevator");
  const month = useMonthLabel();
  const p = usePermissions();
  const billing = p.has("billing.read");
  const servicing = p.has("servicing.read");

  const active = elevators.filter((e) => e.status === "active").length;
  const idle = elevators.filter((e) => e.status === "idle").length;
  const decommissioned = elevators.filter((e) => e.status === "decommissioned").length;
  const nov = statements.filter((s) => s.period === "2026-11");
  const billed = nov.reduce((a, s) => a + s.totalBani, 0);
  const overdue = statements
    .filter((s) => s.payment === "overdue")
    .reduce((a, s) => a + s.totalBani - s.paidBani, 0);
  const overdueClients = clients.filter((c) => c.overdueBani > 0).length;
  const awaitingIdle = idlePeriods.filter((x) => x.status === "reported");
  const rejected = nov.filter((s) => s.status === "rejected");
  const pendingParts = partRequests.filter((x) => x.status === "requested");

  const attention = [
    ...(servicing
      ? awaitingIdle.slice(0, 3).map((x) => ({
          id: x.id,
          icon: <PauseCircle />,
          tone: "warning" as const,
          title: t("attentionIdle", { code: x.elevatorCode }),
          meta: x.address,
          href: screenHref("servicing"),
        }))
      : []),
    ...(billing
      ? rejected.slice(0, 2).map((s) => ({
          id: s.id,
          icon: <FileWarning />,
          tone: "danger" as const,
          title: t("attentionRejected", { number: s.number }),
          meta: s.clientName,
          href: screenHref("finance"),
        }))
      : []),
    ...(servicing && pendingParts.length
      ? [
          {
            id: "parts",
            icon: <Wrench />,
            tone: "neutral" as const,
            title: t("attentionParts", { n: pendingParts.length }),
            meta: t("attentionPartsMeta"),
            href: screenHref("servicing"),
          },
        ]
      : []),
  ];

  return (
    <>
      <PageHeader
        title={t("greeting", { name: userName.split(" ")[0] ?? userName })}
        description={
          <>
            {t("subtitle")} · <DateText value="2026-12-11" />
          </>
        }
      />

      {!billing && !servicing ? (
        <Alert tone="info" title={t("limitedTitle")}>
          {t("limitedBody")}
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <KpiCard
          label={t("kpiElevators")}
          value={active + idle}
          icon={<ArrowUpDown />}
          hint={t("kpiElevatorsHint", { n: clients.length })}
          href={screenHref("elevators")}
          linkAs={Link}
        />
        {servicing || p.has("register.read") ? (
          <KpiCard
            label={t("kpiIdle")}
            value={idle}
            icon={<PauseCircle />}
            hint={servicing ? t("kpiIdleHint", { n: awaitingIdle.length }) : undefined}
            href={`${screenHref("elevators")}?f.status=idle`}
            linkAs={Link}
          />
        ) : null}
        {billing ? (
          <>
            <KpiCard
              label={t("kpiBilled", { period: month("2026-11") })}
              value={<MoneyText bani={billed} />}
              icon={<Wallet />}
              delta={{ text: "+2,1 %", direction: "up", good: true }}
              href={screenHref("finance")}
              linkAs={Link}
            />
            <KpiCard
              label={t("kpiOverdue")}
              value={<MoneyText bani={overdue} toneNegative={false} />}
              icon={<AlertTriangle />}
              hint={t("kpiOverdueHint", { n: overdueClients })}
              href={`${screenHref("finance")}?f.payment=overdue`}
              linkAs={Link}
            />
          </>
        ) : (
          <>
            <KpiCard
              label={t("kpiClients")}
              value={clients.length}
              icon={<Building2 />}
              href={screenHref("clients")}
              linkAs={Link}
            />
            {servicing ? (
              <KpiCard
                label={t("kpiParts")}
                value={pendingParts.length}
                icon={<Wrench />}
                href={screenHref("servicing")}
                linkAs={Link}
              />
            ) : null}
          </>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        {billing ? (
          <Card
            title={t("chartBilling")}
            description={t("chartBillingHint")}
            className="xl:col-span-2"
          >
            <BarChart
              label={t("chartBilling")}
              data={monthlyFinance.map((m) => ({
                month: month(m.month),
                billed: m.billed,
                collected: m.collected,
              }))}
              categoryKey="month"
              series={[
                { key: "billed", label: t("billed") },
                { key: "collected", label: t("collected") },
              ]}
              format="money"
              height={260}
            />
          </Card>
        ) : servicing ? (
          <Card title={t("chartIdle")} description={t("chartIdleHint")} className="xl:col-span-2">
            <LineChart
              label={t("chartIdle")}
              data={monthlyFinance.map((m) => ({ month: month(m.month), idleDays: m.idleDays }))}
              categoryKey="month"
              series={[{ key: "idleDays", label: t("idleDays") }]}
              height={260}
            />
          </Card>
        ) : null}
        <Card
          title={t("fleet")}
          description={t("fleetHint")}
          className={!billing && !servicing ? "xl:col-span-3" : undefined}
        >
          <DonutChart
            label={t("fleet")}
            centerLabel={String(elevators.length)}
            data={[
              { key: "active", label: ts("active"), value: active },
              { key: "idle", label: ts("idle"), value: idle },
              { key: "decommissioned", label: ts("decommissioned"), value: decommissioned },
            ]}
          />
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={t("attention")} description={t("attentionHint")} padding="none">
          {attention.length ? (
            <ul className="divide-y divide-border">
              {attention.map((a) => (
                <li key={a.id}>
                  <Link
                    href={a.href}
                    className="flex items-center gap-3 px-card py-3 hover:bg-surface-hover"
                  >
                    <span
                      aria-hidden="true"
                      className={
                        a.tone === "danger"
                          ? "flex size-8 items-center justify-center rounded-full bg-danger-subtle text-danger [&_svg]:size-4"
                          : a.tone === "warning"
                            ? "flex size-8 items-center justify-center rounded-full bg-warning-subtle text-warning [&_svg]:size-4"
                            : "flex size-8 items-center justify-center rounded-full bg-surface-muted text-text-muted [&_svg]:size-4"
                      }
                    >
                      {a.icon}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="text-body text-text">{a.title}</span>
                      <span className="truncate text-secondary text-text-muted">{a.meta}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-card py-6 text-body text-text-muted">{t("allClear")}</p>
          )}
        </Card>
        <Card title={t("activity")}>
          <Timeline
            items={[
              {
                id: "a1",
                at: <DateText value="2026-12-11T08:12:00Z" format="datetime" />,
                actor: "Pavel Grosu",
                summary: t("act1"),
                icon: <PauseCircle />,
                tone: "warning",
              },
              {
                id: "a2",
                at: <DateText value="2026-12-11T07:40:00Z" format="datetime" />,
                actor: "Maria Rusu",
                summary: t("act2"),
                icon: <Send />,
                tone: "primary",
              },
              {
                id: "a3",
                at: <DateText value="2026-12-10T15:05:00Z" format="datetime" />,
                actor: "Алексей Морозов",
                summary: t("act3"),
                icon: <CircleAlert />,
                tone: "danger",
              },
              {
                id: "a4",
                at: <DateText value="2026-12-10T09:30:00Z" format="datetime" />,
                actor: "Serghei Volkov",
                summary: t("act4"),
                icon: <Wrench />,
                tone: "success",
              },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
