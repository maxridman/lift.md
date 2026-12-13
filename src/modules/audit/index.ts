/** The audit module's public API (docs/ARCHITECTURE.md section 4.2). */
export {
  type AuditEntry,
  type AuditRecord,
  history,
  lastActionAt,
  recordAudit,
} from "./service/audit";
