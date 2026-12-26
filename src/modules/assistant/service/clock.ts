import { chisinauTimeOn, todayInChisinau } from "@/platform/dates";

export interface ClockDeps {
  now?: () => Date;
}
export const clock = (deps: ClockDeps): Date => (deps.now ?? (() => new Date()))();

/** The business day's start in Chișinău. */
export const dayStart = (now: Date): Date => chisinauTimeOn(todayInChisinau(now), 0);
/** "2026-12" and the instant that month started in Chișinău. */
export function monthOf(now: Date): { month: string; start: Date } {
  const month = todayInChisinau(now).slice(0, 7);
  return { month, start: chisinauTimeOn(`${month}-01`, 0) };
}
