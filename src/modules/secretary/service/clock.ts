import { chisinauTimeOn, todayInChisinau } from "@/platform/dates";

export interface ClockDeps {
  now?: () => Date;
}
export const clock = (deps: ClockDeps): Date => (deps.now ?? (() => new Date()))();

/** The business day's start in Chișinău. */
export const dayStart = (now: Date): Date => chisinauTimeOn(todayInChisinau(now), 0);
/** The month's start in Chișinău. */
export const monthStart = (now: Date): Date =>
  chisinauTimeOn(`${todayInChisinau(now).slice(0, 7)}-01`, 0);
