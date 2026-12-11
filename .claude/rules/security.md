---
paths:
  - "src/**"
  - "docker/**"
  - ".github/**"
---
# Security

- Permission check first in every exported service and query (`authorize`); UI hiding is cosmetic. Return 404 for ids the caller may not see.
- Validate every input with Zod: actions, route handlers, imports, webhooks, bank files, LLM output.
- Parameterized queries only (Drizzle or the `sql` tag). No string-built SQL. No `dangerouslySetInnerHTML`.
- Every mutation writes `audit_log` in the same transaction.
- Secrets: never in Git, logs, fixtures or docs. Runtime secrets via `platform/env.ts`; integration credentials encrypted in `platform.integration_credential`.
- Files: size and type limits, magic-byte sniffing, private buckets, downloads via `/api/v1/files/{id}`.
- Never send client IDNO, IBAN or contact data to LLM or STT providers.
- Checklist and full controls: docs/SECURITY.md sections 7 to 9. Run `security-reviewer` on auth, money, file or integration changes.
