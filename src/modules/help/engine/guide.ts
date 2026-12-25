import type { PermissionCode } from "@/platform/actor";

import { routeMatches } from "./match";

/**
 * On-screen guides (ADR-105 step 1): a how-to of a help article played on the
 * real window. A guide has no text of its own: each step shows one of the
 * how-to's written steps next to the control it talks about. Pure.
 */

/**
 * What a control does, which decides how the player treats it:
 * - look: only shown;
 * - open: a button or tab that changes nothing; Next presses it;
 * - choose: the person picks a record (a row, a stop's button); the player waits;
 * - fill: a field the person fills in;
 * - commit: changes data; the player points at it and never presses it.
 */
export type GuideTargetKind = "look" | "open" | "choose" | "fill" | "commit";

/**
 * Every control a guide may point at. The key is the control's `guideId`
 * (rendered as `data-guide`). Drawer forms name theirs by themselves:
 * `<formId>.<field>` and `<formId>.submit`; tables are `table.<tableId>`. guides.test.ts keeps this list
 * and the code in step.
 */
export const GUIDE_TARGETS = {
  "stops.queue": "look",
  "stops.state": "commit",
  "stops.confirm": "choose",
  "stops.confirm-yes": "commit",
  "stops.back": "choose",
  "servicing-queue-back.returnedOn": "fill",
  "servicing-queue-back.submit": "commit",

  "parts.queue": "look",
  "parts.approve": "choose",
  "approve-part.unitPriceBani": "fill",
  "approve-part.orderThroughProcurement": "fill",
  "approve-part.submit": "commit",

  "table.billing-periods": "choose",
  "billing.checklist": "look",
  "billing.generate": "commit",
  "table.billing-review": "choose",
  "billing.approve": "open",
  "billing.approve-yes": "commit",
  "billing.change-amount": "choose",
  "line-amount.scope": "fill",
  "line-amount.amountBani": "fill",
  "line-amount.reason": "fill",
  "line-amount.submit": "commit",

  "clients.new": "open",
  "clients.register-search": "fill",
  "create-client.legalAddress": "fill",
  "create-client.submit": "commit",
  "table.register-clients": "choose",
  "buildings.new": "open",
  "add-building.type": "fill",
  "add-building.submit": "commit",
  "elevators.new": "choose",
  "add-elevator.kind": "fill",
  "add-elevator.submit": "commit",

  "bank.upload": "look",
  "bank.file": "fill",
  "bank.upload-send": "commit",
  "bank.totals": "look",
  "bank.import": "open",
  "bank.import-yes": "commit",

  "tasks.new": "open",
  "task-create.title": "fill",
  "task-create.assigneeId": "fill",
  "task-create.dueOn": "fill",
  "task-create.submit": "commit",
} as const satisfies Record<string, GuideTargetKind>;

export type GuideTargetId = keyof typeof GUIDE_TARGETS;

export interface HelpGuideStep {
  /** Which written step of the how-to the bubble shows (0 = the first). */
  textStep: number;
  /** The page the step happens on, as a route: "/billing/periods/[month]". */
  page: string;
  /** Left out: the step is only "open this page" and is passed over once there. */
  target?: GuideTargetId;
  /** Only show the control here, whatever its kind ("review the list", without choosing a row). */
  look?: boolean;
  /** The control is not always there (a permission, a setting): pass over it when missing. */
  optional?: boolean;
}

export interface HelpGuide {
  /** Stable id, unique across all articles. */
  id: string;
  /** Which how-to of the article it plays (0 = the first). */
  howTo: number;
  /** The reader needs all of these: whoever can't finish the job isn't shown the guide. */
  permissions: readonly PermissionCode[];
  steps: readonly HelpGuideStep[];
}

/** One step as the player gets it: the reader's language, the control's kind resolved. */
export interface HelpGuideStepView {
  text: string;
  page: string;
  target?: GuideTargetId;
  kind?: GuideTargetKind;
  optional?: boolean;
}

export interface HelpGuideView {
  id: string;
  howTo: number;
  title: string;
  steps: readonly HelpGuideStepView[];
}

export function guideView(
  guide: HelpGuide,
  how: { title: string; steps: readonly string[] },
): HelpGuideView {
  return {
    id: guide.id,
    howTo: guide.howTo,
    title: how.title,
    steps: guide.steps.map((s) => ({
      text: how.steps[s.textStep] ?? "",
      page: s.page,
      ...(s.target ? { target: s.target, kind: s.look ? "look" : GUIDE_TARGETS[s.target] } : {}),
      ...(s.optional ? { optional: true } : {}),
    })),
  };
}

type Pages = readonly { page: string }[];

/** A page the player can link to by itself: it names no particular record. */
export const isFixedPage = (page: string): boolean => !page.includes("[");

/** Where to begin for a reader already on `path`: the first step of that page, else the start. */
export function startIndex(steps: Pages, path: string): number {
  return Math.max(
    0,
    steps.findIndex((s) => routeMatches(s.page, path)),
  );
}

/**
 * Where to go back to when the reader has left the step's page: the nearest
 * earlier step on a page the player can link to. Null when there is none.
 */
export function returnIndex(steps: Pages, index: number): number | null {
  for (let i = index; i >= 0; i--) {
    if (!isFixedPage(steps[i]!.page)) continue;
    // The first step of that page, so its opening steps are shown again.
    let first = i;
    while (first > 0 && steps[first - 1]!.page === steps[i]!.page) first--;
    return first;
  }
  return null;
}
