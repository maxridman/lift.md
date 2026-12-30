import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { pushPublicKey } from "@/composition";
import { listExpenseCategories } from "@/modules/bank";
import { countActEdits } from "@/modules/billing";
import { ClosingCard, type ClosingMonth } from "@/modules/billing/ui/closing-card";
import { getHomeLayout } from "@/modules/identity";
import { setHomeLayoutAction } from "@/modules/identity/preference-actions";
import { NewsStrip } from "@/modules/news/ui/news-list";
import { PushOffer } from "@/modules/notifications/ui/push-offer";
import {
  getStartFigures,
  homeAudience,
  type HomeBlockId,
  mainFigures,
  problemsOf,
  rankProblems,
  type StartFigures,
} from "@/modules/reporting";
import {
  AccountingCard,
  CreditorsCard,
  DebtorsCard,
  ForecastCard,
  IdleDaysCard,
  ProjectsCard,
  SalesCard,
} from "@/modules/reporting/ui/overview-cards";
import {
  AttentionCard,
  FailedCard,
  FiguresRow,
  MainDebtorsCard,
  MoneyCard,
} from "@/modules/reporting/ui/start-cards";
import { StartScreen } from "@/modules/reporting/ui/start-screen";
import { canOpenRoster } from "@/modules/roster";
import { TodayRosterCard } from "@/modules/roster/ui/today-roster-card";
import { StoppedNowCard } from "@/modules/servicing/ui/stopped-now-card";
import { MyTasksCard, TodayCard } from "@/modules/tasks/ui/start-cards";
import { can, type UserActor } from "@/platform/actor";
import { chisinauHour, formatLongDay, type UiLocale } from "@/platform/dates";
import { getDb } from "@/platform/db";
import type { Db } from "@/platform/db/transaction";
import { logger } from "@/platform/logger";

import { ownRoleLabel } from "../_lib/role-labels";
import { categoryName } from "../bank/transactions/_names";
import { newsCard } from "../news/_lib";
import { requestRefreshAction } from "../overview/actions";
import { createTaskAction, searchTaskTargetsAction, setTaskStatusAction } from "../tasks/actions";
import { loadMyTasks, loadToday } from "./task-blocks";
import { loadClosing, loadOpenPeriod, loadRosterToday, loadStopped } from "./work-blocks";

type Blocks = Partial<Record<HomeBlockId, ReactNode>>;

/** Afternoon and evening begin at these hours (Chisinau). */
const DAY_FROM = 12;
const EVENING_FROM = 18;
const NIGHT_UNTIL = 5;

function greetingAt(hour: number): "morning" | "day" | "evening" {
  if (hour >= EVENING_FROM || hour < NIGHT_UNTIL) return "evening";
  return hour < DAY_FROM ? "morning" : "day";
}

/** A block's data, or "failed": one broken source must not take the page down. */
type Loaded<T> = { data: T } | "failed";
async function attempt<T>(what: string, load: () => Promise<T>): Promise<Loaded<T>> {
  try {
    return { data: await load() };
  } catch (error) {
    logger().error({ err: error, block: what }, "start page block failed");
    return "failed";
  }
}

/** One block: absent without data (the reader may not see it), a notice when it failed. */
function block<T>(id: HomeBlockId, loaded: Loaded<T | null>, card: (data: T) => ReactNode): Blocks {
  if (loaded === "failed") return { [id]: <FailedCard block={id} /> };
  return loaded.data === null ? {} : { [id]: card(loaded.data) };
}
const nothing = { data: null };

/**
 * The start page (ADR-117), the same on `/` and `/overview`. Every block is
 * read through its module's own service, which authorizes again; a block whose
 * permission the reader lacks is never built, so Customize can't offer it.
 */
export async function StartPage({ actor, locale }: { actor: UserActor; locale: string }) {
  const db = getDb();
  const now = new Date();
  const readsBilling = can(actor, "billing.read");
  const [figures, openPeriod, actEdits, stored, role] = await Promise.all([
    getStartFigures(db, actor, { now: () => now }),
    readsBilling ? attempt("period", () => loadOpenPeriod(db, actor)) : nothing,
    can(actor, "billing.act_edit.approve") || can(actor, "billing.act_edit.write")
      ? attempt("actEdits", () => countActEdits(db, actor))
      : nothing,
    getHomeLayout(db, actor),
    ownRoleLabel(actor, locale),
  ]);
  const period = openPeriod === "failed" ? null : openPeriod.data;
  const edits = actEdits === "failed" ? null : actEdits.data;
  // The page with returned edits also needs billing.read.
  const returned = readsBilling ? (edits?.returned ?? null) : null;
  const counts: StartFigures["counts"] = {
    ...figures.counts,
    ...(edits && edits.waiting !== null ? { actEditsWaiting: edits.waiting } : {}),
    ...(returned ? { actEditsReturned: returned.n } : {}),
  };
  const audience = homeAudience(actor);
  const show = mainFigures({ figures, counts, period }, audience);
  const [common, work] = await Promise.all([
    commonBlocks(db, actor, locale, figures.today, now),
    workBlocks(db, actor, locale, { figures, counts, openPeriod }),
  ]);
  const blocks: Blocks = {
    ...common,
    ...work,
    ...(show.length
      ? {
          figures: <FiguresRow figures={figures} counts={counts} period={period} show={show} />,
        }
      : {}),
    ...(Object.keys(counts).length
      ? {
          attention: (
            <AttentionCard
              problems={rankProblems(problemsOf(counts))}
              today={figures.today}
              returnedMonth={returned?.month}
            />
          ),
        }
      : {}),
  };
  const refreshed =
    figures.debtors ?? figures.accounting ?? figures.idle ?? figures.projects ?? figures.sales;

  return (
    <StartScreen
      greeting={greetingAt(chisinauHour(now))}
      date={formatLongDay(figures.today, locale as UiLocale)}
      role={{ code: actor.role, label: role }}
      notice={<PushOffer publicKey={pushPublicKey()} />}
      blocks={blocks}
      audience={audience}
      stored={stored}
      saveLayout={setHomeLayoutAction}
      refresh={
        refreshed !== null || can(actor, "reporting.refresh")
          ? {
              asOf: figures.refresh.asOf?.toISOString() ?? null,
              lastFailedAt: figures.refresh.lastFailedAt?.toISOString() ?? null,
              now: now.toISOString(),
              ...(can(actor, "reporting.refresh") ? { request: requestRefreshAction } : {}),
            }
          : undefined
      }
    />
  );
}

/** News, My Tasks and Today: for everyone who works in the CRM. */
async function commonBlocks(
  db: Db,
  actor: UserActor,
  locale: string,
  today: string,
  now: Date,
): Promise<Blocks> {
  const t = await getTranslations({ locale, namespace: "start.tasks" });
  const works = can(actor, "tasks.work");
  const [news, mine, planned] = await Promise.all([
    attempt("news", () => newsCard(db, actor, locale)),
    works
      ? attempt("tasks", () => loadMyTasks(db, actor, today, (name) => t("from", { name })))
      : nothing,
    works ? attempt("today", () => loadToday(db, actor, today, now)) : nothing,
  ]);
  const canLink = can(actor, "register.read") || can(actor, "projects.read");
  return {
    ...block("news", news, (n) => <NewsStrip items={n.items} unread={n.unread} />),
    ...block("tasks", mine, ({ tasks, open, staff }) => (
      <MyTasksCard
        tasks={tasks}
        open={open}
        self={actor.userId}
        assignees={staff
          .map((s) => ({ value: s.id, label: s.name }))
          .sort((a, b) => a.label.localeCompare(b.label, locale))}
        actions={{
          setStatus: setTaskStatusAction,
          create: createTaskAction,
          ...(canLink ? { searchTargets: searchTaskTargetsAction } : {}),
        }}
      />
    )),
    ...block("today", planned, (items) => <TodayCard items={items} />),
  };
}

/** The blocks of the reader's own work, each behind its source permission. */
async function workBlocks(
  db: Db,
  actor: UserActor,
  locale: string,
  {
    figures: f,
    counts,
    openPeriod,
  }: {
    figures: StartFigures;
    counts: StartFigures["counts"];
    openPeriod: Loaded<Awaited<ReturnType<typeof loadOpenPeriod>>>;
  },
): Promise<Blocks> {
  const period = openPeriod === "failed" ? null : openPeriod.data;
  const owes = Object.values(f.creditors).some((part) => part !== null);
  const [closing, stopped, technicians, crew, categories] = await Promise.all([
    period
      ? attempt("closing", () => loadClosing(db, actor, period, counts.bankToReview))
      : openPeriod,
    can(actor, "servicing.read")
      ? attempt("stopped", () => loadStopped(db, actor, f.today))
      : nothing,
    canOpenRoster(actor, "maintenance")
      ? attempt("technicians", () => loadRosterToday(db, actor, "maintenance"))
      : nothing,
    canOpenRoster(actor, "installation")
      ? attempt("crew", () => loadRosterToday(db, actor, "installation"))
      : nothing,
    owes && can(actor, "bank.read")
      ? attempt("creditors", () => listExpenseCategories(db, actor))
      : nothing,
  ]);
  return {
    // Without a month in work the card says so.
    ...(can(actor, "billing.read") && closing !== "failed" && closing.data === null
      ? { closing: <ClosingCard closing={null} /> }
      : block("closing", closing as Loaded<ClosingMonth | null>, (c) => (
          <ClosingCard closing={c} />
        ))),
    ...block("stopped", stopped, (s) => <StoppedNowCard {...s} />),
    ...block("technicians", technicians, (people) => (
      <TodayRosterCard team="maintenance" people={people} />
    )),
    ...block("crew", crew, (people) => <TodayRosterCard team="installation" people={people} />),
    ...(f.accounting
      ? {
          money: <MoneyCard accounting={f.accounting} />,
          accounting: <AccountingCard accounting={f.accounting} />,
        }
      : {}),
    ...(f.debtors
      ? {
          topDebtors: <MainDebtorsCard debtors={f.debtors} today={f.today} />,
          debtors: <DebtorsCard debtors={f.debtors} />,
        }
      : {}),
    ...(f.projects ? { projects: <ProjectsCard projects={f.projects} /> } : {}),
    ...(f.sales ? { sales: <SalesCard sales={f.sales} /> } : {}),
    ...(f.idle ? { idleDays: <IdleDaysCard idle={f.idle} /> } : {}),
    ...(f.forecast ? { forecast: <ForecastCard forecast={f.forecast} /> } : {}),
    ...(owes
      ? {
          creditors: (
            <CreditorsCard
              creditors={f.creditors}
              categoryNames={Object.fromEntries(
                (categories === "failed" ? [] : (categories.data ?? [])).map((c) => [
                  c.code,
                  categoryName(c, locale),
                ]),
              )}
            />
          ),
        }
      : {}),
  };
}
