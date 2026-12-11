# lift.md Operations Platform: System Architecture

*Status: Proposed. Date: 2026-12-11. Inputs: [PRD](../.claude/prds/lift-md-operations-platform.prd.md), [Stack research](../.claude/prds/lift-md-stack-research.md). Stack decision (TypeScript, Next.js + PostgreSQL, modular monolith) was made by Max on 2026-12-11 and is not reopened here.*

---

## 1. Context, goals and constraints

### 1.1 Context

lift.md installs and services elevators in Moldova. About 7 administrative staff (accounting, servicing, installation, projects, sales, procurement, legal, administration) currently coordinate by phone and Telegram. The servicing base is 200+ client firms, 600+ elevators and 214 servicing contracts. Every month accounting spends 3 working days producing 214 statements of works and 214 e-invoices by hand, adjusting fees for idle elevators reported verbally and applying VAT per building type (residential: VAT-exempt, commercial: VAT).

### 1.2 Goals (MVP = milestones 1 and 2)

1. Every user has a personal account, a role (department) and per-user function grants and revokes.
2. One register: client firms, buildings (residential or commercial), elevators and other equipment, servicing contracts and dated monthly fees.
3. Servicing records idle periods (with "affects fee" flag) and spare-part charges where the work happens.
4. Accounting generates all monthly statements of works from platform data, deterministic and reproducible, with VAT applied from dated rules.
5. Approved statements are pushed to e-Factura as unsigned drafts over SOAP; the accountant signs them in the e-Factura web UI.
6. Accounting tracks paid, partially paid, unpaid and overdue per statement.
7. Every serviced elevator carries a QR sticker. Scanning it opens the elevator's page with its history, where staff record visits, idle periods and parts and upload photos, videos and documents on site (added by Max, 2026-12-11; design in section 7.7).

Milestones 3 to 8 (bank matching, project kanban, Telegram field reporting, sales and contracts, management overview, extended accounting) must slot in without restructuring.

### 1.3 Constraints

- Small team builds and runs it; one VPS, Docker Compose; no Kubernetes, no Redis, no message broker.
- 7 to 20 internal users; no client portal; mobile is responsive web/PWA opened in a webview.
- Integrations are fragile or unconfirmed (e-Factura API accounts were reset by SFS on 30 Oct 2026; FinComBank API access unconfirmed). Every integration sits behind a port with a fake and a file-based fallback.
- UI in Romanian and Russian.
- B2B e-invoicing in Moldova is mandatory since 1 Oct 2026, so e-Factura is a fixed dependency.

### 1.4 Non-goals

- Creating or signing fiscal invoices inside the platform (signing stays in e-Factura).
- Replacing 1C or general-ledger bookkeeping.
- Native mobile apps, client portal, vendor portal.
- Multi-company or multi-currency (MDL only; schema keeps a `currency` column fixed to `MDL`).
- Microservices, event sourcing, CQRS infrastructure.

### 1.5 Key quality attributes (in priority order)

| Attribute | What it means here | How the design delivers it |
|---|---|---|
| Correctness of money | A statement total is always reproducible from its inputs to the ban | Integer bani, pure billing engine, golden tests, per-line rounding rule, VAT as dated data |
| Auditability | Any number on any statement can be explained, and every change has an author | Immutable statement versions with input hash and calculation breakdown, append-only audit log, corrections as new versions |
| Simplicity for a small team | One codebase, one database, one deploy target | Modular monolith, Postgres for data + queue + outbox, Compose on one VPS |
| Integration resilience | A timeout never produces a duplicate fiscal invoice | Outbox, idempotency keys, reconcile-before-retry for e-Factura |
| Security and data protection | Client, staff and later salary data are protected | Server-side permission checks, 2FA for privileged roles, encrypted off-site backups, least-privilege DB roles |
| Usability on desktop and phone | Accounting works on dense tables; servicing logs idle periods from a phone | shadcn/ui + TanStack Table, mobile-first forms for servicing screens |

---

## 2. Technology stack

Versions from the research (npm, checked 2026-12-11). Items marked "pin at scaffold" were not in the research and must be pinned to the current stable release when the repository is created.

| Layer | Choice | Version | Why |
|---|---|---|---|
| Runtime | Node.js LTS | 24.x (pin at scaffold) | Current LTS, required by Next.js 16 |
| Language | TypeScript (strict) | 5.x (pin at scaffold) | One language for UI, services, jobs, bot |
| Web framework | Next.js App Router, server components, server actions | 16.5.1 | Fast back-office screens, one deployable, works in a webview |
| UI | shadcn/ui + Tailwind CSS 4 + TanStack Table | @tanstack/react-table 9.3.1 | Data-dense, sortable, filterable tables we own |
| Forms | react-hook-form + Zod resolver | pin at scaffold | Same Zod schema on client and server |
| Validation | Zod | 4.6.7 | Shared schemas for actions, route handlers, imports, LLM output |
| Database | PostgreSQL | 17 | Relational integrity, exclusion constraints (`btree_gist`), JSONB, full-text, hosts queue and outbox |
| ORM / migrations | Drizzle ORM + drizzle-kit | 0.45.4 | SQL-first, typed, supports `pgSchema` per module; custom SQL migrations for constraints and triggers |
| Auth | Better Auth with admin, access-control and two-factor plugins | 1.7.30 | Self-hosted, Postgres-backed sessions, TOTP, admin user management |
| Jobs | pg-boss | 12.41.0 | Queues in Postgres, retries, cron, singleton keys, no Redis |
| i18n | next-intl, locales `ro` (default), `ru` | 4.17.2 | Standard for App Router |
| Telegram (M5) | grammY via webhook | 1.48.0 | TypeScript-first, maintained |
| Large Telegram files (M5) | self-hosted `telegram-bot-api` server | pin at M5 | Cloud Bot API caps bot downloads at 20 MB |
| File storage | S3-compatible: MinIO in Compose | pin exact release | Photos, videos, PDFs, raw XML; private buckets, presigned URLs |
| PDF | Gotenberg (HTML to PDF via Chromium) | 8.x (pin at scaffold) | Reproduce accountants' existing statement layout in HTML/CSS; Noto Sans for Romanian diacritics and Cyrillic. Chosen over @react-pdf/renderer for layout fidelity |
| Spreadsheets | ExcelJS | 4.x (pin at scaffold) | Register import, bank statement XLS, accountant exports |
| SOAP | node-soap (`soap`) | pin at scaffold | e-Factura now, MSign later |
| STT (M5) | ElevenLabs Scribe behind `Transcriber` port | API | Best measured RU accuracy; bake-off on real voice notes first |
| LLM (M5) | Claude API with Zod-validated structured output, behind `FieldReportStructurer` port | API | Turns transcripts into draft records for human confirmation |
| Logging | pino (JSON to stdout) | pin at scaffold | Structured logs, request ids |
| Errors | Sentry (`@sentry/nextjs`), EU data region | pin at scaffold | Exceptions in app and worker |
| Reverse proxy | Caddy 2 | 2.x | Automatic TLS, simple config |
| Tests | Vitest, fast-check, Playwright | pin at scaffold | Unit, property, golden, e2e |
| CI/CD | GitHub Actions + GHCR | n/a | Lint, typecheck, test, migrate check, build, deploy |
| Package manager | pnpm | 10.x (pin at scaffold) | Fast, strict |

---

## 3. System architecture

### 3.1 System context (C4 level 1)

```mermaid
flowchart LR
  subgraph Staff["lift.md staff (7 to 20 users)"]
    ACC[Accountant]
    SRV[Head of Servicing]
    PM[Project manager]
    OTH[Sales, legal, procurement, management]
  end
  TECH[Technicians and installers<br/>Telegram group, M5]

  PLAT[[lift.md Operations Platform<br/>web app + worker]]

  EF[(SFS e-Factura<br/>SOAP API + web UI)]
  BANK[(FinComBank<br/>statement files now;<br/>Berlin Group PSD2 via Salt Edge Priora later)]
  TG[(Telegram Bot API)]
  STT[(ElevenLabs Scribe STT)]
  LLM[(Claude API)]
  MAIL[(SMTP provider)]
  ONEC[(1C, later: file export)]
  MSIGN[(MSign, later)]

  ACC & SRV & PM & OTH -->|HTTPS browser / webview| PLAT
  TECH -->|messages, photos, voice| TG
  TG -->|webhook| PLAT
  PLAT -->|unsigned draft invoices, status checks| EF
  ACC -->|signs drafts| EF
  ACC -->|uploads statement export| PLAT
  BANK -.->|AIS API, M3 optional| PLAT
  PLAT -->|transcribe audio| STT
  PLAT -->|structure transcript| LLM
  PLAT -->|notifications| MAIL
  PLAT -.->|export files| ONEC
  PLAT -.->|sign documents| MSIGN
```

### 3.2 Containers (C4 level 2)

```mermaid
flowchart TB
  U[Browser / Android or iOS webview] -->|HTTPS 443| CADDY[Caddy reverse proxy<br/>TLS, security headers]
  TGAPI[Telegram] -->|HTTPS webhook| CADDY

  subgraph VPS["Production VPS (Docker Compose)"]
    CADDY -->|ops.lift.md| APP[app: Next.js 16<br/>RSC pages, server actions,<br/>route handlers /api/v1, Better Auth]
    CADDY -->|files.ops.lift.md<br/>presigned GET only| MINIO[(minio: S3 object storage)]
    APP --> PG[(postgres 17<br/>module schemas, pgboss,<br/>outbox, audit)]
    WORKER[worker: same image,<br/>pg-boss consumers, outbox relay,<br/>cron schedules] --> PG
    APP --> MINIO
    WORKER --> MINIO
    WORKER --> GOT[gotenberg: HTML to PDF]
    WORKER -.->|M5| BOTAPI[telegram-bot-api local server]
    WORKER -.->|M5| CLAM[clamav]
    MIG[migrate: one-shot,<br/>drizzle migrations] --> PG
    BACKUP[pgbackrest: WAL archive<br/>+ nightly full] --> PG
  end

  WORKER -->|SOAP| EF[(e-Factura)]
  WORKER -.->|M3| BG[(Salt Edge Priora / aggregator)]
  WORKER -.->|M5| EXT[(ElevenLabs, Claude)]
  BACKUP -->|encrypted| OFF[(Off-site S3, EU)]
```

The `app` never calls external systems inside a user request except for read-only lookups that the user explicitly triggers (for example "check IDNO in e-Factura"); everything that mutates external state goes through the outbox and the worker.

### 3.3 Module (bounded context) map

```mermaid
flowchart LR
  ID[identity] --> AUD[audit]
  REG[register] --> ID
  SRVC[servicing] --> REG
  BILL[billing] --> REG
  BILL --> SRVC
  BANK[bank M3] --> BILL
  BANK --> REG
  PROJ[projects M4] --> REG
  PROC[procurement M4/M5] --> REG
  SALES[sales M6] --> REG
  SALES --> PROJ
  TGI[telegram-intake M5] --> REG
  TGI --> SRVC
  TGI --> PROJ
  TGI --> PROC
  RPT[reporting M7] -.->|published read views only| REG & SRVC & BILL & BANK & PROJ & SALES
  NOTIF[notifications] -.->|consumes events| BILL & SRVC & PROJ
  DOCS[documents] 
  BILL --> DOCS
  TGI --> DOCS
  PROJ --> DOCS
```

Arrows mean "calls the public service API of". Dependencies point from downstream to upstream and are acyclic. Where an upstream module needs a decision from a downstream one (servicing needs to know whether a billing period is locked), the upstream module defines a port and the composition root wires the downstream implementation (dependency inversion, see 4.3).

### 3.4 Request flow

| Interaction | Mechanism | Rule |
|---|---|---|
| Page render (lists, detail views) | React Server Components call module query functions directly | Queries take an `ActorContext` and check permissions; no fetch to our own API |
| User mutation (forms, buttons) | Server actions (`'use server'`) in `modules/<m>/actions.ts` | Thin: parse with Zod, build `ActorContext`, call service, map result to `ActionResult` |
| Client-side paging/filtering of large tables | `GET /api/v1/...` route handlers | Same service queries; used by TanStack Table; also the future integration API |
| Files, exports, webhooks, OAuth/SCA callbacks, health | Route handlers | Need HTTP semantics (streams, redirects, external callers) |
| Long-running work (generate month, PDF, e-Factura) | Service writes outbox row in the transaction; worker executes | Never `await` an external call inside a server action |

```mermaid
sequenceDiagram
  autonumber
  actor A as Accountant
  participant UI as RSC page + client table
  participant SA as Server action approveStatements
  participant S as billing service
  participant DB as Postgres (one tx)
  participant W as Worker
  participant G as Gotenberg
  participant E as e-Factura

  A->>UI: select 214 drafts, click Approve
  UI->>SA: {versionIds, idempotencyKey}
  SA->>S: approve(ctx, input)
  S->>S: can(ctx, 'billing.statement.approve')
  S->>DB: lock versions, assign numbers, status=approved,<br/>audit_log rows, outbox 'billing.statement.approved.v1'
  DB-->>S: commit
  S-->>SA: ok {approved: 214}
  SA-->>UI: revalidatePath
  W->>DB: outbox relay -> pg-boss jobs
  W->>G: render PDF per version
  W->>DB: pdf_file_id set
  A->>UI: click "Upload to e-Factura"
  UI->>SA: uploadToEfactura(period)
  SA->>DB: efactura_submission rows (pending) + outbox
  W->>E: PostInvoicesWithAttachment (batched)
  E-->>W: draft ids / errors
  W->>DB: submission state, version status=uploaded
```

### 3.5 Background jobs

All jobs run in the `worker` container using pg-boss 12 with explicitly created queues. Every handler is idempotent (keyed by entity id or event id) and records a `processed_event` row when consuming events.

| Queue | Trigger | Schedule (Europe/Chisinau) | Retry policy | Milestone |
|---|---|---|---|---|
| `outbox.relay` | loop | every 1 s (poll, `SKIP LOCKED`) | n/a | 1 |
| `register.import` | user upload | on demand | 0 (user re-runs after fixing file) | 1 |
| `billing.generate-period` | user action | on demand, singleton per month | 3, backoff | 2 |
| `billing.render-pdf` | `statement.approved` | on event, concurrency 4 | 5, exponential | 2 |
| `efactura.post` | user action | on demand, concurrency 1, batches of 20 | reconcile then retry, 8 attempts over ~6 h | 2 |
| `efactura.sync-status` | cron + on demand | every 30 min 08:00 to 20:00 working days | 3 | 2 |
| `billing.overdue-scan` | cron | daily 07:00 | 3 | 2 |
| `notifications.deliver` | events | on event | 5 | 2 |
| `identity.cleanup` | cron | daily 03:30 (expired sessions, idempotency keys > 48 h) | 1 | 1 |
| `bank.ingest-file` | user upload | on demand | 0 | 3 |
| `bank.pull-api` | cron | 4 times a day (Berlin Group `frequencyPerDay` limit) | 429-aware backoff | 3 (optional) |
| `bank.match` | `bank.transaction.ingested` | on event | 3 | 3 |
| `bank.consent-expiry` | cron | daily 08:00, alert 14 days before expiry | 1 | 3 |
| `telegram.process-update` | webhook inbox | on event | 5 | 5 |
| `telegram.fetch-media` | per media item | on event, concurrency 2 | 5 | 5 |
| `files.scan` | file stored | on event | 3 | 5 |
| `stt.transcribe` | voice note stored | on event, concurrency 2 | 5 | 5 |
| `llm.structure` | transcript ready | on event | 3 | 5 |

Failed jobs after final retry go to a dead-letter queue and raise an admin notification and a Sentry event.

### 3.6 Outbox pattern

Rule: **services never enqueue jobs or call external systems directly.** They write an outbox row in the same transaction as the state change.

```sql
CREATE TABLE platform.outbox (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id      uuid        NOT NULL UNIQUE,
  event_type    text        NOT NULL,          -- 'billing.statement.approved.v1'
  aggregate_type text       NOT NULL,          -- 'statement_version'
  aggregate_id  uuid        NOT NULL,
  payload       jsonb       NOT NULL,          -- ids + minimal facts, never full PII snapshots
  actor_id      uuid,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  published_at  timestamptz,
  attempts      int         NOT NULL DEFAULT 0,
  last_error    text
);
CREATE INDEX outbox_unpublished_idx ON platform.outbox (id) WHERE published_at IS NULL;

CREATE TABLE platform.processed_event (
  subscriber  text NOT NULL,
  event_id    uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscriber, event_id)
);
```

The relay selects unpublished rows `FOR UPDATE SKIP LOCKED LIMIT 100`, looks up subscribers in a static registry (`worker/subscriptions.ts`), sends one pg-boss job per subscriber with `singletonKey = subscriber + ':' + event_id`, then sets `published_at`. Consumers insert into `processed_event` inside their own transaction and skip if the row exists. Published outbox rows are kept 90 days, then pruned (the audit log is the permanent record).

### 3.7 Integration adapters (ports and adapters)

| Port (defined in) | Adapter(s) | Fake for tests | Fallback | Milestone |
|---|---|---|---|---|
| `EFacturaGateway` (billing) | `integrations/efactura/soap` (node-soap, XSD validation before send) | in-memory gateway with scripted failures | XLSX/XML export for manual upload | 2 |
| `TaxpayerLookup` (register) | same SOAP adapter, `GetTaxpayersInfo` | static map | manual entry | 2 |
| `PdfRenderer` (documents) | Gotenberg HTTP | returns fixed PDF | none needed | 2 |
| `ObjectStorage` (documents) | S3 client to MinIO | local temp dir | n/a | 1 |
| `Mailer` (notifications) | SMTP (nodemailer) | captured outbox; Mailpit locally | in-app only | 2 |
| `BankFeed` (bank) | `file` (XLS/CSV/1C exchange), `berlin-group` (Salt Edge Priora `fincombank_retail` or licensed aggregator) | fixture feed | file import is the default | 3 |
| `TelegramGateway` (telegram-intake) | grammY (cloud Bot API, then local bot-api server) | fake updates | n/a | 5 |
| `Transcriber` (telegram-intake) | ElevenLabs Scribe; Whisper as alternate | canned transcripts | human listens and types | 5 |
| `FieldReportStructurer` (telegram-intake) | Claude API, Zod output schema | rule-based stub | manual record creation | 5 |
| `MalwareScanner` (documents) | clamd | always clean | quarantine pending | 5 |
| `SignatureGateway` (documents) | MSign SOAP | fake | sign outside platform | 8 |
| `AccountingExport` (billing) | 1C exchange file writer | snapshot | XLSX | later |

Adapters live in `src/integrations/*` and are only imported by `src/composition/*`. Module code depends on port interfaces only.

---

## 4. Module boundaries

### 4.1 Rules

1. Each module owns a Postgres schema with the same name. Only that module's `db/` folder may reference its Drizzle tables.
2. Other modules call `@/modules/<name>` (the module's `index.ts`), which exports service functions, query functions, DTO types, event types and ports. Deep imports (`@/modules/billing/service/...`) are forbidden.
3. Foreign keys across schemas are allowed for referential integrity (for example `billing.statement.contract_id -> register.contract.id`), but SQL joins across schemas are not, with one exception: `reporting` reads SQL views that each module explicitly publishes in its schema with a `v_public_` prefix.
4. `billing/engine` is pure: it may import only `platform/money`, `platform/dates` and its own types. No DB, no I/O, no `Date.now()`.
5. Every service function signature is `fn(ctx: ActorContext, input: T, tx?: Tx)`. Callers in another module may pass their transaction so that multi-module writes commit atomically.
6. Enforcement: `eslint-plugin-boundaries` (element types: `app`, `module-public`, `module-private`, `platform`, `integration`, `composition`, `worker`) runs in CI and editors; a CI script also greps generated SQL migrations for cross-schema `JOIN`s outside views.

### 4.2 Module catalogue

| Module | Schema / tables owned | Public service API (examples) | Emits | Consumes | Milestone |
|---|---|---|---|---|---|
| **identity** | `identity`: Better Auth tables (`user`, `session`, `account`, `verification`, `two_factor`), `role`, `permission`, `role_permission`, `user_permission_override`, `telegram_link` (M5) | `getActor(session)`, `can(ctx, perm)`, `authorize(ctx, perm)`, `createUser`, `setUserRole`, `grantPermission`, `revokePermission`, `deactivateUser`, `linkTelegram` | `identity.user.created.v1`, `identity.permissions.changed.v1` | none | 1 |
| **register** | `register`: `client`, `client_bank_account`, `client_contact`, `building`, `elevator`, `elevator_qr_tag`, `contract`, `contract_unit`, `fee_version`, `import_batch`, `import_row` | `resolveQrToken(token)`, `issueQrTags`, `rotateQrTag`, `findClients`, `getClient`, `createClient`, `createBuilding`, `setBuildingType`, `createElevator`, `createContract`, `attachElevatorToContract`, `setMonthlyFee`, `getBillableUnits(month)`, `resolveClientByIban/Idno` | `register.client.created.v1`, `register.building.type_changed.v1`, `register.fee.changed.v1`, `register.contract.terminated.v1` | `sales.contract.signed.v1` (M6) | 1 |
| **servicing** | `servicing`: `idle_period`, `spare_part_charge`, `service_log_entry`, `service_log_file`, `qr_scan` (M4/M5: `fault`) | `getElevatorHistory(elevatorId)`, `addServiceLogEntry`, `recordQrScan`, `recordIdlePeriod`, `confirmIdlePeriod`, `endIdlePeriod`, `recordSparePart`, `approveSparePart`, `getBillingInputs(month, elevatorIds)` | `servicing.idle_period.confirmed.v1`, `servicing.idle_period.changed.v1`, `servicing.spare_part.approved.v1` | `telegram.suggestion.confirmed.v1` (M5) | 2 |
| **billing** | `billing`: `vat_rule`, `billing_period`, `statement`, `statement_version`, `statement_line`, `efactura_submission`, `payment`, `payment_allocation`, `doc_sequence` | `generatePeriod`, `approveVersions`, `createCorrection`, `requestEfacturaUpload`, `syncEfacturaStatus`, `recordPayment`, `allocatePayment`, `closePeriod`, `reopenPeriod`, `getReceivables`, `isPeriodLocked` (implements servicing's `PeriodLockPolicy`) | `billing.period.generated.v1`, `billing.statement.approved.v1`, `billing.statement.uploaded.v1`, `billing.statement.signed.v1`, `billing.statement.overdue.v1`, `billing.payment.recorded.v1`, `billing.period.closed.v1` | `servicing.*` (marks drafts stale), `register.fee.changed.v1` (stale), `bank.transaction.matched.v1` (M3) | 2 |
| **bank** | `bank`: `bank_account`, `bank_consent`, `bank_import`, `bank_transaction`, `match_suggestion`, `expense_category` | `importStatementFile`, `pullApiFeed`, `confirmMatch`, `rejectMatch`, `assignExpense`, `startConsent`, `handleConsentCallback` | `bank.transaction.ingested.v1`, `bank.transaction.matched.v1`, `bank.consent.expiring.v1` | `billing.statement.approved.v1` (refresh candidates) | 3 |
| **projects** | `projects`: `project`, `project_stage`, `board_column`, `task`, `task_assignee`, `task_comment`, `task_event` | `createProject`, `moveTask`, `assignTask`, `commentTask`, `attachFile` | `projects.task.assigned.v1`, `projects.stage.completed.v1` | `sales.offer.approved.v1`, `telegram.suggestion.confirmed.v1` | 4 |
| **procurement** | `procurement`: `supplier`, `purchase_request`, `purchase_request_line`, `purchase_order` | `createRequest`, `approveRequest`, `placeOrder`, `receiveGoods` | `procurement.request.created.v1`, `procurement.goods.received.v1` | `projects.*`, `servicing.spare_part.approved.v1`, `telegram.suggestion.confirmed.v1` | 4/5 |
| **sales** | `sales`: `lead`, `opportunity`, `vendor_spec_request`, `offer`, `offer_line`, `offer_approval`, `sales_contract` | `createLead`, `moveOpportunity`, `draftOffer`, `submitForApproval`, `approveOffer`, `registerContract` | `sales.offer.approved.v1`, `sales.contract.signed.v1` | none | 6 |
| **telegram-intake** | `telegram`: `chat`, `inbound_update`, `message`, `media`, `transcript`, `suggestion` | `ingestUpdate`, `confirmSuggestion`, `rejectSuggestion`, `reassignMessage` | `telegram.message.received.v1`, `telegram.transcript.ready.v1`, `telegram.suggestion.confirmed.v1` | none | 5 |
| **documents** | `documents`: `file`, `file_link`, `document_template` | `storeFile`, `getDownloadUrl`, `renderPdf`, `linkFile`, `softDeleteFile` | `documents.file.stored.v1` | `billing.statement.approved.v1` (render) | 1 (files), 2 (PDF) |
| **audit** | `audit`: `audit_log` | `record(tx, entry)`, `history(entityType, entityId)` | none | none | 1 |
| **notifications** | `notifications`: `notification`, `notification_preference`, `delivery` | `notify(userIds, template, data)`, `listForUser`, `markRead` | none | most `*.v1` events per subscription table | 2 |
| **reporting** | `reporting`: materialized views refreshed by job; reads `v_public_*` views | `debtorsReport`, `servicingSummary`, `projectPipeline`, `cashForecast` | none | `billing.period.closed.v1` (refresh) | 7 (basic receivables screen in 2) |
| **platform** (shared kernel, not a domain) | `platform`: `outbox`, `processed_event`, `idempotency_key`, `integration_credential` | `withTx`, `emit(tx, event)`, `money`, `dates`, `problem`, `logger`, `idempotent()` | n/a | n/a | 1 |

Extended accounting (M8: salary distribution, statements from sales contracts) is an extension of `billing` plus a new `payroll` module with its own schema and stricter permissions; corporate email integration lives in `notifications`.

### 4.3 Dependency inversion example

```ts
// modules/servicing/ports.ts
export interface PeriodLockPolicy {
  /** true if the billing month containing `date` is closed or has non-draft statements for this elevator */
  isLocked(elevatorId: string, date: IsoDate, tx?: Tx): Promise<boolean>;
}
// composition/servicing.ts wires billing.isPeriodLocked into servicing at startup.
```

### 4.4 Repository layout

```
lift-ops/
  src/
    app/                                # Next.js App Router: UI and HTTP edges only
      [locale]/
        (auth)/login, 2fa, reset-password
        (app)/
          register/clients/[id], buildings/[id], elevators/[id], contracts/[id], import, qr-labels
          m/elevators/[id]              # mobile elevator page opened from a QR scan
          servicing/idle, parts
          billing/periods/[month], statements/[id], receivables, vat-rules
          admin/users/[id], roles, integrations, audit
          projects/ ... (M4)   sales/ ... (M6)   intake/ ... (M5)   overview/ ... (M7)
        layout.tsx
      e/[token]                         # QR scan entry (outside [locale]): resolves the sticker token, redirects to m/elevators/[id]
      api/
        auth/[...all]/route.ts          # Better Auth handler
        v1/...                          # versioned JSON API (section 7)
        telegram/webhook/route.ts       # M5
    proxy.ts                            # Next 16 request proxy: locale, auth redirect, request id, rate limit
    modules/
      identity/   { index.ts, actions.ts, permissions.ts, service/, queries/, db/schema.ts, events.ts, ui/ }
      register/   { ..., import/ }
      servicing/  { ..., ports.ts }
      billing/    { ..., engine/ (pure), efactura/mapper.ts (domain -> XML DTO), ports.ts }
      bank/ projects/ procurement/ sales/ telegram-intake/ documents/ audit/ notifications/ reporting/
    platform/     { db.ts, tx.ts, outbox.ts, actor.ts, money.ts, dates.ts, problem.ts, idempotency.ts, logger.ts, crypto.ts, env.ts }
    integrations/ { efactura/, bankfeed/file/, bankfeed/berlin-group/, gotenberg/, s3/, smtp/, telegram/, stt/, llm/, clamav/, msign/, onec/ }
    composition/  { index.ts (wires ports to adapters by env) }
    worker/       { main.ts, queues.ts, subscriptions.ts, schedules.ts, handlers/ }
    ui/           # shared shadcn components, DataTable, MoneyInput, DateRangePicker
  messages/ro.json, ru.json
  drizzle/        # generated + hand-written SQL migrations, ordered
  tests/          { golden/billing/*.json, e2e/, fixtures/ }
  docker/         { Dockerfile, compose.yml, compose.prod.yml, Caddyfile, pgbackrest.conf }
  docs/           { ARCHITECTURE.md, adr/ }
  .github/workflows/{ci.yml, deploy.yml}
```

---

## 5. Database schema

### 5.1 Conventions

- PostgreSQL 17, one schema per module, extensions: `btree_gist`, `citext`, `pg_trgm`.
- Primary keys: `uuid` v7 generated in the application (time-ordered, index friendly). Better Auth is configured to generate uuid ids so `user.id` is `uuid` too.
- **Money: `bigint` bani** (1 MDL = 100 bani), column suffix `_bani`, `CHECK` constraints for sign. No floats anywhere. TypeScript uses integer `number` for stored values (safe up to 2^53) and `bigint` inside the engine for intermediate products.
- **Quantities**: `numeric(12,3)`. **Rates**: integer basis points (`rate_bp`, 2000 = 20%).
- Currency: `char(3) DEFAULT 'MDL' CHECK (currency = 'MDL')` on payment tables only, to make a future change explicit.
- Business dates are `date`; instants are `timestamptz`; the business timezone is `Europe/Chisinau`. Periods are `daterange` in canonical `[lower, upper)` form; open-ended periods have `upper = NULL` (infinity).
- Every mutable table has `created_at`, `updated_at`, `created_by`, `updated_by`.
- **Soft delete policy**:
  - Register entities: `archived_at` (never hard-deleted once referenced by a contract or statement; archived rows are hidden from pickers).
  - Servicing records: `deleted_at`, allowed only while the period is unlocked.
  - Financial documents (statement versions, payments, allocations, submissions): never deleted; use status `cancelled`/`superseded` or `voided_at`/`reversed_at`.
  - Audit log and outbox: append-only.
  - Personal data erasure (data subject requests): anonymize contact fields in place; keep financial records as required by accounting law (retention period to be verified with the accountant).

### 5.2 Identity

Better Auth manages `identity.user`, `session`, `account`, `verification`, `two_factor` (generated by its CLI, then committed as a Drizzle migration). Additional fields on `user`: `role_code text NOT NULL REFERENCES identity.role(code)`, `locale text NOT NULL DEFAULT 'ro' CHECK (locale IN ('ro','ru'))`, `is_service_account boolean NOT NULL DEFAULT false`.

```sql
CREATE TABLE identity.role (
  code          text PRIMARY KEY,            -- 'accounting','servicing','admin',...
  name_ro       text NOT NULL,
  name_ru       text NOT NULL,
  requires_2fa  boolean NOT NULL DEFAULT false
);

CREATE TABLE identity.permission (
  code          text PRIMARY KEY CHECK (code ~ '^[a-z_]+(\.[a-z_]+)+$'),
  module        text NOT NULL,
  description_ro text NOT NULL,
  description_ru text NOT NULL,
  sensitive     boolean NOT NULL DEFAULT false   -- grants require reason + 2FA on the granter
);

CREATE TABLE identity.role_permission (
  role_code       text NOT NULL REFERENCES identity.role(code),
  permission_code text NOT NULL REFERENCES identity.permission(code),
  PRIMARY KEY (role_code, permission_code)
);

CREATE TABLE identity.user_permission_override (
  user_id         uuid NOT NULL REFERENCES identity."user"(id),
  permission_code text NOT NULL REFERENCES identity.permission(code),
  effect          text NOT NULL CHECK (effect IN ('grant','revoke')),
  reason          text NOT NULL,
  expires_at      timestamptz,
  created_by      uuid NOT NULL REFERENCES identity."user"(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, permission_code)
);
```

The permission catalog and role defaults are seeded from `modules/*/permissions.ts` by an idempotent seed migration; code is the source of truth for which permissions exist, the database is the source of truth for who has them.

### 5.3 Register

```sql
CREATE TABLE register.client (
  id              uuid PRIMARY KEY,
  legal_name      text NOT NULL,
  short_name      text,
  legal_form      text,                                   -- SRL, SA, II, AAP, AO, IP...
  idno            char(13) UNIQUE CHECK (idno ~ '^[0-9]{13}$'),
  vat_payer_code  text,                                   -- null if not a VAT payer
  legal_address   text NOT NULL,
  email           citext,
  phone           text,
  document_locale text NOT NULL DEFAULT 'ro' CHECK (document_locale IN ('ro','ru')),
  external_ref    text UNIQUE,                            -- key from legacy import
  notes           text,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL, updated_by uuid NOT NULL,
  archived_at     timestamptz
);
CREATE INDEX client_name_trgm ON register.client USING gin (legal_name gin_trgm_ops);

CREATE TABLE register.client_bank_account (
  id          uuid PRIMARY KEY,
  client_id   uuid NOT NULL REFERENCES register.client(id),
  iban        text NOT NULL UNIQUE CHECK (iban ~ '^MD[0-9]{2}[A-Z0-9]{20}$'),  -- MD IBAN is 24 chars
  bank_bic    text,
  is_primary  boolean NOT NULL DEFAULT false,
  archived_at timestamptz
);
CREATE UNIQUE INDEX one_primary_iban ON register.client_bank_account (client_id)
  WHERE is_primary AND archived_at IS NULL;

CREATE TABLE register.client_contact (                    -- personal data
  id uuid PRIMARY KEY,
  client_id uuid NOT NULL REFERENCES register.client(id),
  full_name text NOT NULL, position text, phone text, email citext,
  receives_documents boolean NOT NULL DEFAULT false,
  archived_at timestamptz
);

CREATE TYPE register.building_type AS ENUM ('residential','commercial');

CREATE TABLE register.building (
  id            uuid PRIMARY KEY,
  client_id     uuid NOT NULL REFERENCES register.client(id),
  type          register.building_type NOT NULL,          -- drives VAT via billing.vat_rule
  name          text,
  address_line  text NOT NULL,                            -- 'str. Dacia 23'
  locality      text NOT NULL DEFAULT 'Chișinău',
  district      text,
  lat numeric(9,6), lon numeric(9,6),
  external_ref  text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL, updated_by uuid NOT NULL,
  archived_at   timestamptz
);
CREATE INDEX building_client_idx  ON register.building (client_id);
CREATE INDEX building_address_trgm ON register.building USING gin (address_line gin_trgm_ops);

CREATE TYPE register.equipment_kind AS ENUM
  ('passenger_elevator','freight_elevator','escalator','lifting_platform','other');

CREATE TABLE register.elevator (
  id               uuid PRIMARY KEY,
  building_id      uuid NOT NULL REFERENCES register.building(id),
  kind             register.equipment_kind NOT NULL DEFAULT 'passenger_elevator',
  internal_code    text NOT NULL UNIQUE,                  -- 'L-000123', printed on statements
  entrance         text,                                  -- 'scara 2' / 'подъезд 2'
  registration_no  text,                                  -- state technical supervision number, if any
  manufacturer text, model text, serial_no text,
  capacity_kg int CHECK (capacity_kg > 0),
  stops smallint CHECK (stops > 0),
  commissioned_on  date,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','decommissioned')),
  external_ref     text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL, updated_by uuid NOT NULL,
  archived_at      timestamptz
);
CREATE INDEX elevator_building_idx ON register.elevator (building_id);

-- QR sticker per elevator (section 7.7). The token is an opaque identifier, not a credential:
-- opening it still requires a logged-in session. Rotating a tag (sticker damaged or copied)
-- revokes the old token; old stickers then show "sticker replaced" instead of the elevator.
CREATE TABLE register.elevator_qr_tag (
  id            uuid PRIMARY KEY,
  elevator_id   uuid NOT NULL REFERENCES register.elevator(id),
  token         text NOT NULL UNIQUE CHECK (token ~ '^[a-z2-7]{16}$'),  -- 80 random bits, base32, URL /e/{token}
  issued_at     timestamptz NOT NULL DEFAULT now(),
  issued_by     uuid NOT NULL,
  printed_at    timestamptz,                         -- set when included in a label PDF
  revoked_at    timestamptz,
  revoked_reason text
);
CREATE UNIQUE INDEX elevator_qr_tag_active_uq ON register.elevator_qr_tag (elevator_id)
  WHERE revoked_at IS NULL;                          -- one live sticker per elevator

CREATE TYPE register.idle_fee_policy AS ENUM
  ('pro_rata_calendar_days','fixed_per_idle_day','waive_if_idle_at_least','no_adjustment');

CREATE TABLE register.contract (
  id                  uuid PRIMARY KEY,
  client_id           uuid NOT NULL REFERENCES register.client(id),
  kind                text NOT NULL DEFAULT 'servicing' CHECK (kind IN ('servicing','installation','supply')),
  number              text NOT NULL UNIQUE,
  signed_on           date NOT NULL,
  validity            daterange NOT NULL CHECK (NOT isempty(validity)),
  payment_terms_days  smallint NOT NULL DEFAULT 15 CHECK (payment_terms_days BETWEEN 0 AND 180),
  idle_fee_policy     register.idle_fee_policy NOT NULL DEFAULT 'pro_rata_calendar_days',
  idle_fee_params     jsonb NOT NULL DEFAULT '{}'::jsonb,   -- validated by Zod per policy
  status              text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','terminated')),
  scan_file_id        uuid,                                 -- documents.file
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL, updated_by uuid NOT NULL,
  CHECK (
    (idle_fee_policy = 'fixed_per_idle_day'     AND idle_fee_params ? 'perDayBani') OR
    (idle_fee_policy = 'waive_if_idle_at_least' AND idle_fee_params ? 'thresholdDays') OR
    idle_fee_policy IN ('pro_rata_calendar_days','no_adjustment')
  )
);
CREATE INDEX contract_client_idx ON register.contract (client_id);

CREATE TABLE register.contract_unit (                       -- an elevator covered by a contract
  id               uuid PRIMARY KEY,
  contract_id      uuid NOT NULL REFERENCES register.contract(id),
  elevator_id      uuid NOT NULL REFERENCES register.elevator(id),
  coverage         daterange NOT NULL CHECK (NOT isempty(coverage)),
  line_description_ro text NOT NULL DEFAULT 'Deservirea tehnică a ascensorului',
  line_description_ru text NOT NULL DEFAULT 'Техническое обслуживание лифта',
  EXCLUDE USING gist (elevator_id WITH =, coverage WITH &&)  -- one contract per elevator at a time
);
CREATE INDEX contract_unit_contract_idx ON register.contract_unit (contract_id);

CREATE TABLE register.fee_version (
  id                uuid PRIMARY KEY,
  contract_unit_id  uuid NOT NULL REFERENCES register.contract_unit(id),
  effective         daterange NOT NULL
                    CHECK (NOT isempty(effective) AND extract(day FROM lower(effective)) = 1),
  monthly_fee_bani  bigint NOT NULL CHECK (monthly_fee_bani >= 0),   -- net of VAT
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
  EXCLUDE USING gist (contract_unit_id WITH =, effective WITH &&)
);
```

Design decisions: fee changes take effect on the first day of a month (so at most one fee applies per unit per month); fees are stored net of VAT (to be confirmed, see section 13); coverage may start or end mid-month and is pro-rated by the engine.

Register import (`import_batch`, `import_row`) stores each uploaded XLSX row with its parse result and target entity id, so imports are dry-runnable, re-runnable and idempotent by `external_ref`.

### 5.4 Servicing

```sql
CREATE TABLE servicing.idle_period (
  id            uuid PRIMARY KEY,
  elevator_id   uuid NOT NULL REFERENCES register.elevator(id),
  period        daterange NOT NULL CHECK (NOT isempty(period) AND lower(period) IS NOT NULL),
                -- [first idle day, return-to-service day); upper NULL = still idle
  reason        text NOT NULL CHECK (reason IN
                  ('breakdown','awaiting_parts','client_request','power_outage',
                   'modernisation','inspection','other')),
  affects_fee   boolean NOT NULL DEFAULT true,
  status        text NOT NULL DEFAULT 'reported' CHECK (status IN ('reported','confirmed','rejected')),
  note          text,
  source        text NOT NULL DEFAULT 'web' CHECK (source IN ('web','telegram','import')),
  source_ref    uuid,                                        -- telegram.suggestion id (M5)
  reported_by   uuid NOT NULL,
  confirmed_by  uuid,
  confirmed_at  timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  CHECK ((status = 'confirmed') = (confirmed_by IS NOT NULL)),
  EXCLUDE USING gist (elevator_id WITH =, period WITH &&)
    WHERE (deleted_at IS NULL AND status <> 'rejected')
);
CREATE INDEX idle_period_range_idx ON servicing.idle_period USING gist (period)
  WHERE deleted_at IS NULL;
CREATE INDEX idle_period_open_idx ON servicing.idle_period (elevator_id)
  WHERE upper(period) IS NULL AND deleted_at IS NULL;

CREATE TABLE servicing.spare_part_charge (
  id               uuid PRIMARY KEY,
  elevator_id      uuid NOT NULL REFERENCES register.elevator(id),
  installed_on     date NOT NULL,                             -- decides the billing month
  part_name        text NOT NULL,
  part_code        text,
  quantity         numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit             text NOT NULL DEFAULT 'buc',
  unit_price_bani  bigint NOT NULL CHECK (unit_price_bani >= 0),  -- net
  billable         boolean NOT NULL DEFAULT true,               -- false = warranty / covered by fee
  status           text NOT NULL DEFAULT 'requested'
                   CHECK (status IN ('requested','approved','rejected')),
  approved_by uuid, approved_at timestamptz,
  procurement_request_id uuid,                                 -- M4/M5 link
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  deleted_at       timestamptz
);
CREATE INDEX spare_part_month_idx ON servicing.spare_part_charge (installed_on, elevator_id)
  WHERE deleted_at IS NULL AND status = 'approved';
```

```sql
-- Field history written from the QR page or the office (section 7.7).
CREATE TABLE servicing.service_log_entry (
  id            uuid PRIMARY KEY,
  elevator_id   uuid NOT NULL REFERENCES register.elevator(id),
  kind          text NOT NULL CHECK (kind IN
                  ('maintenance_visit','repair','inspection','emergency_call','note','document')),
  occurred_at   timestamptz NOT NULL,
  body          text CHECK (char_length(body) <= 5000),
  idle_period_id uuid REFERENCES servicing.idle_period(id),          -- when the visit opened/closed one
  spare_part_charge_id uuid REFERENCES servicing.spare_part_charge(id),
  source        text NOT NULL DEFAULT 'web' CHECK (source IN ('web','qr','telegram','import')),
  author_id     uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz
);
CREATE INDEX service_log_elevator_idx ON servicing.service_log_entry (elevator_id, occurred_at DESC)
  WHERE deleted_at IS NULL;

CREATE TABLE servicing.service_log_file (
  entry_id      uuid NOT NULL REFERENCES servicing.service_log_entry(id),
  file_id       uuid NOT NULL REFERENCES documents.file(id),
  position      smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (entry_id, file_id)
);

-- Who opened which elevator page by QR and when (proof-of-visit signal, not billing input).
CREATE TABLE servicing.qr_scan (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  elevator_id   uuid NOT NULL REFERENCES register.elevator(id),
  qr_tag_id     uuid NOT NULL REFERENCES register.elevator_qr_tag(id),
  user_id       uuid NOT NULL,
  scanned_at    timestamptz NOT NULL DEFAULT now(),
  geo           point,                               -- only if the user allowed location; off by default (decided)
  user_agent    text
);
CREATE INDEX qr_scan_elevator_idx ON servicing.qr_scan (elevator_id, scanned_at DESC);
```

The elevator history shown after a scan is a read model, not a table: `servicing.getElevatorHistory` merges service log entries, idle periods, spare-part charges and (with `billing.read`) the statement lines for that elevator, ordered by date, with keyset paging.

Only `confirmed` idle periods with `affects_fee = true` and `approved` billable parts feed billing. Edits to records dated in a locked period are refused by the service (via `PeriodLockPolicy`) and require a period reopen.

### 5.5 Billing

```sql
CREATE TABLE billing.vat_rule (
  id                uuid PRIMARY KEY,
  building_type     text NOT NULL CHECK (building_type IN ('residential','commercial')),
  line_kind         text NOT NULL CHECK (line_kind IN ('service_fee','spare_part','manual')),
  treatment         text NOT NULL CHECK (treatment IN ('standard','reduced','zero','exempt')),
  rate_bp           int  NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
  efactura_vat_code text NOT NULL,          -- code/marker required by the SFS XSD (verify)
  legal_basis       text NOT NULL,          -- Tax Code reference, entered by accounting
  effective         daterange NOT NULL CHECK (NOT isempty(effective)),
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (treatment <> 'exempt' OR rate_bp = 0),
  EXCLUDE USING gist (building_type WITH =, line_kind WITH =, effective WITH &&)
);
-- Seed (to be confirmed by the accountant):
-- commercial / service_fee  -> standard 2000 bp
-- residential / service_fee -> exempt 0 bp
-- spare_part rows per building type: accountant decides

CREATE TABLE billing.billing_period (
  month       date PRIMARY KEY CHECK (extract(day FROM month) = 1),
  status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open','review','closed')),
  generated_at timestamptz,
  closed_at   timestamptz, closed_by uuid,
  reopen_count int NOT NULL DEFAULT 0
);

CREATE TABLE billing.statement (                           -- the receivable: one per contract per month
  id                 uuid PRIMARY KEY,
  contract_id        uuid NOT NULL REFERENCES register.contract(id),
  client_id          uuid NOT NULL REFERENCES register.client(id),
  period_month       date NOT NULL REFERENCES billing.billing_period(month),
  number             text UNIQUE,                            -- 'SW-2027-00041', assigned at first approval
  issue_date         date,
  due_date           date,
  live_version_id    uuid,                                   -- latest non-draft, non-superseded version
  total_bani         bigint NOT NULL DEFAULT 0 CHECK (total_bani >= 0),   -- of live version
  paid_bani          bigint NOT NULL DEFAULT 0 CHECK (paid_bani >= 0),    -- sum of active allocations
  payment_status     text GENERATED ALWAYS AS (
                       CASE WHEN total_bani > 0 AND paid_bani >= total_bani THEN 'paid'
                            WHEN paid_bani > 0 THEN 'partial'
                            ELSE 'unpaid' END) STORED,
  inputs_stale       boolean NOT NULL DEFAULT false,         -- inputs changed after approval
  UNIQUE (contract_id, period_month)
);
CREATE INDEX statement_receivable_idx ON billing.statement (due_date)
  WHERE payment_status <> 'paid' AND live_version_id IS NOT NULL;
CREATE INDEX statement_client_idx ON billing.statement (client_id, period_month DESC);

CREATE TYPE billing.version_status AS ENUM
  ('draft','approved','uploaded','signed','delivered','rejected','superseded','cancelled');

CREATE TABLE billing.statement_version (
  id                   uuid PRIMARY KEY,
  statement_id         uuid NOT NULL REFERENCES billing.statement(id),
  version_no           int  NOT NULL CHECK (version_no >= 1),
  status               billing.version_status NOT NULL DEFAULT 'draft',
  corrects_version_id  uuid REFERENCES billing.statement_version(id),
  correction_reason    text,
  net_bani             bigint NOT NULL,
  vat_bani             bigint NOT NULL,
  total_bani           bigint NOT NULL CHECK (total_bani = net_bani + vat_bani),
  inputs_hash          char(64) NOT NULL,                     -- sha256 of canonical engine input
  engine_version       text NOT NULL,                         -- e.g. 'billing-engine@3'
  snapshot             jsonb NOT NULL,                        -- frozen client/contract/buildings/VAT rules used
  pdf_file_id          uuid,
  approved_by uuid, approved_at timestamptz,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (statement_id, version_no),
  CHECK (corrects_version_id IS NULL OR correction_reason IS NOT NULL),
  CHECK (status = 'draft' OR approved_by IS NOT NULL)
);
CREATE UNIQUE INDEX one_draft_per_statement ON billing.statement_version (statement_id)
  WHERE status = 'draft';
CREATE UNIQUE INDEX one_live_per_statement ON billing.statement_version (statement_id)
  WHERE status IN ('approved','uploaded','signed','delivered');

CREATE TABLE billing.statement_line (
  id                    uuid PRIMARY KEY,
  statement_version_id  uuid NOT NULL REFERENCES billing.statement_version(id),
  line_no               smallint NOT NULL,
  kind                  text NOT NULL CHECK (kind IN ('service_fee','spare_part','manual')),
  elevator_id           uuid REFERENCES register.elevator(id),
  building_id           uuid REFERENCES register.building(id),
  source_type           text CHECK (source_type IN ('contract_unit','spare_part_charge')),
  source_id             uuid,
  description           text NOT NULL,
  quantity              numeric(12,3) NOT NULL,
  unit                  text NOT NULL,
  unit_price_bani       bigint NOT NULL,
  net_bani              bigint NOT NULL CHECK (net_bani >= 0),
  vat_rule_id           uuid NOT NULL REFERENCES billing.vat_rule(id),
  vat_treatment         text NOT NULL,
  vat_rate_bp           int  NOT NULL,
  vat_bani              bigint NOT NULL CHECK (vat_bani >= 0),
  total_bani            bigint NOT NULL CHECK (total_bani = net_bani + vat_bani),
  calculation           jsonb NOT NULL,   -- {daysInMonth, coveredDays, idleDays, billableDays,
                                          --  baseFeeBani, policy, params, idlePeriodIds[]}
  UNIQUE (statement_version_id, line_no)
);
CREATE INDEX statement_line_source_idx ON billing.statement_line (source_type, source_id);

-- Immutability: rows of non-draft versions cannot change.
CREATE FUNCTION billing.forbid_non_draft_line_change() RETURNS trigger AS $$
BEGIN
  IF (SELECT status FROM billing.statement_version
      WHERE id = COALESCE(OLD.statement_version_id, NEW.statement_version_id)) <> 'draft' THEN
    RAISE EXCEPTION 'statement_line of a non-draft version is immutable';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$ LANGUAGE plpgsql;
CREATE TRIGGER statement_line_immutable BEFORE UPDATE OR DELETE ON billing.statement_line
  FOR EACH ROW EXECUTE FUNCTION billing.forbid_non_draft_line_change();
-- A similar trigger on statement_version blocks changes to money columns, snapshot,
-- inputs_hash and engine_version once status <> 'draft'.

CREATE TABLE billing.doc_sequence (                         -- gapless numbering per year
  name        text NOT NULL,                                -- 'statement'
  year        int  NOT NULL,
  next_value  int  NOT NULL DEFAULT 1,
  PRIMARY KEY (name, year)
);   -- incremented with SELECT ... FOR UPDATE inside the approval transaction

CREATE TABLE billing.efactura_submission (
  id                    uuid PRIMARY KEY,
  statement_version_id  uuid NOT NULL REFERENCES billing.statement_version(id),
  idempotency_key       text NOT NULL UNIQUE,                -- 'efactura:post:{statement_version_id}'
  supplier_reference    text NOT NULL,                       -- our statement number + version, sent in XML
  state                 text NOT NULL DEFAULT 'pending' CHECK (state IN
                          ('pending','in_flight','unknown','draft_created','signed',
                           'rejected','failed_permanent')),
  attempts              int NOT NULL DEFAULT 0,
  efactura_invoice_id   text UNIQUE,
  efactura_series       text,
  efactura_number       text,
  efactura_status_raw   text,
  last_error_code       text,
  last_error_message    text,
  request_file_id       uuid,                                -- raw XML request (documents.file)
  response_file_id      uuid,                                -- raw SOAP response
  next_check_at         timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX efactura_due_check_idx ON billing.efactura_submission (next_check_at)
  WHERE state IN ('unknown','draft_created');

CREATE TABLE billing.payment (
  id                    uuid PRIMARY KEY,
  client_id             uuid REFERENCES register.client(id),   -- null = unidentified (M3)
  received_on           date NOT NULL,
  amount_bani           bigint NOT NULL CHECK (amount_bani > 0),
  currency              char(3) NOT NULL DEFAULT 'MDL' CHECK (currency = 'MDL'),
  method                text NOT NULL CHECK (method IN ('bank_transfer','cash','offset','other')),
  reference             text,                                  -- payment order no. / purpose text
  source                text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','bank_feed')),
  bank_transaction_id   uuid UNIQUE,                           -- bank.bank_transaction (M3)
  recorded_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz, voided_by uuid, void_reason text,
  CHECK ((voided_at IS NULL) = (void_reason IS NULL))
);
CREATE INDEX payment_client_idx ON billing.payment (client_id, received_on DESC);

CREATE TABLE billing.payment_allocation (
  id             uuid PRIMARY KEY,
  payment_id     uuid NOT NULL REFERENCES billing.payment(id),
  statement_id   uuid NOT NULL REFERENCES billing.statement(id),
  amount_bani    bigint NOT NULL CHECK (amount_bani > 0),
  allocated_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz, reversed_by uuid
);
CREATE INDEX allocation_statement_idx ON billing.payment_allocation (statement_id)
  WHERE reversed_at IS NULL;
```

Allocations reference the logical `statement`, not a version, so a correction does not orphan payments; outstanding is `statement.total_bani - statement.paid_bani`. The service enforces `sum(active allocations of a payment) <= payment.amount_bani` while holding `SELECT ... FOR UPDATE` on the payment row, and recomputes `statement.paid_bani` in the same transaction. Unallocated payment amounts are client credit. Overdue is derived at query time: `payment_status <> 'paid' AND due_date < current_date`.

**Version status machine**

```mermaid
stateDiagram-v2
  [*] --> draft: generate
  draft --> draft: regenerate (inputs changed)
  draft --> approved: approve (number + issue/due date assigned)
  draft --> cancelled: discard (no number yet)
  approved --> uploaded: e-Factura draft created
  approved --> superseded: correction before upload
  uploaded --> signed: accountant signed in e-Factura (status sync)
  uploaded --> rejected: e-Factura validation/recipient rejected
  uploaded --> superseded: correction (draft deleted/annulled in e-Factura)
  signed --> delivered: recipient accepted / delivery confirmed
  signed --> superseded: corrective invoice issued
  delivered --> superseded: corrective invoice issued
  rejected --> superseded: correction
```

Payment status (`unpaid`, `partial`, `paid`, derived `overdue`) is orthogonal to the fiscal lifecycle and lives on `statement`, not on the version.

### 5.6 Platform, documents and audit

```sql
CREATE TABLE audit.audit_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  actor_type   text NOT NULL CHECK (actor_type IN ('user','system','telegram')),
  actor_id     uuid,
  actor_label  text NOT NULL,                       -- 'ion.popescu' / 'worker:efactura'
  on_behalf_of uuid,                                -- user who triggered a system job
  action       text NOT NULL,                       -- permission-style verb: 'billing.statement.approve'
  entity_type  text NOT NULL,
  entity_id    uuid NOT NULL,
  before       jsonb,
  after        jsonb,
  reason       text,
  request_id   uuid,
  ip           inet,
  user_agent   text
);
CREATE INDEX audit_entity_idx ON audit.audit_log (entity_type, entity_id, occurred_at DESC);
CREATE INDEX audit_actor_idx  ON audit.audit_log (actor_id, occurred_at DESC);
-- app role: INSERT + SELECT only (no UPDATE/DELETE grants).

CREATE TABLE documents.file (
  id               uuid PRIMARY KEY,
  bucket           text NOT NULL,
  object_key       text NOT NULL UNIQUE,            -- '{module}/{yyyy}/{mm}/{uuid}'
  original_name    text NOT NULL,
  mime_type        text NOT NULL,                   -- sniffed, not trusted from client
  size_bytes       bigint NOT NULL CHECK (size_bytes > 0),
  sha256           char(64) NOT NULL,
  owner_module     text NOT NULL,
  scan_status      text NOT NULL DEFAULT 'not_scanned'
                   CHECK (scan_status IN ('not_scanned','clean','infected','skipped')),
  uploaded_by      uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);

CREATE TABLE platform.idempotency_key (
  actor_id      uuid NOT NULL,
  key           text NOT NULL CHECK (length(key) BETWEEN 8 AND 128),
  scope         text NOT NULL,                      -- 'POST /api/v1/billing/periods/{m}/generate'
  request_hash  char(64) NOT NULL,
  status        text NOT NULL CHECK (status IN ('in_progress','completed')),
  response      jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, key)
);

CREATE TABLE platform.integration_credential (
  provider      text PRIMARY KEY,                   -- 'efactura','saltedge','elevenlabs',...
  ciphertext    bytea NOT NULL,                     -- AES-256-GCM
  nonce         bytea NOT NULL,
  key_version   int   NOT NULL,
  meta          jsonb NOT NULL DEFAULT '{}'::jsonb, -- non-secret: username, endpoint, expiry
  rotated_at    timestamptz NOT NULL DEFAULT now(),
  rotated_by    uuid NOT NULL
);
```

### 5.7 ER diagram (MVP)

```mermaid
erDiagram
  USER ||--o{ USER_PERMISSION_OVERRIDE : has
  ROLE ||--o{ USER : assigned
  ROLE ||--o{ ROLE_PERMISSION : grants
  PERMISSION ||--o{ ROLE_PERMISSION : in
  PERMISSION ||--o{ USER_PERMISSION_OVERRIDE : targets

  CLIENT ||--o{ CLIENT_BANK_ACCOUNT : owns
  CLIENT ||--o{ CLIENT_CONTACT : has
  CLIENT ||--o{ BUILDING : owns
  BUILDING ||--o{ ELEVATOR : contains
  CLIENT ||--o{ CONTRACT : signs
  CONTRACT ||--o{ CONTRACT_UNIT : covers
  ELEVATOR ||--o{ CONTRACT_UNIT : "covered by (non-overlapping)"
  CONTRACT_UNIT ||--o{ FEE_VERSION : "priced by (dated)"

  ELEVATOR ||--o{ IDLE_PERIOD : "stood idle (non-overlapping)"
  ELEVATOR ||--o{ SPARE_PART_CHARGE : "received parts"
  ELEVATOR ||--o{ ELEVATOR_QR_TAG : "labelled by (one live)"
  ELEVATOR ||--o{ SERVICE_LOG_ENTRY : history
  SERVICE_LOG_ENTRY ||--o{ SERVICE_LOG_FILE : attaches
  FILE ||--o{ SERVICE_LOG_FILE : stored_as
  ELEVATOR_QR_TAG ||--o{ QR_SCAN : scanned

  BILLING_PERIOD ||--o{ STATEMENT : contains
  CONTRACT ||--o{ STATEMENT : "billed monthly"
  STATEMENT ||--|{ STATEMENT_VERSION : versions
  STATEMENT_VERSION ||--|{ STATEMENT_LINE : lines
  VAT_RULE ||--o{ STATEMENT_LINE : applied
  STATEMENT_VERSION ||--o| EFACTURA_SUBMISSION : uploaded_as
  STATEMENT_VERSION |o--o| STATEMENT_VERSION : corrects

  CLIENT ||--o{ PAYMENT : pays
  PAYMENT ||--o{ PAYMENT_ALLOCATION : split_into
  STATEMENT ||--o{ PAYMENT_ALLOCATION : settled_by
```

### 5.8 Later modules (outline)

| Schema | Tables (key columns) | Notes |
|---|---|---|
| `bank` (M3) | `bank_account(id, iban, currency, feed_kind)`, `bank_consent(id, provider, consent_id, status, valid_until, frequency_per_day, last_used_at)`, `bank_import(id, file_id, format, period, row_count, status)`, `bank_transaction(id, bank_account_id, source, external_id, booking_date, value_date, amount_bani, direction, counterparty_name, counterparty_iban, counterparty_idno, purpose, raw jsonb, dedup_hash UNIQUE)`, `match_suggestion(id, bank_transaction_id, target_type, target_id, rule, confidence, status)`, `expense_category` | `UNIQUE (bank_account_id, external_id)` for API rows; `dedup_hash` = sha256(account, booking_date, amount, counterparty_iban, purpose) for file rows |
| `projects` (M4) | `project(id, client_id, building_id, sales_contract_id, title, stage, status)`, `project_stage(id, project_id, kind, started_at, completed_at)`, `board_column(id, project_id, position, name)`, `task(id, project_id, column_id, position numeric, title, department_role, due_on, status)`, `task_assignee`, `task_comment`, `task_event(id, task_id, type, data, actor_id, at)` | `task_event` doubles as project history |
| `procurement` (M4/M5) | `supplier`, `purchase_request(id, origin_type, origin_id, status)`, `purchase_request_line`, `purchase_order` | Origin = servicing part, project stage, or Telegram suggestion |
| `sales` (M6) | `lead`, `opportunity(stage, position)`, `vendor_spec_request`, `offer(version, status)`, `offer_line`, `offer_approval`, `sales_contract(number, registered_on, milestones jsonb)` | Approved offer -> project + contract via events |
| `telegram` (M5) | `chat(id, tg_chat_id, kind)`, `inbound_update(update_id PK, payload jsonb, received_at, processed_at)`, `message`, `media(file_id, tg_file_unique_id UNIQUE)`, `transcript(provider, language, text, confidence)`, `suggestion(id, message_ids[], proposal jsonb, status, decided_by)` | `update_id` PK gives webhook idempotency |
| `notifications` | `notification(user_id, template, data, read_at)`, `notification_preference`, `delivery(channel, status)` | |
| `reporting` (M7) | materialized views over `v_public_*` | refreshed on `billing.period.closed` and nightly |
| `payroll` (M8, if in scope) | `salary_period`, `salary_line` | separate schema, `payroll.*` permissions marked sensitive |

---

## 6. Billing algorithm

### 6.1 Contract

```ts
// modules/billing/engine/types.ts
export type IsoDate = string;               // 'YYYY-MM-DD'
export type Bani = bigint;
export type DateRange = { from: IsoDate; to: IsoDate | null };   // [from, to)

export type IdlePolicy =
  | { kind: 'pro_rata_calendar_days' }
  | { kind: 'fixed_per_idle_day'; perDayBani: Bani }
  | { kind: 'waive_if_idle_at_least'; thresholdDays: number }
  | { kind: 'no_adjustment' };

export interface StatementInput {
  engineVersion: 'billing-engine@1';
  period: { year: number; month: number };             // calendar month, Europe/Chisinau
  contract: { id: string; number: string; validity: DateRange; idlePolicy: IdlePolicy };
  units: Array<{
    contractUnitId: string; elevatorId: string; elevatorCode: string;
    building: { id: string; type: 'residential' | 'commercial'; address: string };
    coverage: DateRange;
    monthlyFeeBani: Bani;                                // fee version effective on day 1 of the month
    descriptionRo: string;
  }>;
  idlePeriods: Array<{ id: string; elevatorId: string; range: DateRange }>;   // confirmed, affects_fee
  spareParts: Array<{ id: string; elevatorId: string; installedOn: IsoDate; name: string;
                      quantity: string; unit: string; unitPriceBani: Bani }>;  // approved, billable
  vatRules: Array<{ id: string; buildingType: 'residential' | 'commercial';
                    lineKind: 'service_fee' | 'spare_part'; treatment: string;
                    rateBp: number; effective: DateRange }>;
}

export interface StatementResult {
  lines: StatementLineDraft[];                          // ordered: fees by elevator code, then parts by date
  netBani: Bani; vatBani: Bani; totalBani: Bani;
  inputsHash: string;                                   // sha256 of canonical JSON (sorted keys, ids sorted)
  warnings: Array<{ code: 'NO_VAT_RULE' | 'ZERO_FEE' | 'FULLY_IDLE' | 'IDLE_OUTSIDE_COVERAGE'; ref: string }>;
}

export function computeStatement(input: StatementInput): StatementResult;   // pure, total, deterministic
```

The service layer (`billing.generatePeriod`) loads inputs through `register.getBillableUnits(month)` and `servicing.getBillingInputs(month, elevatorIds)`, groups by contract, calls `computeStatement` once per contract, and persists results. The engine throws only on programmer errors; missing VAT rules become a blocking warning that prevents approval.

### 6.2 Per service-fee line

For each contract unit and month `M` with `D` calendar days:

1. `covered` = set of days in `M ∩ unit.coverage ∩ contract.validity`.
2. `idle` = days in `covered` that fall inside any confirmed, fee-affecting idle period. A day counts as idle if it lies in `[first idle day, return-to-service day)`, so the day the elevator stops is idle and the day it returns is billable. Open-ended periods are clipped to the month end.
3. `billable = |covered| - |idle|`.
4. Base amount for partial coverage: `base = round(fee * |covered| / D)`.
5. Apply the contract's idle policy:
   - `pro_rata_calendar_days` (**default**): `net = round(fee * billable / D)`.
   - `fixed_per_idle_day`: `net = max(0, base - perDayBani * |idle|)`.
   - `waive_if_idle_at_least`: `net = |idle| >= thresholdDays ? 0 : base`.
   - `no_adjustment`: `net = base`.
6. One line per elevator per month, `quantity = 1`, `unit = 'lună'`, `unit_price = net`. The idle adjustment is not a separate negative line; the breakdown (`baseFeeBani`, `idleDays`, `billableDays`, policy, idle period ids) is stored in `calculation` and printed on the statement PDF ("Staționare 12 zile: 08.03 - 19.03"). This keeps e-Factura lines non-negative.
7. Lines with `net = 0` are kept on the statement (with `FULLY_IDLE` warning) for transparency but excluded from the e-Factura XML if the XSD rejects zero lines (verify).

`round` is **half away from zero to the nearest ban**, implemented with `bigint`: `roundDiv(a, b) = (2a + b) / (2b)` for non-negative `a`, `b` (integer division). No floating point.

### 6.3 Spare-part lines

`net = roundDiv(quantity_milli * unitPriceBani, 1000)` where `quantity_milli` is the quantity scaled by 1000 (numeric(12,3) parsed exactly from string). One line per part charge, dated in the month of `installed_on`.

### 6.4 VAT per line

1. Find the single `vat_rule` with matching `buildingType`, `lineKind` and `effective` containing the **last day of the billing month** (the tax point convention; confirm with the accountant).
2. `vat = roundDiv(net * rateBp, 10000)`; exempt and zero treatments yield `vat = 0` and carry their treatment code to the XML.
3. `total = net + vat` per line. Statement totals are sums of line values; totals are never re-rounded. If SFS validation turns out to compute VAT on per-rate subtotals instead, the engine gets a new `engineVersion` with group rounding, and old versions remain reproducible with their own engine version.

### 6.5 Worked example

Commercial building, contract fee 1,350.00 MDL/month (135000 bani), policy `pro_rata_calendar_days`, March 2027 (`D = 31`), idle period `[2027-03-08, 2027-03-20)` confirmed, `affects_fee = true`.

| Step | Value |
|---|---|
| covered days | 31 |
| idle days | 8..19 March = 12 |
| billable days | 19 |
| net | roundDiv(135000 × 19, 31) = roundDiv(2565000, 31) = 82741.94 -> **82742 bani = 827.42 MDL** |
| VAT (commercial, standard 2000 bp) | roundDiv(82742 × 2000, 10000) = 16548.4 -> **16548 bani = 165.48 MDL** |
| line total | **99290 bani = 992.90 MDL** |

The same elevator in a residential building: VAT exempt, `vat = 0`, total 827.42 MDL. With `fixed_per_idle_day` at 30.00 MDL/day: `net = 135000 - 3000 × 12 = 99000` (990.00 MDL). With `waive_if_idle_at_least` 15 days: `net = 135000` (12 < 15).

### 6.6 Month close and regeneration

Process for month `M` (target: one working day):

1. **Servicing cut-off** (default: 2nd working day of `M+1`): Head of Servicing resolves all `reported` idle periods in `M` (confirm or reject) and approves parts. The billing screen shows a blocking checklist: unconfirmed idle periods, open-ended periods, units without fee, elevators without contract.
2. **Generate**: `billing.generate-period` creates or replaces the draft version for every active contract. Idempotent: if a draft exists and its `inputs_hash` is unchanged, it is left untouched. Period status becomes `review`.
3. **Review**: table with diff against month `M-1` per statement (total delta, idle days, parts), filters for warnings.
4. **Approve** (bulk): assigns gapless numbers, issue date (default last day of `M`; configurable), due date = issue date + `payment_terms_days`, freezes snapshot, emits events (PDF render).
5. **Upload to e-Factura** (bulk) and **sign** in e-Factura UI; status sync job moves versions to `signed`/`delivered`.
6. **Close**: allowed when all statements are at least `uploaded` or explicitly `cancelled`. After close, servicing edits dated in `M` are refused.

Regeneration rules:

- Drafts: regenerated freely; replaced in one transaction (delete draft lines, insert new).
- Approved or later: never recomputed. When a servicing or register event touches inputs of a locked statement, billing recomputes the hash in the background and sets `statement.inputs_stale = true` with a notification to accounting.
- Corrections: `billing.createCorrection(statementId, reason)` requires `billing.statement.correct`, reopens the period if closed (requires `billing.period.reopen`), generates version `n+1` as draft with `corrects_version_id`. On approval the previous live version becomes `superseded`. If the previous version was already in e-Factura, the new version is submitted as a correction according to the SFS correction procedure (exact mechanism to be verified; see section 13).
- Manual lines (`kind = 'manual'`) are allowed only with `billing.statement.manual_line` and always require a reason; they are counted in the "statements needing manual correction" success metric.

### 6.7 Tests for the engine

- **Golden files**: `tests/golden/billing/*.json` each holds `{input, expected}`; at least: full month, mid-month start, mid-month termination, idle spanning month boundaries, open-ended idle, two idle periods, fully idle month, each policy, residential vs commercial, VAT rate change mid-year, parts with fractional quantity, zero fee, February in leap year (2028). The accountant reviews and signs off the golden set; any change to an expected file needs a code-review approval from the billing owner.
- **Property tests** (fast-check): `0 <= net <= fee`; `idle + billable = covered`; more idle days never increases `net`; `vat = 0` when treatment is exempt; `total = net + vat` for every line and the statement; determinism (`computeStatement(x)` twice gives identical output and hash); permutation invariance (shuffling input arrays does not change output); `pro_rata` with zero idle equals `base`.
- **Reproducibility test**: for every persisted version in staging, re-running the engine version recorded on it against its snapshot reproduces the stored lines exactly.

---

## 7. API contracts

### 7.1 Server actions (internal)

Each action lives in `modules/<m>/actions.ts`, parses input with a Zod schema exported from the module, and returns:

```ts
export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; problem: Problem };        // same shape as RFC 9457 body (7.3)
```

MVP actions (permission in brackets):

| Module | Action | Permission |
|---|---|---|
| identity | `createUser`, `setUserRole`, `grantPermission`, `revokePermission`, `deactivateUser`, `resetUserTwoFactor` | `identity.user.manage` |
| register | `createClient`, `updateClient`, `archiveClient` | `register.client.write` |
| register | `createBuilding`, `updateBuilding`, `setBuildingType` | `register.building.write`, `register.building.set_type` |
| register | `createElevator`, `updateElevator` | `register.elevator.write` |
| register | `createContract`, `attachElevatorToContract`, `endCoverage`, `setMonthlyFee`, `setIdlePolicy` | `register.contract.write`, `register.fee.write` |
| register | `startImport`, `commitImport` | `register.import` |
| servicing | `recordIdlePeriod`, `endIdlePeriod`, `deleteIdlePeriod` | `servicing.idle.write` |
| servicing | `confirmIdlePeriod`, `rejectIdlePeriod` | `servicing.idle.confirm` |
| servicing | `recordSparePart`, `approveSparePart` | `servicing.parts.write`, `servicing.parts.approve` |
| servicing | `addServiceLogEntry`, `editServiceLogEntry` (author, within 24 h), `deleteServiceLogEntry` | `servicing.log.write` |
| register | `issueQrTags`, `rotateQrTag` | `register.qr.manage` |
| billing | `generatePeriod`, `approveVersions`, `discardDraft` | `billing.statement.generate`, `billing.statement.approve` |
| billing | `createCorrection`, `addManualLine` | `billing.statement.correct`, `billing.statement.manual_line` |
| billing | `requestEfacturaUpload`, `syncEfacturaStatus` | `billing.efactura.upload` |
| billing | `recordPayment`, `allocatePayment`, `reverseAllocation`, `voidPayment` | `billing.payment.write` |
| billing | `closePeriod`, `reopenPeriod` | `billing.period.close`, `billing.period.reopen` |
| billing | `createVatRule` | `billing.vat_rule.write` |

Example:

```ts
// modules/servicing/schemas.ts
export const recordIdlePeriodInput = z.object({
  elevatorId: z.uuid(),
  from: z.iso.date(),
  to: z.iso.date().nullable(),                       // return-to-service date (exclusive), null = still idle
  reason: z.enum(['breakdown','awaiting_parts','client_request','power_outage',
                  'modernisation','inspection','other']),
  affectsFee: z.boolean().default(true),
  note: z.string().max(2000).optional(),
}).refine(v => v.to === null || v.to > v.from, { path: ['to'], message: 'to_after_from' });

// modules/servicing/actions.ts
'use server';
export async function recordIdlePeriod(raw: unknown): Promise<ActionResult<{ id: string }>> {
  return runAction(raw, recordIdlePeriodInput, (ctx, input) => servicing.recordIdlePeriod(ctx, input));
}
```

`runAction` (platform) resolves the session into `ActorContext`, maps Zod errors to `validation` problems, maps domain errors (`OverlappingIdlePeriod`, `PeriodLocked`, `Forbidden`) to problem types, logs with request id, and calls `revalidatePath` for affected routes.

### 7.2 HTTP route handlers (`/api/v1`)

Conventions: JSON, camelCase, money as integer bani in fields ending `Bani` (plus `currency: "MDL"` on money objects in list views), dates `YYYY-MM-DD`, instants RFC 3339 UTC. Authentication by Better Auth session cookie (same origin) or, for service accounts, `Authorization: Bearer <token>` (API keys, M3+). All mutating endpoints accept `Idempotency-Key`. Versioning: path prefix `/api/v1`; breaking changes go to `/api/v2` with the old version kept for one milestone. `/api/auth/*` belongs to Better Auth and is not versioned; `/api/telegram/webhook` is fixed by Telegram's contract.

| Method | Path | Purpose | Request | Response | Permission |
|---|---|---|---|---|---|
| GET | `/api/v1/health` | liveness + DB, storage, queue lag | none | `{status, db, storage, queueLagSeconds, version}` | public (no details unless authenticated) |
| GET | `/api/v1/clients` | search clients | `?q&archived&cursor&limit` | `Page<ClientSummary>` | `register.read` |
| GET | `/api/v1/clients/{id}` | client detail | | `ClientDetail` (buildings, contracts) | `register.read` |
| GET | `/api/v1/elevators` | elevator list | `?q&buildingId&clientId&status&idleOn&cursor&limit` | `Page<ElevatorSummary>` | `register.read` |
| GET | `/api/v1/idle-periods` | idle periods | `?from&to&elevatorId&status&cursor&limit` | `Page<IdlePeriod>` | `servicing.read` |
| GET | `/api/v1/billing/periods/{month}` | period status + checklist | `month=YYYY-MM` | `{month, status, checklist:{unconfirmedIdle, unitsWithoutFee, missingVatRule}, counts}` | `billing.read` |
| POST | `/api/v1/billing/periods/{month}/generate` | start generation | `{}` + `Idempotency-Key` | `202 {jobId}` | `billing.statement.generate` |
| GET | `/api/v1/billing/periods/{month}/statements` | statements of month | `?status&paymentStatus&overdue&clientId&cursor&limit` | `Page<StatementSummary>` | `billing.read` |
| GET | `/api/v1/statements/{id}` | statement + live/draft version + lines | | `StatementDetail` | `billing.read` |
| GET | `/api/v1/statements/{id}/versions/{n}/pdf` | PDF download | | `302` to presigned URL (5 min) | `billing.read` |
| GET | `/api/v1/receivables` | unpaid/overdue | `?clientId&overdueOnly&cursor&limit` | `Page<Receivable>` | `billing.read` |
| POST | `/api/v1/payments` | record payment | `{clientId, receivedOn, amountBani, method, reference, allocations:[{statementId, amountBani}]}` + `Idempotency-Key` | `201 Payment` | `billing.payment.write` |
| GET | `/api/v1/exports/statements.xlsx` | accountant export | `?month` | XLSX stream | `billing.export` |
| POST | `/api/v1/imports/register` | upload register XLSX | multipart `file`, `dryRun` | `202 {importId, jobId}` | `register.import` |
| GET | `/api/v1/imports/{id}` | import report | | `{status, rows:{ok, errors:[{row, field, code}]}}` | `register.import` |
| GET | `/api/v1/jobs/{id}` | job progress | | `{state, progress, result?, problem?}` | owner or `admin.jobs.read` |
| GET | `/api/v1/files/{id}` | file download | | `302` presigned URL | per owning module rule |
| GET | `/e/{token}` (page, not JSON) | QR scan entry | | `302` to `/{locale}/m/elevators/{id}`; login redirect if no session; "sticker replaced" page if revoked | any logged-in user with `register.read` |
| GET | `/api/v1/elevators/{id}/history` | elevator timeline | `?kinds&cursor&limit` | `Page<HistoryItem>` (`kind`, `occurredAt`, `summary`, `files[]`, `author`) | `servicing.read` |
| POST | `/api/v1/elevators/{id}/log-entries` | add visit/note with files | `{kind, occurredAt, body?, fileIds[], idlePeriodId?, sparePartChargeId?}` + `Idempotency-Key` | `201 ServiceLogEntry` | `servicing.log.write` |
| POST | `/api/v1/uploads` | start upload | `{fileName, mimeType, sizeBytes, sha256, ownerModule:'servicing'}` | `201 {fileId, uploadUrl (presigned PUT, 15 min), maxBytes}` | `servicing.log.write` |
| POST | `/api/v1/uploads/{fileId}/complete` | finish upload | `{}` | `200 {fileId, scanStatus}` after size, hash and magic-byte check | uploader |
| GET | `/api/v1/qr-labels.pdf` | printable sticker sheet | `?elevatorIds[]` or `?buildingId` or `?unprinted=true` | PDF stream (A4, 24 labels) | `register.qr.manage` |
| GET | `/api/v1/audit` | entity history | `?entityType&entityId&cursor&limit` | `Page<AuditEntry>` | `audit.read` |

Later: `POST /api/v1/bank/imports` (M3), `GET /api/v1/bank/consents/callback` (M3, SCA redirect return, validates `state`), `POST /api/telegram/webhook` (M5), `GET /api/v1/reports/*` (M7).

Pagination: keyset cursors. `limit` default 50, max 200. Response shape:

```ts
type Page<T> = { items: T[]; nextCursor: string | null };  // cursor = base64url(JSON of last sort key + id)
```

Idempotency: for `POST` with `Idempotency-Key`, the handler inserts `(actor_id, key)` with `in_progress`; a concurrent duplicate gets `409 idempotency-in-progress`; a completed duplicate with the same `request_hash` replays the stored response; a different body with the same key gets `422 idempotency-key-reused`. Keys expire after 48 hours. Server actions use the same helper with a key generated on form mount.

### 7.3 Error format (RFC 9457)

`Content-Type: application/problem+json`

```json
{
  "type": "https://ops.lift.md/problems/period-locked",
  "title": "Billing period is locked",
  "status": 409,
  "detail": "March 2027 is closed. Reopen it to change idle periods dated in that month.",
  "instance": "/api/v1/idle-periods",
  "code": "period_locked",
  "requestId": "0193f1c2-...",
  "errors": [{ "path": "from", "code": "in_locked_period" }]
}
```

Problem `code` values are stable and translated client-side through next-intl (`problems.period_locked`). Standard codes: `validation` (422), `unauthenticated` (401), `forbidden` (403), `not_found` (404), `conflict` / `period_locked` / `overlapping_idle_period` / `invalid_transition` (409), `idempotency_in_progress` (409), `idempotency_key_reused` (422), `rate_limited` (429, `Retry-After`), `integration_unavailable` (503), `internal` (500, no details).

### 7.4 Webhooks

- **Telegram (M5)**: `POST /api/telegram/webhook`. Verifies `X-Telegram-Bot-Api-Secret-Token` (constant-time compare), rejects bodies > 1 MB, inserts the update into `telegram.inbound_update` keyed by `update_id` (duplicate = no-op), writes an outbox event, returns `200` within milliseconds. All processing is asynchronous. Bot privacy mode is disabled so it sees group messages; the bot only accepts updates from allow-listed chat ids.
- **Bank**: Berlin Group AIS has no push webhooks; the only inbound call is the browser redirect back after SCA (`/api/v1/bank/consents/callback?state=...`), validated against a single-use `state` stored with the pending consent.
- **e-Factura**: no webhooks; status is polled.

### 7.5 e-Factura adapter

```ts
// modules/billing/ports.ts
export interface EfacturaInvoiceDraft {
  supplierReference: string;          // 'SW-2027-00041/v1', used to reconcile after timeouts
  issueDate: IsoDate;
  buyer: { idno: string; name: string; address: string; iban?: string; vatPayerCode?: string };
  lines: Array<{ description: string; unit: string; quantity: string; unitPriceBani: bigint;
                 netBani: bigint; vatRateBp: number; vatCode: string; vatBani: bigint; totalBani: bigint }>;
  totals: { netBani: bigint; vatBani: bigint; totalBani: bigint };
  attachment?: { fileName: string; pdf: Uint8Array };          // statement of works, <= 10 MB
  correctsEfacturaInvoiceId?: string;                            // correction flow (to verify)
}

export type EfacturaPostOutcome =
  | { kind: 'created'; supplierReference: string; efacturaInvoiceId: string; series?: string; number?: string }
  | { kind: 'rejected'; supplierReference: string; code: string; message: string }   // permanent, fix data
  | { kind: 'transient'; supplierReference: string; message: string };              // retry after reconcile

export interface EFacturaGateway {
  postDrafts(drafts: EfacturaInvoiceDraft[]): Promise<EfacturaPostOutcome[]>;         // PostInvoices[WithAttachment]
  findBySupplierReference(ref: string, issuedBetween: DateRange): Promise<{ efacturaInvoiceId: string } | null>;
  checkStatus(ids: string[]): Promise<Array<{ efacturaInvoiceId: string; status: 'draft' | 'signed' | 'accepted' | 'rejected' | 'cancelled'; raw: string }>>;
  getTaxpayerInfo(idno: string): Promise<{ idno: string; name: string; address: string; vatPayer: boolean } | null>;
}
```

Reliability protocol for `efactura.post`:

1. Lock the submission row (`FOR UPDATE`), set `in_flight`, increment `attempts`, commit.
2. Build XML with `billing/efactura/mapper.ts`, validate against the SFS XSD locally (`xmllint` in the worker image); invalid XML is `failed_permanent` with no network call. Store request XML as a file.
3. Call `postDrafts`. On `created`: store ids, `state = draft_created`, version -> `uploaded`. On `rejected`: `state = rejected`, notify accounting. On timeout or `transient`: `state = unknown`.
4. Before any retry of an `unknown` submission, call `findBySupplierReference`; if found, record it as created. Only if not found, retry the post. This is what prevents duplicate fiscal invoices.
5. Batches of 20 with concurrency 1, because the SFS service is fragile and rate limits are undocumented.

### 7.6 BankFeed port (M3)

```ts
// modules/bank/ports.ts
export interface NormalizedBankTransaction {
  externalId: string | null;           // API transactionId; null for file rows (dedup by hash)
  accountIban: string;
  bookingDate: IsoDate;
  valueDate: IsoDate | null;
  amountBani: bigint;                  // always positive
  direction: 'credit' | 'debit';
  currency: 'MDL';
  counterpartyName: string | null;
  counterpartyIban: string | null;
  counterpartyIdno: string | null;     // parsed from purpose or remittance fields when present
  purpose: string;                     // remittanceInformationUnstructured / "Destinația plății"
  raw: unknown;                        // original row/JSON, stored for audit
}

export type BankFeedPull =
  | { kind: 'file'; fileId: string; format: 'xls' | 'xlsx' | 'csv' | '1c_exchange' }
  | { kind: 'window'; accountIban: string; from: IsoDate; to: IsoDate };

export interface BankFeed {
  readonly id: 'statement_file' | 'fincombank_berlin_group';
  pull(req: BankFeedPull): Promise<{ transactions: NormalizedBankTransaction[]; warnings: string[] }>;
}

export interface ConsentManagedBankFeed extends BankFeed {
  createConsent(input: { ibans: string[]; validUntil: IsoDate; frequencyPerDay: number; redirectUri: string; state: string })
    : Promise<{ consentId: string; scaRedirectUrl: string }>;
  getConsentStatus(consentId: string)
    : Promise<'received' | 'valid' | 'rejected' | 'expired' | 'revokedByPsu' | 'terminatedByTpp'>;
  deleteConsent(consentId: string): Promise<void>;
}
```

The Berlin Group adapter calls `POST /v1/consents`, `GET /v1/consents/{id}/status`, `GET /v1/accounts`, `GET /v1/accounts/{id}/balances`, `GET /v1/accounts/{id}/transactions?dateFrom&dateTo&bookingStatus=booked`, sending `X-Request-ID`, `Consent-ID`, `Digest`, `Signature` and `TPP-Signature-Certificate` headers when calling directly, or the aggregator's own auth when going through a licensed aggregator. It respects `frequencyPerDay` (unattended pulls limited to 4/day), honours `429` with `Retry-After` and exponential backoff, maps `CONSENT_EXPIRED`/`CONSENT_INVALID` to a `bank.consent.expiring.v1` notification asking an authorised user to redo SCA, and pages through `_links.next`.

Matching (in `bank`, feed-agnostic, operating only on `bank.bank_transaction` rows):

1. Credit with a statement number or e-Factura series/number in `purpose` and amount equal to that statement's outstanding: **auto-match** (creates `billing.payment` + allocation via `billing.recordPayment`).
2. Counterparty IBAN in `register.client_bank_account` or IDNO in purpose: client identified; if amount equals one open statement or the sum of the oldest open statements, **suggest** allocation; otherwise suggest unallocated payment (client credit).
3. Debits: suggest `expense_category` by counterparty rules.
4. Everything else: unmatched queue. Only rule 1 auto-applies; all other matches need a human click. Every decision is audited.

---

### 7.7 Elevator QR codes (MVP)

Added at Max's request on 2026-12-11. The choices below that were first proposed as guesses were approved by Max on 2026-12-11.

**What the sticker holds.** A URL `https://ops.lift.md/e/{token}`, where `token` is 16 base32 characters (80 random bits) from `register.elevator_qr_tag`. The token is not the elevator's id or internal code, so stickers can't be guessed or enumerated, and a damaged or copied sticker is replaced by rotating the tag without touching the elevator record. The sticker also prints the internal code (`L-000123`), the address and lift.md's service phone number in plain text, so it is useful even without a scan. Stickers are weatherproof labels placed in the cabin or machine room.

**Scan flow.**

```mermaid
sequenceDiagram
  participant P as Phone camera / browser
  participant A as app (Next.js)
  participant DB as Postgres
  participant S as MinIO
  P->>A: GET /e/{token}
  A->>DB: resolve token -> elevator (live tag?)
  alt no session
    A-->>P: 302 /login?next=/e/{token}  (login page shows only lift.md contacts)
  else revoked tag
    A-->>P: "Sticker replaced" page, no elevator data
  else ok
    A->>DB: INSERT servicing.qr_scan
    A-->>P: 302 /{locale}/m/elevators/{id}  (mobile page: status, open idle period, history, actions)
  end
  P->>A: POST /api/v1/uploads (metadata)
  A-->>P: presigned PUT URL
  P->>S: PUT file directly
  P->>A: POST /api/v1/uploads/{id}/complete, then addServiceLogEntry(fileIds)
```

**Who can scan.** Only staff with a platform account. An unauthenticated scan lands on the login page, which shows lift.md's phone number and nothing about the elevator (clients and building managers get no view in the MVP; a read-only client view would be a later, separately authorized feature; approved by Max). Field technicians and installers become platform users with the `technician` role from milestone 1, not only from M5. Sessions on phones last 30 days with sliding renewal so a technician in a basement is not asked to log in at every scan; 2FA stays mandatory only for admin, accounting and management.

**What the elevator page offers** (each control shown only if `can()` allows it):

| Action | Permission | Effect |
|---|---|---|
| View status, contract, open idle period, history | `register.read`, `servicing.read` | read only; money amounts only with `billing.read` |
| Add a visit, repair, inspection or note with photos, videos, PDFs | `servicing.log.write` | `service_log_entry` + files |
| Report "stopped" / "back in service" | `servicing.idle.write` | opens or ends an idle period as `reported`; the Head of Servicing still confirms before it affects billing |
| Request or record a spare part | `servicing.parts.write` | `spare_part_charge` as `requested`; approval unchanged |

Nothing recorded from a scan goes into a statement without the existing confirmation steps, so a mistaken tap can't change a bill.

**Uploads.** Photos and PDFs up to 20 MB, videos up to 200 MB, sent from the browser straight to MinIO with a presigned PUT so large videos never pass through the app. Accepted types: JPEG, PNG, HEIC, WebP, MP4, MOV, PDF. On `complete`, the app checks size and SHA-256 against what was declared and sniffs magic bytes; files stay non-downloadable until checked (and, from M5, virus-scanned). HEIC is converted to JPEG and videos get a poster image in the worker. Object keys are `servicing/{yyyy}/{mm}/{uuid}`; downloads go through `/api/v1/files/{id}` like every other file. The mobile form keeps unsent files in IndexedDB and retries when signal returns; full offline mode is out of scope.

**Issuing stickers.** `issueQrTags` creates tags for elevators without a live one (all 600 at go-live, then automatically when an elevator is created). `/api/v1/qr-labels.pdf` renders A4 label sheets through Gotenberg with the `qrcode` npm package (error correction level M), and sets `printed_at`. `rotateQrTag` revokes the live tag with a reason and issues a new one.

**Relation to Telegram (M5).** Telegram stays the channel for chat and voice notes. A message that mentions an elevator gets a link to its QR page in the suggestion, and media confirmed from Telegram lands in the same `service_log_entry` history with `source = 'telegram'`.

## 8. Authentication and permissions

### 8.1 Authentication

- Better Auth email + password, public sign-up disabled. Admins create users (admin plugin); the user receives an email link to set the password (link valid 24 h).
- Password policy: minimum 12 characters, checked against a breached-password list (Better Auth `haveIBeenPwned` plugin or offline list), hashing per Better Auth default (scrypt).
- TOTP 2FA (two-factor plugin) **required** for roles with `requires_2fa = true`: `admin`, `accounting`, `management`; optional for others. Enforced in `proxy.ts` plus server layout: a session without verified 2FA for such roles can only reach the 2FA setup/verify pages. Backup codes issued at setup.
- Sessions: database sessions, cookie `__Secure-` prefixed, `HttpOnly`, `Secure`, `SameSite=Lax`, 7-day expiry with sliding refresh, 12-hour idle timeout for privileged roles. Better Auth cookie cache disabled so deactivation is immediate.
- Login rate limiting via Better Auth's built-in limiter (database storage): 5 attempts per 15 minutes per account+IP, then exponential delay.
- Admin impersonation is disabled.

### 8.2 Authorization model

Role = department (one per user): `admin`, `management`, `accounting`, `servicing`, `technician`, `projects`, `installation`, `sales`, `legal`, `procurement`.

Effective permissions:

```
effective(user) = (rolePermissions(user.role) ∪ activeGrants(user)) \ activeRevokes(user)
```

A revoke always wins. Grants and revokes can carry `expires_at` (for holiday cover).

Permission catalog (MVP, extendable per module):

| Permission | Meaning | Default roles |
|---|---|---|
| `identity.user.manage` | create users, set role, grants/revokes | admin |
| `audit.read` | view audit history | admin, management, accounting |
| `register.read` | view register | all staff roles |
| `register.client.write` | create/edit clients | admin, accounting, servicing, sales |
| `register.building.write` | create/edit buildings | accounting, servicing |
| `register.building.set_type` (sensitive) | change residential/commercial (affects VAT) | accounting |
| `register.elevator.write` | create/edit elevators | servicing, installation |
| `register.contract.write` | contracts and coverage | accounting, legal |
| `register.fee.write` (sensitive) | set monthly fees | accounting |
| `register.import` | bulk import | admin, accounting |
| `servicing.read` | view idle periods and parts | servicing, accounting, management, technician |
| `servicing.idle.write` | record idle periods | servicing, technician |
| `servicing.idle.confirm` | confirm/reject idle periods | servicing |
| `servicing.parts.write` | record spare parts | servicing, technician |
| `servicing.parts.approve` | approve parts for billing | servicing |
| `servicing.log.write` | add service visits, notes and files to an elevator's history | servicing, technician, installation |
| `register.qr.manage` | issue, print and rotate elevator QR stickers | admin, servicing |
| `billing.read` | view statements, receivables | accounting, management, servicing (receivables view) |
| `billing.statement.generate` | generate drafts | accounting |
| `billing.statement.approve` (sensitive) | approve statements | accounting |
| `billing.statement.correct` (sensitive) | create corrections | accounting |
| `billing.statement.manual_line` (sensitive) | add manual lines | accounting |
| `billing.efactura.upload` | push drafts to e-Factura | accounting |
| `billing.payment.write` | record/allocate payments | accounting |
| `billing.period.close` | close month | accounting |
| `billing.period.reopen` (sensitive) | reopen a closed month | accounting (chief) via grant, management |
| `billing.vat_rule.write` (sensitive) | edit VAT rules | accounting |
| `billing.export` | XLSX exports | accounting, management |
| `admin.integrations.manage` (sensitive) | rotate e-Factura/bank credentials | admin |
| later: `bank.*`, `projects.*`, `procurement.*`, `sales.*`, `intake.*`, `reports.*`, `payroll.*` | per module | per module |

Note the separation of duties: `admin` manages users and integrations but does not approve money documents by default. Max can be given `management` plus a grant of `identity.user.manage`.

### 8.3 Enforcement

```ts
// platform/actor.ts
export type ActorContext =
  | { kind: 'user'; userId: string; role: string; permissions: ReadonlySet<string>; locale: 'ro' | 'ru'; requestId: string; ip?: string }
  | { kind: 'system'; name: `worker:${string}`; permissions: ReadonlySet<string>; onBehalfOf?: string; requestId: string };

export function can(ctx: ActorContext, permission: PermissionCode): boolean;
export function authorize(ctx: ActorContext, permission: PermissionCode): void;   // throws Forbidden -> 403 problem
```

- `PermissionCode` is a TypeScript union generated from `modules/*/permissions.ts`, so typos fail typecheck.
- Every exported service and query function calls `authorize` first. UI hides controls using the same `can`, but hiding is cosmetic.
- Permissions are loaded once per request (`React.cache`) from the database. No caching across requests; the cost is one indexed query.
- A Vitest "permission coverage" test imports every module's public API and asserts each exported mutating function rejects an actor with no permissions.
- **Row-level considerations**: MVP has no row-level restrictions; all staff with `register.read` see all clients. Planned exceptions: technicians only see elevators and tasks assigned to them (M4/M5, via a scoped query helper, not Postgres RLS); `payroll.*` data (M8) restricted to explicit grants. Postgres RLS is not used: one application role, authorization in the service layer, simpler to test.

### 8.4 Admin UI

`/admin/users`: list, create, deactivate, set role, reset 2FA; per-user permission matrix showing role default, override (grant/revoke), reason and expiry, with the effective result. Sensitive grants require the granter to have passed 2FA in the last 15 minutes and a reason. All changes emit `identity.permissions.changed.v1` and audit rows.

### 8.5 Telegram user linking (M5)

User opens Profile, clicks "Link Telegram", gets a one-time code (valid 10 minutes) and a deep link `t.me/<bot>?start=<code>`. The bot receives `/start <code>`, stores `telegram_link(user_id, telegram_user_id, linked_at)`. Messages in the field group from unlinked Telegram users are stored but flagged and cannot produce suggestions until linked. Unlinking is immediate from the admin UI.

### 8.6 Service accounts for jobs

The worker runs handlers with a `system` actor per job family (`worker:billing`, `worker:efactura`, `worker:bank`, `worker:intake`) holding only the permissions it needs, declared in `worker/actors.ts`. When a user triggered the job, `onBehalfOf` is set and recorded in the audit log. External API clients (if 1C or others ever call `/api/v1`) get a `user` row with `is_service_account = true`, a hashed API key, no password, and explicit grants only.

---

## 9. Security

| Area | Control |
|---|---|
| Transport | Caddy terminates TLS (Let's Encrypt), HTTP to HTTPS redirect, HSTS (`max-age=31536000; includeSubDomains`), TLS 1.2+ |
| Headers | CSP with nonces (`default-src 'self'`; `img-src 'self' https://files.ops.lift.md data:`; `frame-ancestors 'none'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` minimal (camera/microphone allowed for self only if PWA capture is used) |
| CSRF | Server actions: Next.js Origin/Host check, `serverActions.allowedOrigins` set to the production host only. Better Auth: `trustedOrigins` pinned. Route handlers with cookie auth reject mutating requests whose `Origin` is not the app origin. `SameSite=Lax` cookies |
| Input validation | Zod at every boundary (actions, route handlers, imports, webhooks, LLM output, bank files). Drizzle parameterized queries only; raw SQL via `sql` template tag, never string concatenation |
| Output encoding | React escaping; PDF templates rendered server-side from escaped data; no `dangerouslySetInnerHTML` (lint rule) |
| AuthN/AuthZ | Section 8; deny by default; 403 problems never reveal whether a resource exists for unauthorized callers (404 for foreign ids) |
| Rate limiting | Better Auth limiter for auth; app-level token bucket in `proxy.ts` (in-memory is acceptable with one app instance): 120 req/min per session, 20 req/min per IP for anonymous routes, webhook route 60 req/s |
| Secrets | `.env` never committed; production secrets as Docker secrets files (`/run/secrets/*`, mode 0400) loaded by `platform/env.ts` with Zod validation at startup. Repository secret scanning (gitleaks in CI) |
| Integration credentials | e-Factura API user password, Salt Edge/aggregator credentials, ElevenLabs and Anthropic keys stored in `platform.integration_credential`, encrypted with AES-256-GCM using a master key from a Docker secret (`key_version` enables rotation). Admin rotates them in the UI without redeploy (SFS has already force-rotated API accounts once) |
| TPP / client certificates | If a direct Berlin Group connection is ever used, the QSealC/TPP private key and certificate are mounted as Docker secrets into the worker only, never stored in the database or object storage, never readable by the app container. Same for MSign client certificates (M8) |
| File uploads | Size limits: XLSX/CSV 10 MB, PDF/images 20 MB via web; Telegram media up to 2 GB only via local bot-api server. MIME sniffed with magic bytes (`file-type`), extension allowlist, filenames never used as object keys. ClamAV scan from M5 (files stay `not_scanned` and non-downloadable until clean). XLSX parsed in the worker with row/column limits |
| QR stickers | Token is an unguessable identifier, never a credential: every scan needs a session and passes `can()`. Revoked tokens show no elevator data. `/e/*` rate limited to 30 req/min per IP. Scans are logged in `servicing.qr_scan`; location is collected only with the user's consent (off by default, approved) |
| Object storage | Buckets private; downloads via `/api/v1/files/{id}` which authorizes then redirects to a 5-minute presigned URL; `Content-Disposition: attachment` for non-image types. MinIO console not exposed publicly |
| Encryption at rest | VPS disk encryption where the provider supports it (Hetzner volumes are not encrypted by default: use LUKS on the data volume); backups encrypted client-side by pgBackRest (`repo1-cipher-type=aes-256-cbc`) and `restic` for object storage before leaving the host |
| Database roles | `lift_owner` (owns schemas, used only by the `migrate` container), `lift_app` (DML on module schemas, `INSERT/SELECT` only on `audit.audit_log`, no DDL), `lift_readonly` (reporting, ad-hoc analysis, `SELECT` on `v_public_*` and `reporting`), `lift_backup` (replication/backup). Postgres listens only on the internal Docker network |
| Audit | Every mutating service call writes `audit_log` in the same transaction (actor, action, before/after diff, reason, request id, IP). Logins, failed logins, 2FA changes, permission changes and exports are audited too. Audit retention: indefinite for financial entities, 3 years for login events (to verify) |
| Logging hygiene | pino redaction of `password`, `token`, `authorization`, `cookie`, IBAN tail-masked; Sentry `beforeSend` scrubs request bodies and PII; no transcripts or voice content in logs |
| Dependencies | Renovate weekly, `pnpm audit` in CI, pinned base images with digest, `docker scout`/Trivy image scan in CI |
| LLM and STT (M5) | Only transcript text and candidate elevator labels/addresses sent to the LLM; no client IDNO/IBAN/contacts. Output validated by Zod and never auto-applied (human confirmation). Prompt-injection risk from message content is contained because the LLM has no tools and its output is a suggestion. Providers' data-processing terms (no training on API data, retention) to be reviewed |
| Data protection | Moldova's Law No. 195/2024 on personal data protection, aligned with the GDPR, is assumed to apply (**to be verified with a lawyer**, including its entry-into-force dates and registration duties with the national data protection authority). Measures: records of processing (staff, client contacts, Telegram media of staff), data minimization, role-based access, retention schedule, data subject request procedure (export + anonymize), DPAs with processors (hosting, Sentry, ElevenLabs, Anthropic, email), and a cross-border transfer assessment for non-Moldovan processors |
| Data residency | Production in an EU data centre (Hetzner, Germany or Finland) with off-site backups in a second EU provider. Rationale: GDPR-aligned jurisdiction, good price/ops, static IP for SFS whitelisting if needed. Switch to a Moldovan data centre only if legal review of Law 195/2024 requires local storage or makes EU transfer burdensome; the Compose deployment is portable |
| Backup and restore | RPO 5 minutes (WAL archiving with `archive_timeout = 60s` via pgBackRest to off-site S3), RTO 4 hours (scripted restore onto a fresh VPS). Nightly full + 6-hourly differential, 30-day retention, plus nightly `pg_dump` logical dump retained 90 days. Object storage mirrored nightly (restic) with 30 daily / 12 monthly snapshots. Quarterly restore drill into staging, documented |

---

## 10. Scalability and performance

### 10.1 Realistic load

| Dimension | Number | Notes |
|---|---|---|
| Users | 7 to 20 named, < 10 concurrent | plus 10 to 30 field staff via Telegram from M5 |
| Clients / buildings / elevators | ~200 / ~400 / ~600, growing maybe 10 to 20% per year | |
| Statements | 214 per month, ~2,600 per year | lines ~650 per month, ~8,000 per year |
| Idle periods | estimate 50 to 150 per month | |
| e-Factura calls | ~11 batches of 20 per month + status polling | |
| Bank transactions (M3) | estimate 300 to 800 per month | |
| Telegram (M5) | estimate 100 to 300 messages/day; photos 2 to 4 MB, videos 20 to 100 MB, voice ~0.2 to 1 MB | **100 to 500 MB/day, 40 to 150 GB/year**, dominated by video |
| STT (M5) | ~20 to 60 voice minutes/day | well within API limits |
| QR scans and field uploads (MVP) | estimate 600 to 1,500 scans/month (each elevator visited 1 to 2 times), 2 to 5 photos per visit, occasional short videos | **5 to 15 GB/month of media** before Telegram; same MinIO volume and lifecycle rules as Telegram media |
| Audit log | ~5,000 to 20,000 rows/month | fine without partitioning for years |

Database size after 5 years excluding media: well under 10 GB.

### 10.2 Performance targets

- p95 page server render < 500 ms; table pages < 300 ms server time.
- Month generation for 214 contracts < 30 s end to end (engine itself < 1 s; loading inputs in 3 set-based queries, not N+1).
- PDF render 214 statements < 3 minutes (Gotenberg concurrency 4).
- e-Factura upload of 214 drafts < 15 minutes, bounded by SFS.

### 10.3 What scales how

| Component | Strategy | Trigger to change |
|---|---|---|
| app | single container, Node handles this load trivially | add a second app instance behind Caddy only if CPU > 70% sustained (then move rate limiter to Postgres) |
| worker | separate container from day one (same image, `node dist/worker.js`); per-queue concurrency limits | split STT/media queues into a second worker container at M5 if they starve billing jobs |
| Postgres | one instance, tuned (`shared_buffers` 25% RAM, `work_mem` 16 MB) | read replica not foreseen; reporting via materialized views |
| Object storage | MinIO on a dedicated attached volume | when media > 70% of volume or > 500 GB, move buckets to managed EU S3 (config change only) and add lifecycle rules (videos to cold tier after 12 months) |
| Telegram | cloud Bot API (20 MB file limit) | add local `telegram-bot-api` server when videos > 20 MB are routinely sent (likely at M5 start) |
| PDF | Gotenberg container, 1 GB RAM limit | none expected |
| Splitting services | none planned | only an external integration with very different availability needs (for example a public client portal, out of scope) would justify a split |

### 10.4 Indexes and queries

Indexes listed in section 5 cover: register search (trigram on names and addresses), billing inputs per month (GiST on `daterange`, partial indexes on active records), receivables (partial on unpaid with due date), audit lookups per entity, outbox relay (partial on unpublished). Every list endpoint uses keyset pagination on `(sort_key, id)`. Query plans for the month generation and receivables queries are checked in CI with `EXPLAIN` snapshots against a seeded dataset of 3x current volume.

### 10.5 Caching stance

No Redis and no cross-request data caching for business data: correctness beats milliseconds at this scale. Pages that show money or statuses are dynamic. `'use cache'` with tag invalidation is used only for reference data (VAT rules, permission catalog, translations, role list). Static assets cached by Caddy with immutable hashes. The PWA service worker caches the app shell only, never API responses, so no stale financial data is shown offline.

---

## 11. Deployment infrastructure

### 11.1 Environments

| Env | Where | Data | Integrations |
|---|---|---|---|
| local | developer machine, `docker compose -f compose.yml up` (postgres, minio, gotenberg, mailpit) + `pnpm dev` + `pnpm worker:dev` | seeded fake data (`pnpm db:seed`) | fakes for all ports |
| staging | separate small VPS (2 vCPU, 4 GB), same Compose files with `compose.staging.yml` | anonymized copy of prod refreshed monthly (restore drill doubles as refresh) | e-Factura test environment if SFS provides one, otherwise fake; bank file import real samples; Telegram test bot |
| production | VPS 4 vCPU, 8 GB RAM, 160 GB NVMe + 200 GB encrypted volume for MinIO (from M5), EU region, static IPv4 | real | real |

### 11.2 Compose services (production)

| Service | Image | Notes |
|---|---|---|
| `caddy` | `caddy:2` | ports 80/443; routes `ops.lift.md` -> app:3000, `files.ops.lift.md` -> minio:9000 (GET with presigned query only) |
| `app` | `ghcr.io/<org>/lift-ops:<sha>` `node server.js` (Next standalone) | read-only root FS, non-root user, healthcheck `/api/v1/health` |
| `worker` | same image, `node dist/worker.js` | holds TPP/MSign cert secrets when needed |
| `migrate` | same image, `node dist/migrate.js` | one-shot; `app` and `worker` `depends_on: migrate: condition: service_completed_successfully` |
| `postgres` | `postgres:17` | internal network only; data on named volume; `btree_gist`, `citext`, `pg_trgm` |
| `pgbackrest` | pgBackRest sidecar sharing WAL archive | pushes to off-site S3, encrypted |
| `minio` | `minio/minio` pinned release | private buckets: `statements`, `imports`, `efactura-raw`, `media` (M5) |
| `gotenberg` | `gotenberg/gotenberg:8` | internal only, 1 GB memory limit |
| `telegram-bot-api` (M5) | `aiogram/telegram-bot-api` or built from tdlib | internal; shares a volume with worker for file pickup |
| `clamav` (M5) | `clamav/clamav` | internal; ~1.5 GB RAM |

Host-level: unattended security upgrades, SSH keys only, firewall (ufw) allowing 22 from admin IPs, 80/443 from anywhere.

### 11.3 Deployment diagram

```mermaid
flowchart TB
  DEV[Developer] -->|push / PR| GH[GitHub repo]
  GH --> GHA[GitHub Actions<br/>lint, typecheck, test,<br/>migration check, build]
  GHA -->|image :sha| GHCR[(GHCR registry)]
  GHA -->|ssh deploy, auto| STG[Staging VPS]
  GHA -->|ssh deploy, manual approval| PROD

  subgraph PROD["Production VPS (EU)"]
    C[caddy :443] --> A[app]
    C --> M[(minio)]
    A --> P[(postgres 17)]
    W[worker] --> P
    W --> M
    W --> G[gotenberg]
    MG[migrate one-shot] --> P
    B[pgbackrest] --> P
  end

  B -->|WAL + full, encrypted| OFF[(Off-site S3, second EU provider)]
  M -->|restic nightly| OFF
  A & W -->|errors| SENTRY[(Sentry EU)]
  UP[(External uptime monitor)] -->|/api/v1/health every 1 min| C
  W -->|SOAP| SFS[(e-Factura)]
```

### 11.4 CI/CD (GitHub Actions)

`ci.yml` on every PR and push:

1. `pnpm install --frozen-lockfile`
2. `pnpm lint` (ESLint incl. boundaries, no-floating-promises, no `dangerouslySetInnerHTML`), `pnpm format:check`
3. `pnpm typecheck`
4. `pnpm test` (Vitest unit + golden + property)
5. Integration tests against a Postgres 17 service container: apply all migrations to an empty DB, run `drizzle-kit check`, verify schema has no drift from Drizzle definitions, run service-level tests
6. Playwright smoke e2e (login, record idle period, generate and approve a month with fake e-Factura) on `main` only
7. gitleaks, `pnpm audit --prod`, Trivy image scan
8. Build image (multi-stage, Next standalone + worker bundle), tag `sha`, push to GHCR (on `main`)

`deploy.yml`: on `main`, deploy to staging automatically (`ssh` + `docker compose pull && docker compose up -d`, migrate runs first). Production deploy via `workflow_dispatch` with GitHub environment protection (manual approval by Max or the lead developer), same steps, followed by a health check and automatic rollback to the previous image tag if health fails within 2 minutes. Deploys avoid the month-close window (days 1 to 3) by convention.

### 11.5 Migrations strategy

- Drizzle schema files per module generate SQL migrations (`drizzle-kit generate`); exclusion constraints, triggers, generated columns, extensions and grants are hand-written SQL migrations in the same ordered folder. All migrations are reviewed in PRs.
- Forward-only. Expand/contract for breaking changes: add nullable column, backfill in a job, switch code, enforce constraint in a later release, drop in a third.
- The `migrate` container runs with `lift_owner` and a `lock_timeout` of 5 s so a migration never blocks production for long.
- Seed migrations (roles, permission catalog, VAT rules) are idempotent `INSERT ... ON CONFLICT`.
- Before each production migration, pgBackRest takes an incremental backup.

### 11.6 Monitoring

- Sentry (EU region) for app and worker exceptions and slow transactions, release tagged with git sha.
- External uptime monitor on `/api/v1/health` (1-minute interval), plus heartbeat pings from scheduled jobs (dead-man switch: alerts if `efactura.sync-status` or backups did not run).
- Logs: pino JSON to stdout, Docker `json-file` with rotation (100 MB x 5); `docker compose logs` is enough at this size. Add Loki/Grafana only if log searching becomes a real need.
- Business alerts (sent through notifications to admins, and from M5 to an admin Telegram chat): dead-letter jobs, e-Factura submissions stuck in `unknown` > 2 hours, bank consent expiring in 14 days, backup failure, disk > 80%.

---

## 12. Testing, i18n and ADRs

### 12.1 Testing strategy

| Level | Tool | Scope |
|---|---|---|
| Unit | Vitest | engine, money/date helpers, permission resolution, mappers (e-Factura XML, bank file parsers) |
| Golden + property | Vitest + fast-check | billing engine (section 6.7); bank file parsers with real anonymized FinComBank samples |
| Contract | Vitest | e-Factura XML validated against the official XSD; Berlin Group adapter against Salt Edge sandbox recordings |
| Integration | Vitest + Postgres container | services with real DB: constraints (overlap, immutability triggers), transactions, outbox, idempotency, permission checks |
| E2E | Playwright | 5 to 8 critical journeys in ro locale, one in ru; mobile viewport for servicing screens |
| Acceptance | accountant | parallel run: first two months, platform statements compared with manually produced ones before switching over |

Coverage target: 90%+ lines on `billing/engine` and `bank` matching; no global percentage gate elsewhere.

### 12.2 Internationalization

- next-intl with locale-prefixed routes (`/ro/...`, `/ru/...`), default `ro`, user preference stored on `user.locale`.
- Messages in `messages/ro.json` and `messages/ru.json`, namespaced per module; CI fails on missing keys.
- Formatting via `Intl` with `ro-MD` and `ru-MD`: dates `dd.MM.yyyy`, amounts `1 234,56 lei`/`MDL`. Timezone fixed to `Europe/Chisinau`.
- Domain data (client names, addresses) stored as entered, not translated. Enumerations (reasons, statuses) translated via keys.
- Generated documents use `client.document_locale` (default `ro`); statement templates exist in ro and ru; fonts embedded (Noto Sans) for ă, â, î, ș, ț and Cyrillic. e-Factura XML content in Romanian.
- English UI is not planned (open question).

### 12.3 Architecture Decision Records

| ADR | Decision | Status |
|---|---|---|
| ADR-001 | Custom TypeScript modular monolith (Next.js 16 App Router + PostgreSQL 17) instead of Odoo/ERPNext/Django | Accepted (Max, 2026-12-11) |
| ADR-002 | One Postgres schema per module; cross-module access only via public service APIs; enforced with eslint-plugin-boundaries | Proposed |
| ADR-003 | Money as `bigint` bani, rates as basis points, half-away-from-zero rounding per line, totals = sum of lines | Proposed |
| ADR-004 | VAT treatment as dated `vat_rule` data keyed by building type and line kind, owned by accounting | Proposed |
| ADR-005 | Billing engine as a pure, versioned function; statements as immutable versioned snapshots with input hash; corrections create new versions | Proposed |
| ADR-006 | Idle-fee policy configurable per contract, default pro-rata by calendar day | Accepted (Max, 2026-12-11) |
| ADR-007 | Payments allocated to the logical statement; payment status separate from fiscal lifecycle | Proposed |
| ADR-008 | Transactional outbox relayed into pg-boss; no Redis or broker | Proposed |
| ADR-009 | e-Factura via SOAP, unsigned drafts, signing in e-Factura UI; reconcile-before-retry with supplier reference | Proposed |
| ADR-010 | BankFeed port with statement-file adapter as default and Berlin Group (FinComBank via Salt Edge Priora or licensed aggregator) as optional adapter; matching feed-agnostic | Proposed |
| ADR-011 | Better Auth for authentication; own role + per-user override tables and a single `can()` in the service layer; TOTP mandatory for admin/accounting/management | Proposed |
| ADR-012 | No Postgres RLS; authorization in services with scoped query helpers | Proposed |
| ADR-013 | Gotenberg (HTML to PDF) over @react-pdf/renderer for statement documents | Proposed |
| ADR-014 | Docker Compose on one EU VPS with pgBackRest off-site; staging on a second small VPS | Proposed |
| ADR-015 | Telegram intake via webhook + inbox table + async processing; STT and LLM behind ports; human confirmation mandatory | Proposed (M5) |
| ADR-016 | Server components for reads, server actions for mutations, `/api/v1` route handlers for paging, files, exports, webhooks; RFC 9457 errors | Proposed |
| ADR-017 | Fees and spare-part prices stored net of VAT | Proposed (to confirm) |
| ADR-018 | Per-elevator QR stickers with opaque rotatable tokens; scanning requires a staff login; field records from a scan go through the same confirmation steps as office entries; direct-to-storage presigned uploads | Accepted (Max, 2026-12-11) |

---

## 13. Open questions and risks affecting the architecture

| # | Question / risk | Architectural impact | Default until answered | Owner |
|---|---|---|---|---|
| 1 | **fisc.md vs e-Factura naming.** The PRD says invoices are created and sent "via fisc.md"; research found the SFS e-Factura SOAP API (efactura.sfs.md). Is fisc.md the same system, a portal on top of it, or a separate private service? | Decides whether `EFacturaGateway` targets the right system | Assume SFS e-Factura; build XLSX export fallback | Accountant |
| 2 | **Idle-fee rule** (pro-rata by day, fixed reduction, waived) and who approves the change | Engine policy set and default; approval permission (`servicing.idle.confirm` vs accounting) | `pro_rata_calendar_days`, confirmation by Head of Servicing, visible to accounting in review **(approved by Max 2026-12-11)** | Max + accounting |
| 3 | Are contract fees net or VAT-inclusive? Are spare parts in residential buildings VAT-exempt too? Which VAT codes does the XSD require for exempt lines? | `vat_rule` seed, possibly a `fee_basis` column | Net fees; spare-part VAT rules entered by accountant before first run | Accountant |
| 4 | e-Factura details: test environment availability, invoice numbering (who assigns series/number), correction procedure for signed invoices, whether a supplier reference field exists for reconciliation, rate limits, per-line vs per-rate VAT rounding validation | Reconcile protocol, correction flow, engine rounding version | Implement against XSD and semi-automated guide; spike with real API user before M2 build | Developer + accountant |
| 5 | **FinComBank access**: business accounts not listed on `fincombank_retail`; TPP certificate needed; aggregator licensing and cost unknown; consent duration and rate limits unstated | Only the Berlin Group adapter; matching unaffected | Statement file import (XLS/CSV/1C exchange); request sample exports now | Max |
| 6 | **1C**: is it used, and which direction should data flow (statements and payments to 1C; salaries)? | `AccountingExport` adapter, possibly `payroll` scope | Export files only, no live sync | Max + accountant |
| 7 | **Data import sources** for 200+ clients, 600+ elevators, 214 contracts, current fees | Import templates, `external_ref` mapping, data quality checks (IDNO, IBAN) | Provide XLSX template; dry-run reports; `GetTaxpayersInfo` to validate IDNOs | Max |
| 8 | **Legislation updates** ("automatic tracking of fisc.md legislation changes") | If rules must update automatically: much larger scope. If news feed: trivial | VAT as dated data edited by accounting; no automatic rule updates; optional news links in M7 | Max |
| 9 | **Languages**: ro + ru confirmed? English needed? Document language per client? | Locale list, template count | ro default, ru available, documents per `client.document_locale` | Max |
| 10 | Law 195/2024 obligations (registration, DPO, retention, cross-border transfer) | Hosting region, processor DPAs, retention jobs | EU hosting, GDPR-level controls; legal review before go-live | Max + lawyer |
| 11 | Mixed-use buildings (residential with commercial ground floor) | `building_type` enum may need `mixed` or per-elevator VAT override | One type per building; if needed, split into two building records | Accountant |
| 12 | Statement granularity: always one per contract per month? Some clients may want one per building | `statement` unique key | One per contract per month (matches 214 contracts = 214 statements) | Accountant |
| 13 | MinIO community distribution and licensing changes | Storage container choice | Pin a known release; S3 port allows switch to managed EU S3 or another S3 server by config | Developer |
| 14 | MSign eligibility for private companies (M8) | `SignatureGateway` adapter | Not built; signing stays in e-Factura | Max |
| 15 | STT quality for RO/RU technical speech (M5) | Provider choice, human confirmation load | Bake-off on 30 to 50 real voice notes before M5 | Developer + servicing |
| 16 | Milestone sequencing: may project management (M4) need to ship alongside billing because of project load? | None structurally (modules independent) but affects build order | Billing loop first, per PRD | Max |
| 17 | Single-person requirements risk and adoption (staff keep using phone/Telegram) | Telegram intake (M5) as the adoption lever; "not in platform, not billed" rule | Management policy | Max |
| 18 | **Elevator QR codes**: who may scan (staff only, or also clients/building managers read-only)? Which actions from the scan (visits, idle periods, parts, files)? Upload size limits, especially video? Is proof of visit (scan log, location) wanted? Sticker placement and material? | Auth for `/e/{token}`, technician accounts in M1, storage sizing, `qr_scan.geo` | Staff only; all four actions behind permissions; 20 MB photos / 200 MB videos; scan log on, location off; sticker in cabin or machine room **(approved by Max 2026-12-11)** | Max + Head of Servicing |
