import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import { addDays, todayInChisinau } from "@/platform/dates";
import type { DbExecutor } from "@/platform/db/transaction";

import { type ActivityBucket, selectReportActivity } from "../db/review";
import { PERMISSION, authorizeReviewer } from "./review";

/**
 * How many problems the field reported over time (Max, 2026-12-14): one
 * series per period size, so the office sees which days have more issues.
 */
export const ACTIVITY_BUCKETS = ["day", "week", "month", "quarter", "year"] as const;

/** How many periods each chart shows, ending with the current one. */
export const ACTIVITY_SPAN: Record<ActivityBucket, number> = {
  day: 30,
  week: 12,
  month: 12,
  quarter: 8,
  year: 5,
};

export interface ActivityPoint {
  /** The period's first day, YYYY-MM-DD (weeks start on Monday). */
  start: string;
  reports: number;
  stops: number;
}

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;

function addMonths(first: string, months: number): string {
  const y = Number(first.slice(0, 4));
  const m = Number(first.slice(5, 7)) - 1 + months;
  const year = y + Math.floor(m / 12);
  const month = ((m % 12) + 12) % 12;
  return `${String(year).padStart(4, "0")}-${String(month + 1).padStart(2, "0")}-01`;
}

/** Pure: the first day of the period holding `day`. */
export function periodStart(bucket: ActivityBucket, day: string): string {
  switch (bucket) {
    case "day":
      return day;
    case "week": {
      // 0 = Sunday; Postgres weeks start on Monday.
      const dow = new Date(`${day}T00:00:00Z`).getUTCDay();
      return addDays(day, -((dow + 6) % 7));
    }
    case "month":
      return monthStart(day);
    case "quarter": {
      const m = Number(day.slice(5, 7));
      return `${day.slice(0, 4)}-${String(m - ((m - 1) % 3)).padStart(2, "0")}-01`;
    }
    case "year":
      return `${day.slice(0, 4)}-01-01`;
  }
}

/** Pure: the first days of the `ACTIVITY_SPAN` periods that end with today's. */
export function periodStarts(bucket: ActivityBucket, today: string): string[] {
  const last = periodStart(bucket, today);
  const n = ACTIVITY_SPAN[bucket];
  return Array.from({ length: n }, (_, i) => {
    const back = n - 1 - i;
    switch (bucket) {
      case "day":
        return addDays(last, -back);
      case "week":
        return addDays(last, -7 * back);
      case "month":
        return addMonths(last, -back);
      case "quarter":
        return addMonths(last, -3 * back);
      case "year":
        return addMonths(last, -12 * back);
    }
  });
}

/** Pure: every period of the span, zero where nothing was reported. */
export function fillActivity(
  bucket: ActivityBucket,
  today: string,
  rows: readonly { bucket: string; reports: number; stops: number }[],
): ActivityPoint[] {
  const byStart = new Map(rows.map((r) => [r.bucket, r]));
  return periodStarts(bucket, today).map((start) => ({
    start,
    reports: byStart.get(start)?.reports ?? 0,
    stops: byStart.get(start)?.stops ?? 0,
  }));
}

const activitySchema = z.object({ section: z.enum(["maintenance", "installation"]) });

/** The five series of the problems chart for a section's reviewers. */
export async function getReportActivity(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof activitySchema>,
  deps: { now?: () => Date } = {},
): Promise<Record<ActivityBucket, ActivityPoint[]>> {
  authorizeReviewer(ctx);
  const { section } = activitySchema.parse(input);
  authorize(ctx, PERMISSION[section]);
  const today = todayInChisinau((deps.now ?? (() => new Date()))());
  const series = await Promise.all(
    ACTIVITY_BUCKETS.map(async (bucket) => {
      const [from] = periodStarts(bucket, today);
      const rows = await selectReportActivity(db, section, bucket, from ?? today);
      return [bucket, fillActivity(bucket, today, rows)] as const;
    }),
  );
  return Object.fromEntries(series) as Record<ActivityBucket, ActivityPoint[]>;
}
