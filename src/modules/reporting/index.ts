/**
 * Public interface of the reporting module (docs/ARCHITECTURE.md section 4.2,
 * ADR-060): the management overview, built from materialized views over the
 * other modules' published v_public_* views, and their refresh.
 */
export { REFRESH_TRIGGERS, type RefreshTrigger } from "./db/schema";
export {
  getRefreshStatus,
  type RefreshOutcome,
  REFRESH_REQUESTED,
  REFRESH_SUBSCRIBER,
  refreshErrorCode,
  refreshReports,
  type RefreshStatus,
} from "./service/refresh";
export {
  getOverview,
  NEW_LEAD_DAYS,
  type Overview,
  REFRESH_COOL_DOWN_MS,
  type RefreshRequest,
  requestRefresh,
  TOP_CLIENTS,
} from "./service/overview";
export { AGING_BUCKETS, type AgingBucket } from "./engine/aging";
export { PROBLEM_KEYS, type Problem, type ProblemKey } from "./engine/problems";
export { FORECAST_MONTHS, type Forecast } from "./engine/forecast";
