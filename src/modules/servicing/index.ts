/** The servicing module's public API (docs/ARCHITECTURE.md section 4.2). */
export { recordQrScan } from "./service/scans";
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
} from "./service/idle";
export {
  approveSparePart,
  LINK_PROCUREMENT_SUBSCRIBER,
  linkProcurementRequest,
  unlinkProcurementRequest,
  PART_PROCUREMENT_REQUESTED,
  recordSparePart,
  rejectSparePart,
  sendPartToProcurement,
} from "./service/parts";
export {
  addServiceLogEntry,
  getBillingInputs,
  getElevatorHistory,
  getMonthOpenItems,
  type HistoryItem,
  SERVICING_MEDIA,
} from "./service/log";
export {
  getOpenIdlePeriod,
  listOngoingIdlePeriods,
  listOpenStops,
  listReportedIdlePeriods,
  listRequestedParts,
  type OpenIdle,
  type OpenStop,
  type QueuedIdle,
  type QueuedPart,
} from "./service/queues";
export type { PeriodLock as ServicingPeriodLock } from "./ports";
export type { Deps as ServicingDeps } from "./service/common";
export * from "./schemas";
