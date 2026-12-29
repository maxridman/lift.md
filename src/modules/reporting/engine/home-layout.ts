/**
 * The start page's blocks and how they stand (ADR-117). Pure: the page says
 * which blocks the reader may see, the audience gives the first arrangement,
 * and the reader's own saved layout changes it.
 */
export const HOME_BLOCKS = [
  "news",
  "figures",
  "attention",
  "tasks",
  "today",
  "money",
  "closing",
  "stopped",
  "technicians",
  "crew",
  "projects",
  "sales",
  "topDebtors",
  "debtors",
  "accounting",
  "forecast",
  "idleDays",
  "creditors",
] as const;
export type HomeBlockId = (typeof HOME_BLOCKS)[number];

/** Columns of the six-column grid each block takes on a wide screen. */
export const GRID_COLUMNS = 6;
export type BlockSpan = 2 | 3 | 6;
const WIDTH: Partial<Record<HomeBlockId, BlockSpan>> = {
  news: 6,
  figures: 6,
  attention: 2,
  tasks: 2,
  today: 2,
};
const HALF: BlockSpan = 3;

export const HOME_AUDIENCES = [
  "management",
  "accounting",
  "servicing",
  "installation",
  "sales",
  "projects",
  "general",
] as const;
export type HomeAudience = (typeof HOME_AUDIENCES)[number];

const COMMON: readonly HomeBlockId[] = ["news", "figures", "attention", "tasks", "today"];
const OWN: Record<HomeAudience, readonly HomeBlockId[]> = {
  management: ["money", "topDebtors"],
  accounting: ["closing", "topDebtors"],
  servicing: ["stopped", "technicians"],
  installation: ["crew", "projects"],
  sales: ["sales", "projects"],
  projects: ["projects", "crew"],
  general: ["projects", "sales"],
};

/** What a person saved (`homeLayoutSchema` in platform/prefs checks it). */
export interface HomeLayout {
  v: 1;
  order: string[];
  hidden: string[];
}

export interface ResolvedLayout {
  visible: HomeBlockId[];
  /** Blocks the reader may bring back, in catalog order. */
  hidden: HomeBlockId[];
}

/** The arrangement an audience starts with, limited to the blocks the reader may see. */
export function defaultLayout(
  available: readonly HomeBlockId[],
  audience: HomeAudience,
): ResolvedLayout {
  const visible = [...COMMON, ...OWN[audience]].filter((id) => available.includes(id));
  return { visible, hidden: hiddenOf(available, visible) };
}

const hiddenOf = (available: readonly HomeBlockId[], visible: readonly HomeBlockId[]) =>
  HOME_BLOCKS.filter((id) => available.includes(id) && !visible.includes(id));

/**
 * The reader's own layout over the default. Blocks they may no longer see (or
 * that no longer exist) are left out; a block the layout doesn't know yet
 * takes its default place, or waits among the hidden ones.
 */
export function resolveLayout(
  available: readonly HomeBlockId[],
  audience: HomeAudience,
  stored: HomeLayout | null,
): ResolvedLayout {
  const base = defaultLayout(available, audience);
  if (!stored) return base;
  const known = new Set<string>([...stored.order, ...stored.hidden]);
  const hidden = new Set<string>(stored.hidden);
  const kept = [...new Set(stored.order)].filter(
    (id): id is HomeBlockId => !hidden.has(id) && (available as readonly string[]).includes(id),
  );
  const visible = base.visible
    .filter((id) => !known.has(id))
    .reduce<HomeBlockId[]>((list, id) => {
      const before = base.visible.slice(0, base.visible.indexOf(id));
      const at = Math.max(-1, ...before.map((b) => list.indexOf(b))) + 1;
      return [...list.slice(0, at), id, ...list.slice(at)];
    }, kept);
  return { visible, hidden: hiddenOf(available, visible) };
}

/** What to store for an arrangement: hidden blocks by name, so new ones can be told apart. */
export function toStoredLayout(layout: ResolvedLayout): HomeLayout {
  return { v: 1, order: [...layout.visible], hidden: [...layout.hidden] };
}

/** Moves a block to the place of another. */
export function moveBlock(
  visible: readonly HomeBlockId[],
  id: HomeBlockId,
  to: number,
): HomeBlockId[] {
  const rest = visible.filter((x) => x !== id);
  const at = Math.max(0, Math.min(to, rest.length));
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}

/** Rows without gaps: blocks fill a row left to right and an unfinished row stretches evenly. */
export function spanBlocks(
  visible: readonly HomeBlockId[],
): { id: HomeBlockId; span: BlockSpan }[] {
  const rows: { id: HomeBlockId; span: BlockSpan }[][] = [];
  let used = GRID_COLUMNS;
  for (const id of visible) {
    const span = WIDTH[id] ?? HALF;
    if (used + span > GRID_COLUMNS) {
      rows.push([]);
      used = 0;
    }
    rows[rows.length - 1]!.push({ id, span });
    used += span;
  }
  return rows.flatMap((row) => {
    const full = row.reduce((n, b) => n + b.span, 0) === GRID_COLUMNS;
    return full ? row : row.map((b) => ({ ...b, span: (GRID_COLUMNS / row.length) as BlockSpan }));
  });
}

/* ---- The main figures ---- */

export const HOME_FIGURES = [
  "overdue",
  "paid",
  "stopped",
  "leads",
  "actsToApprove",
  "paymentsToReview",
  "owed",
  "stopsToConfirm",
  "partsToApprove",
  "actEdits",
  "projectsActive",
  "tasksOverdue",
  "opportunities",
  "milestonesDue",
  "ordersLate",
] as const;
export type HomeFigure = (typeof HOME_FIGURES)[number];
export const MAX_FIGURES = 4;

const FIGURES: Record<HomeAudience, readonly HomeFigure[]> = {
  management: ["overdue", "paid", "stopped", "leads"],
  accounting: ["actsToApprove", "paymentsToReview", "owed", "overdue"],
  servicing: ["stopped", "stopsToConfirm", "partsToApprove", "actEdits"],
  installation: ["projectsActive", "tasksOverdue", "ordersLate", "stopped"],
  sales: ["leads", "opportunities", "milestonesDue", "projectsActive"],
  projects: ["projectsActive", "tasksOverdue", "ordersLate", "milestonesDue"],
  general: [],
};

/** The audience's figures first, then others the reader may see, four at most. */
export function pickFigures(
  available: readonly HomeFigure[],
  audience: HomeAudience,
): HomeFigure[] {
  return [...new Set([...FIGURES[audience], ...HOME_FIGURES])]
    .filter((f) => available.includes(f))
    .slice(0, MAX_FIGURES);
}
