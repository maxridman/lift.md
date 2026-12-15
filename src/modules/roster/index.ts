/** The roster module's public API (CRM revision 2 PR C, ADR-081, docs/ARCHITECTURE.md section 4.2). */
export {
  covers,
  ENTRY_STATUSES,
  type EntryStatus,
  MAX_CREW_DAYS,
  type ShownStatus,
  shownStatus,
  type Team,
  TEAMS,
  weekOf,
  weekStart,
} from "./engine/roster";
export {
  assignCrewFormSchema,
  assignCrewSchema,
  assignVisitSchema,
  cancelEntrySchema,
  rosterWeekSchema,
  visitRecordedSchema,
} from "./schemas";
export {
  assignCrew,
  assignVisit,
  canOpenRoster,
  cancelEntry,
  getRosterWeek,
  hasCrew,
  listMyDay,
  recordVisit,
  type RosterEntry,
  type RosterWeek,
  type VisitOutcome,
} from "./service/roster";

/** Worker queue that writes a visit into the roster (on servicing.visit.recorded.v1). */
export const VISIT_RECORDED_SUBSCRIBER = "roster.visit-recorded";
