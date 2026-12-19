/** The tenders module's public API (ADR-095, docs/ARCHITECTURE.md section 4.2). */
export { DEFAULT_RULES } from "./engine/match";
export {
  DECLINE_REASONS,
  type DeclineReason,
  PARTICIPATION_STATUSES,
  RULE_KINDS,
  type RuleKind,
  type ParticipationStatus,
  TENDER_DECISIONS,
  TENDER_TABS,
  type TenderDecision,
  type TenderSource,
  type TenderTab,
} from "./engine/tenders";
export type { ChangedPage, TenderFeed } from "./ports";
export { runTenderSync, type SyncCounts, type SyncResult } from "./service/sync";
export { WHOLE_TENDER_LOT } from "./service/sync";
export {
  decideTender,
  getTender,
  listTenderLeads,
  listTenders,
  saveParticipation,
  type TenderAwardView,
  type TenderDetail,
  type TenderDocumentView,
  type TenderList,
  type TenderLotView,
} from "./service/tenders";
export {
  addTenderRule,
  getTenderSettings,
  requestTenderSync,
  sendTenderNotices,
  setTenderRuleActive,
  TENDERS_SYNC_REQUESTED,
  type TenderSettings,
  updateTenderSettings,
} from "./service/settings";
export type { TenderListRow } from "./db/tenders";
export {
  addRuleSchema,
  decideTenderSchema,
  listTendersSchema,
  saveParticipationSchema,
  setRuleActiveSchema,
  tenderIdSchema,
  updateTenderSettingsSchema,
} from "./schemas";
