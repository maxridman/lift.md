import { type HomeAudience, type HomeFigure, pickFigures } from "../engine/home-layout";
import type { StartFigures } from "./overview";

/** The billing month in work: how many acts it has and how many are approved. */
export interface OpenPeriod {
  month: string;
  statements: number;
  drafts: number;
  live: number;
}

/** What the main figures are read from; `counts` includes what the page counted itself. */
export interface FigureSource {
  figures: Pick<
    StartFigures,
    "debtors" | "accounting" | "idle" | "sales" | "projects" | "bankToReviewBani"
  >;
  counts: StartFigures["counts"];
  period: OpenPeriod | null;
}

/** The latest month anything was billed for. */
export const latestBilled = (accounting: StartFigures["accounting"]) =>
  accounting?.months.findLast((m) => m.billedBani > 0n) ?? null;

/** The reader's main figures (ADR-117): those their data can fill, their work's first. */
export function mainFigures(
  { figures: f, counts, period }: FigureSource,
  audience: HomeAudience,
): HomeFigure[] {
  const has: Record<HomeFigure, boolean> = {
    overdue: f.debtors !== null,
    paid: latestBilled(f.accounting) !== null,
    stopped: f.idle !== null,
    leads: f.sales !== null,
    actsToApprove: period !== null,
    paymentsToReview: counts.bankToReview !== undefined,
    owed: f.debtors !== null,
    stopsToConfirm: counts.idleToConfirm !== undefined,
    partsToApprove: counts.partsToApprove !== undefined,
    actEdits: counts.actEditsWaiting !== undefined,
    projectsActive: f.projects !== null,
    tasksOverdue: counts.tasksOverdue !== undefined,
    opportunities: f.sales !== null,
    milestonesDue: counts.milestonesDue !== undefined,
    ordersLate: counts.ordersLate !== undefined,
  };
  return pickFigures(
    (Object.keys(has) as HomeFigure[]).filter((figure) => has[figure]),
    audience,
  );
}
