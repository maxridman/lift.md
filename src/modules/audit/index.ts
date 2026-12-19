/** The audit module's public API (docs/ARCHITECTURE.md section 4.2). */
export {
  AUDIT_MODULES,
  type AuditEntry,
  type AuditListItem,
  type AuditModule,
  auditActors,
  isAuditModule,
  searchAudit,
  searchAuditSchema,
  type AuditRecord,
  history,
  lastActionAt,
  recordAudit,
} from "./service/audit";
