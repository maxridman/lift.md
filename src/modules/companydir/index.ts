/**
 * Company directory: a read-only copy of the ASP state register (ADR-046).
 */
export { foldText, normalizeCompanyName } from "./engine/normalize";
export type { CompanyStatus, LeaderRole } from "./engine/parse";
export type { RegisterFileInfo, RegisterSource } from "./ports";
export {
  importRegisterFile,
  SNAPSHOT_APPLIED,
  STALE_RUN_MS,
  type SyncProgress,
  type SyncReport,
  syncFromSource,
} from "./service/sync";
export {
  isStale,
  listSyncRuns,
  MAX_REGISTER_UPLOAD_BYTES,
  QUEUED_STALE_MS,
  REGISTER_FILES,
  requestSync,
  requestUploadSync,
  requestUploadSyncSchema,
  type RunDeps,
  type RunOutcome,
  type RunPhase,
  runSyncJob,
  type RunTrigger,
  SYNC_REQUESTED,
  type SyncRunView,
  type SyncStatus,
} from "./service/runs";
export {
  type CompanyDetail,
  type CompanyHit,
  getCompanyByIdno,
  searchCompanies,
  searchCompaniesSchema,
} from "./service/search";
export {
  changesForIdnos,
  changesForIdnosSchema,
  type CompanyChangeView,
  listSnapshots,
  type SnapshotView,
  WATCHED_KINDS,
  type WatchedKind,
} from "./service/watch";
