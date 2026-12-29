/**
 * Public interface of the reporting module (docs/ARCHITECTURE.md section 4.2,
 * ADR-060): the start page's figures (ADR-117), built from materialized views over the
 * other modules' published v_public_* views, and their refresh.
 */
export { REFRESH_TRIGGERS, type RefreshTrigger } from "./db/schema";
export {
  type RefreshOutcome,
  REFRESH_REQUESTED,
  REFRESH_SUBSCRIBER,
  refreshErrorCode,
  refreshReports,
  type RefreshStatus,
} from "./service/refresh";
export {
  getStartFigures,
  LONG_STOP_DAYS,
  NEW_LEAD_DAYS,
  REFRESH_COOL_DOWN_MS,
  type RefreshRequest,
  requestRefresh,
  type StartFigures,
  TOP_CLIENTS,
} from "./service/overview";
export { AGING_BUCKETS, type AgingBucket } from "./engine/aging";
export {
  PROBLEM_KEYS,
  type Problem,
  type ProblemKey,
  problemsOf,
  rankProblems,
} from "./engine/problems";
export {
  HOME_AUDIENCES,
  HOME_BLOCKS,
  type HomeAudience,
  type HomeBlockId,
} from "./engine/home-layout";
export { FORECAST_MONTHS, type Forecast } from "./engine/forecast";
export { homeAudience } from "./service/home-audience";
export { mainFigures } from "./service/home-figures";
