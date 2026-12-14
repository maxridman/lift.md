/** The printing module's public API (ADR-071, docs/ARCHITECTURE.md section 4.2). */
export {
  DEMO_STATES,
  type DemoState,
  hostStatusReply,
  type HostStatus,
  JOB_ERRORS,
  type JobError,
  type JobStatus,
  parseHostStatus,
  type PrinterKind,
  type PrinterStatus,
} from "./engine/status";
export { type LabelPreview, previewZpl } from "./engine/zpl-preview";
export {
  addDemoPrinter,
  addPrinter,
  addPrinterSchema,
  listPrinters,
  type PrinterView,
  rotatePrinterSecret,
  updatePrinter,
  updatePrinterSchema,
} from "./service/printers";
export {
  cancelPrintJob,
  getPrintJob,
  listPrintJobs,
  MAX_JOB_LABELS,
  type PrintJobView,
  type PrintJobWithPreview,
  queuePrintJob,
  testPrint,
} from "./service/jobs";
export {
  authenticatePrinter,
  claimPrintJob,
  demoPrinterState,
  finishPrintJob,
  JOB_DONE,
  listDemoPrinters,
  purgePrintPayloads,
  recordPrinterStatus,
  SENDING_LEASE_MS,
  sweepPrintJobs,
} from "./service/gateway";
export { demoSecret, type PrintingDeps } from "./service/common";
