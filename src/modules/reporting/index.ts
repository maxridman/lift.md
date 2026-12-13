/**
 * Public interface of the reporting module (docs/ARCHITECTURE.md section 4.2,
 * ADR-060): the management overview, built from materialized views over the
 * other modules' published v_public_* views, and their refresh.
 */
export { REFRESH_TRIGGERS, type RefreshTrigger } from "./db/schema";
export {
  getRefreshStatus,
  type RefreshOutcome,
  refreshReports,
  type RefreshStatus,
} from "./service/refresh";
