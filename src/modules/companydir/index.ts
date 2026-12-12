/**
 * Company directory: a read-only copy of the ASP state register (ADR-046).
 */
export { normalizeCompanyName } from "./engine/normalize";
export type { CompanyStatus, LeaderRole } from "./engine/parse";
export type { RegisterFileInfo, RegisterSource } from "./ports";
export {
  importRegisterFile,
  SNAPSHOT_APPLIED,
  type SyncReport,
  syncFromSource,
} from "./service/sync";
export {
  type CompanyDetail,
  type CompanyHit,
  getCompanyByIdno,
  searchCompanies,
  searchCompaniesSchema,
} from "./service/search";
