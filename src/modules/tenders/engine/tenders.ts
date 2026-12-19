/**
 * Values the tenders module stores (ADR-095), shared by the schema, the
 * services and the screens. Pure.
 */

import { todayInChisinau } from "@/platform/dates";

/** Where a tender came from; e-Achiziții will be added beside MTender. */
export const TENDER_SOURCES = ["mtender"] as const;
export type TenderSource = (typeof TENDER_SOURCES)[number];

/** A suggestion waits for the procurement department; then Participate or Decline. */
export const TENDER_DECISIONS = ["suggested", "participate", "declined"] as const;
export type TenderDecision = (typeof TENDER_DECISIONS)[number];

export const DECLINE_REASONS = [
  "not_our_profile",
  "too_far",
  "deadline_too_short",
  "price",
  "other",
] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

export const PARTICIPATION_STATUSES = [
  "preparing",
  "submitted",
  "won",
  "lost",
  "withdrawn",
] as const;
export type ParticipationStatus = (typeof PARTICIPATION_STATUSES)[number];

export const RULE_KINDS = ["cpv", "keyword"] as const;
export type RuleKind = (typeof RULE_KINDS)[number];

/** Default submission platforms (Max did not name one; editable on the settings page). */
export const DEFAULT_PLATFORMS = ["achizitii.md", "Other"] as const;

export const DEFAULT_LOOKBACK_DAYS = 90;
export const MAX_LOOKBACK_DAYS = 365;
export const MAX_NOTE = 2000;
export const MAX_KEYWORD = 80;
export const MAX_PLATFORM = 60;
export const MAX_PLATFORMS = 20;

/** List tabs: what the procurement department works through. */
export const TENDER_TABS = ["suggestions", "participating", "declined", "closed"] as const;
export type TenderTab = (typeof TENDER_TABS)[number];

/**
 * Whole calendar days in Chisinau from `now` to `deadline`: 0 on the
 * deadline's own day, 1 the day before, negative once it has passed.
 */
export function daysUntil(deadline: Date, now: Date): number {
  const day = (d: Date) => Date.parse(`${todayInChisinau(d)}T00:00:00Z`);
  return Math.round((day(deadline) - day(now)) / 86_400_000);
}
