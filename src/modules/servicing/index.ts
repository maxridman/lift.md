/** The servicing module's public API (docs/ARCHITECTURE.md section 4.2). */
export { recordQrScan } from "./service/scans";
export {
  defaultBillingExclusion,
  IDLE_REASON_KIND,
  type IdleReason,
  type IdleReasonKind,
  idleReasonKind,
} from "./reason-kind";
export {
  type Assignee,
  assignElevators,
  listAssignableStaff,
  listElevatorAssignees,
  listMyElevatorIds,
  unassignElevators,
} from "./service/assignments";
export {
  confirmIdlePeriod,
  endIdlePeriod,
  listStoppedElevatorIds,
  recordIdlePeriod,
  rejectIdlePeriod,
  replaceIdlePeriod,
  noteIdlePeriod,
  setIdleBillingExclusion,
} from "./service/idle";
export {
  approveSparePart,
  LINK_PROCUREMENT_SUBSCRIBER,
  linkProcurementRequest,
  unlinkProcurementRequest,
  PART_PROCUREMENT_REQUESTED,
  priceSparePart,
  recordSparePart,
  rejectSparePart,
  sendPartToProcurement,
} from "./service/parts";
export {
  addServiceLogEntry,
  attachLogFiles,
  removeServiceLogEntry,
  getBillingInputs,
  getElevatorsWithOpenItems,
  getElevatorHistory,
  getMonthOpenItems,
  type HistoryFile,
  type HistoryItem,
  SERVICING_MEDIA,
  VISIT_RECORDED,
} from "./service/log";
export {
  getUpsDischarge,
  listUpsDue,
  recordUpsDischarge,
  sendUpsReminders,
  type UpsDischarge,
} from "./service/ups";
export {
  LOG_FILES_ATTACHED,
  TRANSCRIBE_VISIT_SUBSCRIBER,
  transcribeVisitVoice,
  type TranscribeVisitDeps,
  type TranscribeVisitJob,
  VISIT_TRANSCRIPTS_PER_DAY,
} from "./service/transcripts";
export {
  getIdleElevator,
  getOpenIdlePeriod,
  BOARD_STOP_LIMIT,
  type MonthStop,
  listIdlePeriodsInMonth,
  listOngoingIdlePeriods,
  listOpenStops,
  listReportedIdlePeriods,
  listUnpricedParts,
  listRequestedParts,
  type OpenIdle,
  type OpenStop,
  type QueuedIdle,
  type QueuedPart,
} from "./service/queues";
export type {
  PeriodLock as ServicingPeriodLock,
  Transcriber as ServicingTranscriber,
} from "./ports";
export type { Deps as ServicingDeps } from "./service/common";
export * from "./schemas";
export { type BoardElevator, type BoardRow, boardMonth, boardRows, type BoardStop } from "./board";
