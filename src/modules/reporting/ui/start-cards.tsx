"use client";

import {
  AlertTriangle,
  Banknote,
  BriefcaseBusiness,
  ChevronRight,
  FileCheck,
  FileWarning,
  HandCoins,
  HardHat,
  ListTodo,
  type LucideIcon,
  Package,
  PauseCircle,
  Sparkles,
  Truck,
  Wallet,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { ComponentProps, ReactNode } from "react";

import { Link } from "@/i18n/navigation";
import { Badge, Card, cn, DateText, EmptyState, KpiCard, MoneyText } from "@/ui";

import type { HomeFigure } from "../engine/home-layout";
import type { Problem, ProblemKey } from "../engine/problems";
import type { HomeBlockId } from "../engine/home-layout";
import { type FigureSource, latestBilled } from "../service/home-figures";
import type { StartFigures } from "../service/overview";
import { BilledChart, useMonthName } from "./overview-cards";

/*
 * The start page's own blocks (ADR-117): the main figures, what needs
 * attention, billed and collected, and the main debtors. Each line and figure
 * opens the list it was counted from.
 */

/** Months on the start page's chart; the Accounting card shows twelve. */
const CHART_MONTHS = 6;

function HeaderLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="text-label font-medium text-primary hover:underline">
      {label}
    </Link>
  );
}

const sum = (values: readonly bigint[]) => values.reduce((a, b) => a + b, 0n);
const activeProjects = (p: NonNullable<StartFigures["projects"]>) =>
  p.filter((r) => r.status === "active").reduce((n, r) => n + r.n, 0);

/** The main figures, four at most. */
export function FiguresRow({ show, ...source }: FigureSource & { show: readonly HomeFigure[] }) {
  return (
    <div
      data-slot="figures"
      className={cn(
        "grid grid-cols-1 gap-4 sm:grid-cols-2",
        show.length === 4 && "xl:grid-cols-4",
        show.length === 3 && "xl:grid-cols-3",
      )}
    >
      {show.map((figure) => (
        <Figure key={figure} figure={figure} {...source} />
      ))}
    </div>
  );
}

function Figure({
  figure,
  figures: f,
  counts,
  period,
}: FigureSource & { figure: HomeFigure }): ReactNode {
  const t = useTranslations("start.figures");
  const to = useTranslations("overview.kpi");
  const month = useMonthName();
  const card = (
    props: Omit<ComponentProps<typeof KpiCard>, "linkAs" | "icon">,
    Icon: LucideIcon,
  ) => <KpiCard {...props} icon={<Icon />} linkAs={Link} />;
  switch (figure) {
    case "overdue":
      return card(
        {
          label: to("overdue"),
          value: <MoneyText bani={f.debtors!.overdueBani} toneNegative={false} />,
          hint: to("overdueHint", { n: f.debtors!.overdueClients }),
          href: "/billing/receivables?f.status=overdue",
        },
        AlertTriangle,
      );
    case "paid": {
      const m = latestBilled(f.accounting)!;
      return card(
        {
          label: t("paid", { month: month(m.month) }),
          value: <MoneyText bani={m.collectedBani} />,
          hint: t("paidHint", { percent: Number((m.collectedBani * 100n) / m.billedBani) }),
          href: `/billing/periods/${m.month.slice(0, 7)}`,
        },
        HandCoins,
      );
    }
    case "stopped": {
      const { open, weekAgo } = f.idle!;
      const change = open - weekAgo;
      return card(
        {
          label: to("stopped"),
          value: open,
          href: "/servicing/idle-periods#stopped-now",
          ...(change === 0
            ? { hint: t("stoppedSame") }
            : {
                delta: {
                  text: t(change > 0 ? "stoppedMore" : "stoppedLess", { n: Math.abs(change) }),
                  direction: change > 0 ? ("up" as const) : ("down" as const),
                  good: change < 0,
                },
              }),
        },
        PauseCircle,
      );
    }
    case "leads":
      return card(
        {
          label: to("leads"),
          value: f.sales!.leadsBySource.reduce((n, r) => n + r.n, 0),
          hint: to("leadsHint"),
          href: `/sales?view=list&f.created=${f.sales!.leadsSince}..`,
        },
        Sparkles,
      );
    case "actsToApprove":
      return card(
        {
          label: t("actsToApprove"),
          value: period!.drafts,
          hint: t("actsToApproveHint", { done: period!.live, of: period!.statements }),
          href: `/billing/periods/${period!.month}`,
        },
        FileCheck,
      );
    case "paymentsToReview":
      return card(
        {
          label: t("paymentsToReview"),
          value: counts.bankToReview,
          hint: (
            <>
              {t("paymentsToReviewHint")} <MoneyText bani={f.bankToReviewBani ?? 0n} />
            </>
          ),
          href: "/bank/transactions?tab=review",
        },
        HandCoins,
      );
    case "owed":
      return card(
        {
          label: t("owed"),
          value: <MoneyText bani={sum(Object.values(f.debtors!.buckets))} toneNegative={false} />,
          hint: t("owedHint"),
          href: "/billing/receivables",
        },
        Wallet,
      );
    case "opportunities":
      return card(
        {
          label: t("opportunities"),
          value: f.sales!.pipeline.reduce((n, p) => n + p.n, 0),
          hint: <MoneyText bani={sum(f.sales!.pipeline.map((p) => p.estimatedBani))} />,
          href: "/sales",
        },
        BriefcaseBusiness,
      );
    case "projectsActive":
      return card(
        { label: t("projectsActive"), value: activeProjects(f.projects!), href: "/projects" },
        HardHat,
      );
    case "stopsToConfirm":
      return card(
        {
          label: t("stopsToConfirm"),
          value: counts.idleToConfirm,
          hint: t("stopsToConfirmHint"),
          href: "/servicing/idle-periods",
        },
        AlertTriangle,
      );
    case "partsToApprove":
      return card(
        { label: t("partsToApprove"), value: counts.partsToApprove, href: "/servicing/parts" },
        Package,
      );
    case "actEdits":
      return card(
        {
          label: t("actEdits"),
          value: counts.actEditsWaiting,
          hint: t("actEditsHint"),
          href: "/servicing/act-edits",
        },
        FileCheck,
      );
    case "tasksOverdue":
      return card(
        { label: t("tasksOverdue"), value: counts.tasksOverdue, href: "/projects?f.overdue=1" },
        ListTodo,
      );
    case "milestonesDue":
      return card(
        {
          label: t("milestonesDue"),
          value: counts.milestonesDue,
          href: "/billing/milestones?tab=due",
        },
        Banknote,
      );
    case "ordersLate":
      return card(
        {
          label: t("ordersLate"),
          value: counts.ordersLate,
          href: "/procurement/requests?tab=ordered&late=1",
        },
        Truck,
      );
  }
}

type Tone = "danger" | "warning" | "info";
const PROBLEM: Record<
  ProblemKey,
  { href: (month: string, returned: string | null) => string; tone: Tone; icon: LucideIcon }
> = {
  efacturaFailed: { href: () => "/billing/periods", tone: "danger", icon: FileWarning },
  stopsLong: {
    href: () => "/servicing/idle-periods#stopped-now",
    tone: "danger",
    icon: PauseCircle,
  },
  actEditsReturned: {
    href: (_, month) => `/billing/acts${month ? `?month=${month}` : ""}`,
    tone: "warning",
    icon: FileCheck,
  },
  statementsStale: {
    href: (month) => `/billing/periods/${month}?f.show=flagged`,
    tone: "warning",
    icon: FileWarning,
  },
  milestonesDue: {
    href: () => "/billing/milestones?tab=due",
    tone: "warning",
    icon: Banknote,
  },
  bankToReview: { href: () => "/bank/transactions?tab=review", tone: "info", icon: HandCoins },
  idleToConfirm: { href: () => "/servicing/idle-periods", tone: "warning", icon: PauseCircle },
  partsToApprove: { href: () => "/servicing/parts", tone: "warning", icon: Package },
  actEditsWaiting: { href: () => "/servicing/act-edits", tone: "info", icon: FileCheck },
  ordersLate: {
    href: () => "/procurement/requests?tab=ordered&late=1",
    tone: "warning",
    icon: Truck,
  },
  tasksOverdue: { href: () => "/projects?f.overdue=1", tone: "warning", icon: ListTodo },
  offersAwaitingApproval: {
    href: () => "/sales/approvals",
    tone: "info",
    icon: BriefcaseBusiness,
  },
};
const TONE: Record<Tone, string> = {
  danger: "bg-danger-subtle text-danger",
  warning: "bg-warning-subtle text-warning",
  info: "bg-info-subtle text-info",
};

/** Open items, most urgent first; each opens its list. `today` is "YYYY-MM-DD". */
export function AttentionCard({
  problems,
  today,
  returnedMonth = null,
}: {
  problems: readonly Problem[];
  today: string;
  /** The oldest month ("YYYY-MM") with returned statement edits. */
  returnedMonth?: string | null;
}) {
  const t = useTranslations("overview.problems");
  return (
    <Card title={t("title")} description={t("hint")} padding={problems.length ? "none" : "md"}>
      {problems.length === 0 ? (
        <EmptyState title={t("none")} className="py-6" />
      ) : (
        <ul
          aria-label={t("title")}
          className="mt-3 flex flex-col divide-y divide-border border-t border-border"
        >
          {problems.map(({ key, n }) => {
            const { href, tone, icon: Icon } = PROBLEM[key];
            return (
              <li key={key}>
                <Link
                  href={href(today.slice(0, 7), returnedMonth)}
                  className="flex items-center gap-3 px-card py-2.5 text-body hover:bg-surface-hover"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid size-8 shrink-0 place-items-center rounded-full",
                      TONE[tone],
                    )}
                  >
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">{t(key, { n })}</span>
                  <span className="text-card-title numeric">{n}</span>
                  <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-text-subtle" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

export function MoneyCard({ accounting }: { accounting: NonNullable<StartFigures["accounting"]> }) {
  const t = useTranslations("start");
  const months = accounting.months.slice(-CHART_MONTHS);
  return (
    <Card title={t("blocks.money")} description={t("money.hint")}>
      {months.some((m) => m.billedBani > 0n || m.collectedBani > 0n) ? (
        <BilledChart months={months} />
      ) : (
        <p className="text-secondary text-text-muted">{t("money.none")}</p>
      )}
    </Card>
  );
}

/** The clients that owe the most, overdue. */
export function MainDebtorsCard({
  debtors,
  today,
}: {
  debtors: NonNullable<StartFigures["debtors"]>;
  today: string;
}) {
  const t = useTranslations("start");
  const to = useTranslations("overview.debtors");
  const late = (due: string) => Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000);
  return (
    <Card
      title={t("blocks.topDebtors")}
      description={t("topDebtors.hint")}
      actions={<HeaderLink href="/billing/receivables?f.status=overdue" label={t("all")} />}
      padding={debtors.clients.length ? "none" : "md"}
    >
      {debtors.clients.length ? (
        <ul className="mt-3 flex flex-col divide-y divide-border border-t border-border">
          {debtors.clients.map((c) => (
            <li key={c.clientId} className="flex items-center gap-3 px-card py-2.5">
              <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                <Link
                  href={`/billing/clients/${c.clientId}`}
                  className="text-body font-medium text-primary hover:underline"
                >
                  {c.clientName ?? "—"}
                </Link>
                <span className="text-secondary text-text-muted">
                  {to("since")}: <DateText value={c.oldestDue} />
                </span>
              </span>
              <span className="flex flex-col items-end gap-1">
                <MoneyText bani={c.overdueBani} toneNegative={false} />
                <Badge tone={late(c.oldestDue) > 30 ? "danger" : "warning"}>
                  {t("topDebtors.days", { n: late(c.oldestDue) })}
                </Badge>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-secondary text-text-muted">{to("none")}</p>
      )}
    </Card>
  );
}

/** A block that could not be loaded: it keeps its place and the rest of the page works. */
export function FailedCard({ block }: { block: HomeBlockId }) {
  const t = useTranslations("start");
  return (
    <Card title={t(`blocks.${block}`)}>
      <p className="text-secondary text-text-muted">{t("failed")}</p>
    </Card>
  );
}
