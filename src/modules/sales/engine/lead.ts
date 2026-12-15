/**
 * What a lead records about the client's own project (pure, CRM revision 2,
 * ADR-079): the stage of their construction project, the stage of the
 * building, and the elevators they want (one specification block per kind).
 * The lists are fixed; their labels are translated in the UI.
 */
export const CLIENT_PROJECT_STAGES = [
  "idea",
  "design_in_progress",
  "design_approved",
  "permit_issued",
  "no_design_needed",
] as const;
export type ClientProjectStage = (typeof CLIENT_PROJECT_STAGES)[number];

export const BUILDING_STAGES = [
  "planned",
  "under_construction",
  "shaft_built",
  "finished",
  "existing",
] as const;
export type BuildingStage = (typeof BUILDING_STAGES)[number];

export const ELEVATOR_KINDS = ["passenger", "freight", "bed", "panoramic", "other"] as const;
export type ElevatorKind = (typeof ELEVATOR_KINDS)[number];

export const MACHINE_ROOMS = ["with", "without"] as const;
export type MachineRoom = (typeof MACHINE_ROOMS)[number];

export const TITLE_MAX = 200;

/**
 * A lead's title when the person left it empty: who, then where
 * ("Ion Popescu, str. Ismail 12"), cut to the column's limit.
 */
export function leadTitle(name: string, place: string | null): string {
  const parts = [name.trim(), place?.trim() ?? ""].filter((p) => p.length > 0);
  const title = parts.join(", ");
  return title.length > TITLE_MAX ? title.slice(0, TITLE_MAX - 1) + "…" : title;
}
