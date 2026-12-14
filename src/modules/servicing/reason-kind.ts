import type { IDLE_REASONS } from "./schemas";

export type IdleReason = (typeof IDLE_REASONS)[number];

/**
 * The kind of a stop (Max, 2026-12-14, ADR-077): `broken` shows red
 * ("Out of Service, broken"), `other` orange ("Out of Service, no power or
 * another problem"). Fixed per reason, so no column stores it.
 */
export type IdleReasonKind = "broken" | "other";

export const IDLE_REASON_KIND: Readonly<Record<IdleReason, IdleReasonKind>> = {
  awaiting_parts: "broken",
  breakdown: "broken",
  client_request: "other",
  inspection: "other",
  modernisation: "other",
  other: "other",
  power_outage: "other",
};

export function idleReasonKind(reason: IdleReason): IdleReasonKind {
  return IDLE_REASON_KIND[reason];
}

/**
 * "Exclude from billing" when nobody chose: a broken elevator's days leave
 * the fee, other stops stay billed unless the Head of Servicing switches
 * them off (Max, 2026-12-14).
 */
export function defaultBillingExclusion(reason: IdleReason): boolean {
  return idleReasonKind(reason) === "broken";
}
