# lift.md Operations Platform: System Architecture

*Status: Accepted baseline, 2026-12-11. Inputs: [PRD](../.claude/prds/lift-md-operations-platform.prd.md), [stack research](../.claude/prds/lift-md-stack-research.md). The stack decision (TypeScript, Next.js + PostgreSQL, modular monolith) was made by Max on 2026-12-11 and is not reopened here.*

This is the **map** of the system: what exists, where it lives, and how parts talk to each other. Detail lives in dedicated documents, and each fact has one owner:

| Topic | Owner |
|---|---|
| Tables, constraints, indexes, migrations | [DATABASE.md](DATABASE.md) |
| Server actions, `/api/v1`, errors, webhooks | [API.md](API.md) |
| Authentication, roles, permission catalog, security controls | [SECURITY.md](SECURITY.md) |
| Visual direction, tokens, typography, layouts, responsive rules, accessibility | [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md) |
| Component registry (location, props, usage, status) | [UI-COMPONENTS.md](UI-COMPONENTS.md) |
| Frontend layers, routes, forms, i18n, preferences, `/ui-preview` | [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md) |
| Environments, services, secrets, backups, CI/CD, hosting selection | [DEPLOYMENT.md](DEPLOYMENT.md) |
| Test levels, coverage, acceptance | [TESTING.md](TESTING.md) |
| Why each choice was made; open decisions | [DECISIONS.md](DECISIONS.md) |
| Milestones and acceptance criteria | [ROADMAP.md](ROADMAP.md) |
| What is built, what is blocked | [PROGRESS.md](PROGRESS.md) |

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
7. Every serviced elevator carries a QR sticker. Scanning it opens the elevator's page with its history, where staff record visits, idle periods and parts and upload photos, videos and documents on site (added by Max, 2026-12-11; design in section 6).

Milestones 3 to 8 (bank matching, project kanban, Telegram field reporting, sales and contracts, management overview, extended accounting) must slot in without restructuring.

### 1.3 Constraints

- Small team builds and runs it; one Linux VPS with Docker Compose, provider-neutral (hosting chosen in Phase 5, [ADR-028](DECISIONS.md#adr-028)); no Kubernetes, no Redis, no message broker, no Vercel or Cloudflare Workers runtime features.
- About 7 to 20 office users plus 10 to 30 field technicians and installers with accounts from M1 (headcount OQ-25), so up to ~50 named users and < 15 concurrent; no client portal; mobile is responsive web/PWA opened in a webview.
- Integrations are fragile or unconfirmed (e-Factura API accounts were reset by SFS on 30 Oct 2026; FinComBank API access unconfirmed). Every integration sits behind a port with a fake and a file-based fallback.
- UI in Romanian (default), Russian and English ([ADR-026](DECISIONS.md#adr-026)); documents in Romanian or Russian.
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
| Usability on desktop and phone | Accounting works on dense tables; servicing logs idle periods from a phone | Design-system components on Tailwind 4 + TanStack Table, mobile-first forms for servicing screens ([DESIGN-SYSTEM.md](DESIGN-SYSTEM.md)) |

---

## 2. Technology stack

Versions from the research (npm, checked 2026-12-11). Items marked "pin at scaffold" were not in the research and must be pinned to the current stable release when the repository is created.

| Layer | Choice | Version | Why |
|---|---|---|---|
| Runtime | Node.js LTS | 24.x (pin at scaffold) | Current LTS, required by Next.js 16 |
| Language | TypeScript (strict) | 6.0.3 (typescript-eslint 8.75 supports < 6.1; TS 7 has no stable API for lint tools) | One language for UI, services, jobs, bot |
| Web framework | Next.js App Router, server components, server actions | 16.5.1 | Fast back-office screens, one deployable, works in a webview |
| UI | Tailwind CSS 4 + TanStack Table + **TailAdmin free (MIT)** as the component base, vendored into `src/ui/` ([ADR-019](DECISIONS.md#adr-019), [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md)); Lucide icons, self-hosted Inter Variable, `next-themes` for light and dark ([ADR-029](DECISIONS.md#adr-029)) | tailwindcss 4.3.5, @tanstack/react-table 9.3.1, lucide-react 1.90.0, @fontsource-variable/inter 5.3.1, next-themes 0.4.6 | Data-dense, sortable, filterable tables we own; components are copied into `src/ui/` either way |
| Drag and drop | dnd-kit (MIT) behind `KanbanBoard` ([ADR-032](DECISIONS.md#adr-032)) | @dnd-kit/core 6.3.1, @dnd-kit/sortable 10.0.0, @dnd-kit/utilities 3.2.2 (added M4 phase 3) | Project boards with mouse, touch and keyboard, plus a "Move" menu on every card |
| Charts | Recharts (MIT) behind one `Chart` wrapper ([ADR-029](DECISIONS.md#adr-029)) | pin in M0 Phase 3 | Dashboard and financial overview |
| Maps | MapLibre GL JS (BSD-3) behind `MapView` and `LocationPicker` in `src/ui/map/` ([ADR-071](DECISIONS.md#adr-071)); styles from `@/platform/map` | 6.22.0 | Elevator map, elevator page map, field map |
| Forms | react-hook-form + Zod resolver | react-hook-form 7.93.0, @hookform/resolvers 7.0.13 | Same Zod schema on client and server |
| Validation | Zod | 4.6.7 | Shared schemas for actions, route handlers, imports, LLM output |
| Database | PostgreSQL | 17 | Relational integrity, exclusion constraints (`btree_gist`), JSONB, full-text, hosts queue and outbox |
| ORM / migrations | Drizzle ORM + drizzle-kit | 0.45.4 | SQL-first, typed, supports `pgSchema` per module; custom SQL migrations for constraints and triggers |
| Auth | Better Auth with admin, access-control and two-factor plugins | 1.7.30 | Self-hosted, Postgres-backed sessions, 2FA by emailed code (ADR-068) or optional SMS via sms.md (ADR-069), admin user management |
| Jobs | pg-boss | 12.41.0 | Queues in Postgres, retries, cron, singleton keys, no Redis |
| i18n | next-intl, locales `ro` (default), `ru`, `en` | 4.17.2 | Standard for App Router |
| Telegram (M5) | grammY via webhook | 1.48.0 | TypeScript-first, maintained |
| Large Telegram files (M5) | self-hosted `telegram-bot-api` server | pin at M5 | Cloud Bot API caps bot downloads at 20 MB |
| File storage | S3-compatible: RustFS in local Compose ([ADR-038](DECISIONS.md#adr-038)); production storage chosen in Phase 5 | `rustfs/rustfs:1.0.7` | Photos, videos, PDFs, raw XML; private buckets, presigned URLs |
| PDF | Gotenberg (HTML to PDF via Chromium) | 8.40.0 | Reproduce accountants' existing statement layout in HTML/CSS; Noto Sans for Romanian diacritics and Cyrillic. Chosen over @react-pdf/renderer for layout fidelity |
| Spreadsheets | ExcelJS behind a `SpreadsheetReader` interface | 4.4.0 (last release Dec 2024: maintenance risk, hence the interface) | Register import, bank statement XLS, accountant exports; parsed in the worker with row and column caps |
| QR codes | `qrcode` | 1.5.4 | Sticker label sheets, error correction level M |
| Media processing (M2) | sharp (resize, EXIF strip), `heif-convert` from libheif for HEIC, ffmpeg for video posters, all in the worker image | pin at M2 | Field photos and videos from the QR page |
| SOAP | node-soap (`soap`) | pin at scaffold | e-Factura now; MSign later, not planned (deferred, ADR-061) |
| STT (M5) | ElevenLabs Scribe behind `Transcriber` port | API | Best measured RU accuracy; bake-off on real voice notes first |
| LLM (M5) | Claude API with Zod-validated structured output, behind `FieldReportStructurer` port | API | Turns transcripts into draft records for human confirmation |
| Logging | pino (JSON to stdout) | pin at scaffold | Structured logs, request ids |
| Errors | Sentry (`@sentry/nextjs`) or self-hosted equivalent; region chosen with the host | pin in Phase 5 | Exceptions in app and worker |
| Reverse proxy | Caddy 2 on a plain VPS, or the deployment platform's proxy (Coolify) | 2.x | Automatic TLS, simple config; the app sets its own security headers |
| Tests | Vitest, Testing Library, fast-check, Playwright with axe and visual baselines | vitest 5.1.2, @playwright/test 1.66.0, fast-check 4.11.0 | Unit, property, golden, e2e |
| CI/CD | GitHub Actions + GHCR | n/a | Lint, typecheck, test, migrate check, build, deploy |
| Package manager | pnpm | 12.29.0 | Fast, strict |

---

## 3. System architecture

### 3.1 System context (C4 level 1)

```mermaid
flowchart LR
  subgraph Staff["lift.md staff (up to ~50 users)"]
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
  U[Browser / Android or iOS webview] -->|HTTPS 443| CADDY[Reverse proxy: Caddy or platform proxy<br/>TLS]
  TGAPI[Telegram] -->|HTTPS webhook| CADDY

  subgraph VPS["Production VPS (Docker Compose)"]
    CADDY -->|ops.lift.md| APP[app: Next.js 16<br/>RSC pages, server actions,<br/>route handlers /api/v1, Better Auth]
    CADDY -->|files host, chosen in Phase 5<br/>presigned GET and PUT only| MINIO[(object-storage: S3)]
    APP --> PG[(postgres 17<br/>module schemas, pgboss,<br/>outbox, audit)]
    WORKER[worker: same image,<br/>pg-boss consumers, outbox relay,<br/>cron schedules] --> PG
    APP --> MINIO
    WORKER --> MINIO
    WORKER --> GOT[gotenberg: HTML to PDF]
    APP -->|QR label sheets only| GOT
    WORKER -.->|M5| BOTAPI[telegram-bot-api local server]
    WORKER -.->|M5| CLAM[clamav]
    MIG[migrate: one-shot,<br/>drizzle migrations] --> PG
    BACKUP[pgbackrest: WAL archive<br/>+ nightly full] --> PG
  end

  WORKER -->|SOAP| EF[(e-Factura)]
  WORKER -.->|M3| BG[(Salt Edge Priora / aggregator)]
  WORKER -.->|M5| EXT[(ElevenLabs, Claude)]
  BACKUP -->|encrypted| OFF[(Off-site S3, second provider)]
```

The `app` never calls external systems inside a user request except for read-only lookups that the user explicitly triggers (for example "check IDNO in e-Factura"); everything that mutates external state goes through the outbox and the worker.

### 3.3 Module (bounded context) map

```mermaid
flowchart LR
  ID[identity] --> AUD[audit]
  ID --> NOTIF
  REG --> DOCS
  SRVC --> DOCS
  REG[register] --> ID
  SRVC[servicing] --> REG
  BILL[billing] --> REG
  BILL --> SRVC
  BANK[bank M3] --> BILL
  BANK --> REG
  PROJ[projects M4] --> REG
  PROC[procurement M4/M5] --> REG
  TEND[tenders ADR-095] --> ID
  CURR[currency ADR-107] --> ID
  PROC --> CURR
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

Arrows mean "calls the public service API of". Dependencies point from downstream to upstream and are acyclic. Where an upstream module needs a decision from a downstream one (servicing needs to know whether a billing period is locked), the upstream module defines a port and the composition root wires the downstream implementation (dependency inversion, see 4.3). Such ports today: the period lock (register, servicing), the month a late part is billed in (servicing) and the statements a contract already has (register), the last two for quarterly statements ([ADR-113](DECISIONS.md#adr-113)).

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
| `outbox.relay` | loop | every 250 ms when idle (poll, `SKIP LOCKED`; was 1 s until 2026-12-14, Max: "slow replies"); the Telegram chat queues (`process-update`, `fetch-media`, `transcribe`, `understand`, `structure`, `send`) poll every 0.5 s instead of pg-boss's 2 s | n/a | 1 |
| `register.import.validate` | `register.import.requested.v1` (upload) | on demand, expire 300 s | 2; the last failure marks the batch `validate_failed` | 1 |
| `register.import.commit` | `register.import.commit_requested.v1` (user confirms) | on demand, runs on the user's behalf with their current permissions ([ADR-047](DECISIONS.md#adr-047)) | 2; a domain refusal returns the batch to `validated` with its code, the last failure gives `commit_failed` | 1 |
| `register.location.lookup` | `register.location.lookup_requested.v1` ("Find missing pins") | on demand, on the user's behalf; up to 500 buildings without a pin, one address a second through `Geocoder`, each pin its own transaction, landing "not checked" ([ADR-071](DECISIONS.md#adr-071)); one run at a time per worker; expire 900 s | 1 | Elevator map |
| `bank.ingest-file` | `bank.import.requested.v1` (upload) | on demand, as the worker with `bank.import`; parses, finds the account, marks known lines, writes the preview; expire 120 s | 1 (a crash or expiry starts the parse again); the last failure gives `ingest_failed`; the worker's 10-minute sweep fails imports left working for 30 minutes (`job_lost`) | 3 |
| `bank.commit-import` | `bank.import.commit_requested.v1` (user confirms) | on demand, on the user's behalf; parses the stored file again and inserts new lines in one transaction under a share lock on the account, then emits `bank.transaction.ingested.v1` | 2; a domain refusal (permission, archived account) fails the import, the last failure gives `commit_failed` | 3 |
| `billing.period.generate` | `billing.period.generation_requested.v1` (user action) | on demand, runs on the user's behalf; one transaction under the exclusive period lock, so runs for one month serialize; expire 600 s | 2; a domain refusal is final | 2 |
| `billing.inputs.refresh` | `servicing.idle_period.confirmed.v1`, `servicing.idle_period.changed.v1`, `servicing.spare_part.approved.v1`, `register.fee.changed.v1`, `register.contract.terminated.v1`, `register.contract.changed.v1` (coverage or number, ADR-114), `register.building.type_changed.v1` | on event; recomputes affected hashes, sets `needs_regeneration` (drafts) or `inputs_stale` (live), writes an audit row | 5, backoff | 2 |
| `billing.statement.render-pdf` | `billing.statement.approved.v1` | on event; renders the Forma 2 act (branded layout, fonts inlined by `platform/html/fonts.ts`) from the version snapshot through Gotenberg, stores it, sets `pdf_file_id` once (built M2 phase 8); expire 300 s | 6, backoff, dead letter | 2 |
| `efactura.post` | user action | on demand, concurrency 1, batches of 20 | reconcile then retry, 8 attempts over ~6 h | 2 |
| `efactura.sync-status` | cron + on demand | every 30 min 08:00 to 20:00 working days | 3 | 2 |
| `billing.overdue-scan` | cron | daily 07:00 | 3 | 2 |
| `notifications.deliver` | `notifications.delivery.requested.v1` | on event; a sweep every 10 min fails deliveries still queued after 6 h | 5, backoff from 30 s, dead letter | 1 (auth emails), 2 (in-app and other emails) |
| `identity.cleanup` | cron | daily 03:30 (expired sessions, idempotency keys > 48 h) | 1 | 1 |
| `bank.ingest-file` | user upload | on demand | 0 | 3 |
| `bank.pull-api` | cron | 4 times a day (Berlin Group `frequencyPerDay` limit) | 429-aware backoff | 3 (optional) |
| `procurement.notify-created` | `procurement.request.created.v1` | on event; as the worker with `procurement.manage` and `procurement.read`: bell notice `procurement.request.created` to every `procurement.manage` holder except the requester, once per event (`processed_event`) | 3 | 4 |
| `news.notify-publishers` | `news.post.proposed.v1` | on event; as the worker with `news.publish`: bell notice `news.post.proposed` to every `news.publish` holder except the author, once per event (`processed_event`) | 3 | News and Help step 4 |
| `assistant.answer` | `assistant.question.asked.v1` | on event, polled every 0.5 s; as `worker:assistant`: takes a 150 s lease, transcribes a recording once (words saved and recording erased together), picks the articles, writes the answer from them, both with the person's current rights; an outage is retried, given up after 3 tries; every call reserves its cost first (`reservePaidCall`). The worker's sweep fails questions left for 5 minutes, erases old recordings and deletes questions after 90 days | 2 | AI assistant step 2 |
| `assistant.speak` | `assistant.speech.requested.v1` | on event; reads one answer aloud (at most 1,200 characters); one try, the person can press again | 1 | AI assistant step 4 |
| `secretary.connect` | `secretary.call.requested.v1` | on event, polled every 0.5 s; as `worker:secretary`: reads the caller's rights, holds ten minutes of voice in the budget, brings the language's engine at ElevenLabs up to date, gets a one-time token and marks the call `ready` ([ADR-123](DECISIONS.md#adr-123)). One try: the person presses Call again. A sweep every 10 minutes ends calls that were lost and deletes what is older than 90 days | 1 | Voice secretary |
| `secretary.check-line` | `secretary.call.unanswered.v1` | on event, when the browser had the line but ElevenLabs never connected to the voice service: asks ElevenLabs how the conversation ended (status, error, plan; never the words), opens one test line of its own for at most 8 s, because nothing is kept there and only this line gets the reason in words, and logs both as `secretary call unanswered`. At most three reads, one retry | 1 | Voice secretary |
| `procurement.part-search` | `procurement.part_search.requested.v1` | on event; as `worker:procurement.part-search` with the person's current rights checked: takes a 4 min lease, one paid web search, one paid sorting call, the engine's checks, the offers saved ([ADR-108](DECISIONS.md#adr-108)). At most two attempts; later retries only outlast the lease of a stopped worker | 1 | Parts price assistant step 2 |
| `procurement.read-answer` | `procurement.supplier_answer.pasted.v1` | on event; the same worker actor and person's rights: a 2 min lease, one paid call (`PartSorter`), the engine's checks, a draft saved and the text erased ([ADR-109](DECISIONS.md#adr-109)). At most two attempts | 1 | Parts price assistant step 3 |
| `suggestions.notify-managers` | `suggestions.request.notice.v1` | on event; as the worker with `suggestions.manage`: bell notice `suggestions.request.new` (or `suggestions.request.reply` for the author's comment) to every `suggestions.manage` holder except the sender, once per event (`processed_event`) | 3 | News and Help step 3 |
| `procurement.from-spare-part` | `servicing.spare_part.procurement_requested.v1` (approval with "Order Through Procurement" on, which counts only if the approver holds `procurement.request.create`, or `sendPartToProcurement`) | on event; as the worker with `procurement.read`, creating the request on the approver's behalf only if they still hold `procurement.request.create` (else audit `procurement.request.skip`); one live request per part, once per event | 3 | 4 |
| `projects.from-offer` | `sales.offer.approved.v1` | on event; as the worker with `projects.read` and `sales.read`: reads the contract (site, title, offer number, approver) from sales, not from the payload, then on the approver's behalf, only if they hold `projects.manage`, `projects.task.write` and `projects.task.work`, creates the project linked to the contract and a "Register Contract" task for the Legal department in one transaction (else audit `projects.project.skip` and bell `sales.offer.no_project` to the approver); once per event, one project per contract; a cancelled contract gets none | 3 | 6 |
| `sales.link-project` | `projects.project.created.v1` | on event; as the worker with `sales.write`: sets `sales_contract.project_id` once and writes the opportunity history; projects without a contract are ignored | 3 | 6 |
| `projects.contract-registered` | `sales.contract.registered.v1` | on event; as the worker with `projects.read`: project history and the open "Register Contract" Legal task marked done by the registering user; once per event | 3 | 6 |
| `sales.milestones-due` | `sales.contract.registered.v1`, `projects.stage.completed.v1` | on event; as the worker with `sales.contract.read` and `billing.read`: signing milestones (registration) or that stage's milestones become due once; bell `sales.milestone.due` to holders of `billing.read` who see contracts; date milestones are due by date when read | 3 | 6 |
| `servicing.link-procurement` | `procurement.request.created.v1`, `procurement.request.cancelled.v1` (spare-part origin only) | on event; as the worker with `servicing.parts.approve` and `procurement.read`: sets `spare_part_charge.procurement_request_id` once (`linkProcurementRequest`, skipped if the request is already cancelled), clears it when that request is cancelled (`unlinkProcurementRequest`) so the part can be sent again | 3 | 4 |
| `projects.procurement-history` | `procurement.request.created.v1`, `procurement.goods.received.v1` (project-stage origin only) | on event; as the worker with `projects.read` on behalf of the requester or receiver: `project_event` `procurement.requested` / `procurement.received`, once per event | 3 | 4 |
| `bank.match` | `bank.transaction.ingested.v1` (after a commit) | on event; one transaction per undecided line of the import, as the worker with `bank.match`, `billing.read`, `register.read`; rule 1 on the committer's behalf when they hold `bank.match` and `billing.payment.write`, else it stays a suggestion; a rerun keeps unchanged suggestions and never repeats a rejected one; emits `bank.transaction.matched.v1` per decision | 2 | 3 |
| `reporting.refresh` | `billing.period.closed.v1`, `billing.period.reopened.v1`, `reporting.refresh_requested.v1` ("Refresh now"), pg-boss schedule `30 2 * * *` Europe/Chisinau | as the worker with `reporting.refresh` and `admin.jobs.read`: `refreshReports` through `reporting.refresh_all()`; a run begun after the event covers it (bursts run once); a failure logs a `failed` run and retries, the last retry rings the bell `reporting.refresh.failed` to `admin.jobs.read` holders; the old data stays readable | 2 (60 s) | 7 |
| `mail.connect` | `mail.mailbox.authorized.v1` (payload `{mailboxId, codeId}`) | as the worker with `mail.connect`; takes the sealed code once, exchanges it with Google, requires the ID token and the Gmail profile to name the mailbox's address (else revokes and marks `address_mismatch`), stores the sealed refresh token, marks the mailbox `active` and emits `mail.mailbox.connected.v1` ([ADR-065](DECISIONS.md#adr-065)). Zoho ([ADR-112](DECISIONS.md#adr-112)): the sealed app password takes the code's place and is tried on IMAP and SMTP; expire 120 s | 0 (codes are single-use; a failure is shown on the mailbox), dead letter | M9 |
| `mail.revoke` | `mail.mailbox.disconnected.v1` (payload `{mailboxId}`) | as the worker with `mail.connect`; revokes the token at Google (an invalid one counts as revoked) and deletes it; for Zoho, whose password went with the disconnect, deletes the noted places of its mail | 5, backoff from 60 s, dead letter | M9 |
| `mail.modify` | `mail.thread.modified.v1` (payload `{mailboxId, gmailIds, add, remove}`) | as the worker with `mail.connect`; applies a thread's read, archive or trash change in Gmail (`messages.batchModify`) or, for Zoho, as flags and moves on every copy; a gone mailbox or messages Gmail no longer has end it quietly | 5, backoff from 30 s, dead letter | M9 |
| `mail.fetch-attachments` | `mail.attachments.requested.v1` (payload `{messageId, attachmentIds}`) | as the worker with `mail.connect`; reads the message from Gmail or Zoho once, stores the opened parts in `documents` (owner `mail`, scanned like any file), marks programs `blocked`; polled every second because someone is waiting | 3, backoff from 10 s, dead letter | M9 |
| `mail.send` | `mail.outgoing.requested.v1` (payload `{outgoingId}`) | as the worker with `mail.connect`; claims the queued message (one attempt per 60 s), and after an earlier attempt first looks for it in Gmail (Message-ID, then our own header `X-Lift-Message-Id`) so nothing goes out twice (over SMTP a message that Sent doesn't show after a lost answer fails as `unconfirmed` and only its writer can send it again); forwarded files are fetched and scanned first; then the mailbox is synced. A refusal or the last failure marks it `failed` and rings the writer's bell (`mail.send.failed`). A sweep fails messages whose job was lost for 2 h | 5, backoff from 75 s, dead letter | M9 |
| `mail.sync-round` | schedule every minute (only when `MAIL_GATEWAY` is not `off`) | enqueues one `mail.sync` per active mailbox (`singletonKey` = mailbox id) | 0, exclusive | M9 |
| `mail.sync` | `mail.sync-round` | as the worker with `mail.connect`, `mail.inbox.read` and `register.read`; the 90-day backfill in batches of 100 new messages, then Gmail history from the stored cursor (an expired cursor starts the backfill again, which stores nothing twice); for Zoho the folders of the last 90 days are compared with `mail.message_location` instead; parses with `postal-mime`, sanitizes HTML (`service/html.ts`), drops drafts and spam, links threads to register clients (`ClientAddressBook`), applies label, trash and delete changes; new mail in a shared inbox reopens its conversation and rings the bell (the assignee `mail.thread.answered`, otherwise the members one `mail.inbox.received` per run; nobody during the backfill); Google refusing the token puts the mailbox in `error`; logs and audit rows carry counts only; expire 600 s | 0, exclusive per mailbox (the next round retries) | M9 |
| `companydir.sync` | pg-boss schedule `COMPANYDIR_SYNC_CRON` (default `0 6 * * *` Europe/Chisinau), or an admin's run (`companydir.sync_requested.v1` from "Run Import Now" or "Upload Register File", payload `{runId, manual, requestedBy}`) | as the worker with `companydir.sync` (`onBehalfOf` the requester); queue policy `exclusive` (one queued or running at a time); takes the requested `sync_run`, or the oldest queued one (a request whose own job the queue dropped), or for the schedule starts its own; fails runs that went quiet; skips days 1 to 3 unless requested; downloads only a changed file (or streams the uploaded one from storage), checks, compares and applies it in one transaction, writing phase and counters to `sync_run` outside it and logging one info line per phase ([ADR-062](DECISIONS.md#adr-062)); expire 3600 s | 2, delay 900 s, dead letter | company directory |
| `currency.official-rates` | pg-boss schedule `15 6 * * *` Europe/Chisinau and once at worker start, only when `EXCHANGE_RATE_FEED` is not `off` ([ADR-107](DECISIONS.md#adr-107)) | as `worker:currency`; queue policy `exclusive`; reads the days of the last year that are not kept yet, today first, one transaction and audit row a day, and stops after three failed days (the first run asks about 365 times, a few minutes; it may take 30); fails (3 retries, 30 minutes apart) while today's are missing |
| `currency.bank-rates` | pg-boss schedule `10 9-18 * * 1-6` Europe/Chisinau and once at worker start, only with `ALLRATESTODAY_API_KEY` ([ADR-110](DECISIONS.md#adr-110)) | as `worker:currency`; queue policy `exclusive`, no retry (the next hour is one); FinComBank's board of today and of the days missed, one transaction a day, an audit row only for a change; fails when today's can't be read or is far from the National Bank's | 1 |
| `tenders.sync` | pg-boss schedule `TENDERS_SYNC_CRON` (default `0 7 * * *` Europe/Chisinau, once a day per Max 2026-12-19), only when `TENDER_FEED` is not `off`; or "Run Now" (`tenders.sync_requested.v1`) | as `worker:tenders`; queue policy `exclusive`; claims `tenders.sync_state` (a read older than two hours loses its claim), walks the MTender change feed from the saved cursor (first read: the look-back window, 90 days), reads each changed process (4 at a time) until it catches up, at most 1,000 pages or 40 minutes a run (the next run goes on from the cursor; the first 90-day read is about 50,000 changes), keeps the ones matching the rules and follows kept ones; a process the source failed to send stops the read before its page so the next run tries it again, a malformed or gone one is skipped and noted; then, only after a run that finished, bells: new suggestions since the last finished run to `tenders.decide` (so a failed run's finds are announced by the next good one), deadline reminders 3, 1 and 0 calendar days before (scheduled runs only); runs on every day of the month (it reads a public site and writes only its own tables) ([ADR-095](DECISIONS.md#adr-095)); expire 3600 s | 2, delay 900 s, dead letter | tenders |
| `bank.consent-expiry` | cron | daily 08:00, alert 14 days before expiry | 1 | 3 |
| `telegram.process-update` | `telegram.update.received.v1` (webhook inbox) | as the bot's system actor `worker:telegram` (`telegram.chats.manage`, `identity.self.manage`; `onBehalfOf` the user when linking); one transaction per update under a per-chat advisory lock: registers groups (pending, admin bell `telegram.chat.pending`), links accounts by `/start <code>`, answers `/help`, hints unlinked senders once a day; from phase 4 keeps linked senders' reports (`telegram.message`, `media`) with their lift or project (lift code, sticker link, burst, or a picker question answered by button, read with the sender's own permissions via `actorOnBehalfOf`); outcome kept on the inbox row | 3 | 5 (built) |
| `telegram.idle-reminder` | cron `0 9 * * *` Europe/Chisinau (exclusive) | M5 phase 9, F8: confirmed stops open since at least yesterday (servicing `listOpenStops` as `worker:telegram.reminders` with `servicing.read`) remind the lift's first assigned technician with a live link who may log service, else the reporter, in their private chat with a "Back in service" button (`r:<reminder id>`); one a day and three in all per stop, none while a back-in-service suggestion is pending; the press is a `button` suggestion for Maintenance Queries | 2 | 5 (built) |
| `servicing.ups-reminder` | cron `5 9 * * *` Europe/Chisinau (exclusive) | [ADR-118](DECISIONS.md#adr-118): lifts whose UPS is due for its half-yearly full discharge ring the bell (`servicing.ups.due`) of their assigned technicians, else of the Head of Servicing, one notice per person; as `worker:servicing.ups`; again after 7 days (`servicing.ups_reminder`) until recorded; one audit row per run that sent something | 2 | 2026-12-30 (built) |
| `tasks.reminders` | cron `*/15 * * * *` Europe/Chisinau (exclusive) | CRM revision 2 PR F ([ADR-083](DECISIONS.md#adr-083)): task reminders due on open tasks ring the bell (`tasks.task.reminder`) as `worker:tasks.reminders` with `tasks.work`, only 08:00 to 20:00 Chisinau; each moves to its next time | 2 | CRM rev. 2 (built) |
| `tasks.calendar-reminders` | pg-boss schedule every minute (exclusive) | [ADR-099](DECISIONS.md#adr-099): reminders before meetings (each participant's lead times, not for Not going or cancelled occurrences) and before timed tasks (`remind_before`) ring the bell (`tasks.meeting.reminder`, `tasks.task.reminder`) as `worker:tasks.calendar-reminders`, which reaches Telegram through ADR-097; each send is recorded in `tasks.reminder_sent`, so a retry or a late run sends nothing twice; a reminder more than 10 minutes late is dropped; at most 500 a run | 1, delay 20 s, dead letter | Calendar (built) |
| `telegram.send` | `telegram.outbound.queued.v1` | sends one `telegram.outbound` row; network, 429 and 5xx retried; a 400/403 refusal marks it failed; registered only with `TELEGRAM_BOT_TOKEN`. A visit's card row (ADR-063, 2026-12-14) is drawn at send time and edits the visit's card, with the visit locked (an older refresh is skipped); an answered question is deleted | 5 | 5 (built) |
| `roster.visit-recorded` | `servicing.visit.recorded.v1` `{entryId, elevatorId, authorId, occurredAt}` (servicing emits it for a maintenance visit, repair, inspection or emergency call) and, since CRM revision 2 T3 ([ADR-089](DECISIONS.md#adr-089)), `telegram.visit.reported.v1` (same shape; a person's first report in a Telegram visit, `entryId` = that report) | acting for the author: marks their nearest plan for that elevator (7 days before to 1 day after) Visited and closes its task, or adds a Visited entry; authors outside the maintenance team, inactive authors and dates ahead of the clock or more than 14 days back are skipped; a repeat changes nothing ([ADR-081](DECISIONS.md#adr-081)); expire 60 s | 3, delay 30 s, dead letter | CRM revision 2 |
| `telegram.task-notice` | `tasks.task.notice.v1` `{taskId, userId, title, dueOn, kind, fromUserId?}` (who gave the task, named in the message since 2026-12-19) (tasks emits it when a task is given to someone other than its creator, except @mention tasks already answered in Telegram, and when a task reminder rings) | CRM revision 2 T3 ([ADR-089](DECISIONS.md#adr-089)): once per event (`markProcessed`), queues a private message to the person's live Telegram link in their bot language ("New task: ..." or "Reminder: ...", with the due day) and the same ✅ Done button as @mention tasks (`tk:`), which closes the task with the person's own rights; an unlinked person keeps the bell only; expire 60 s | 3, delay 30 s, dead letter | CRM revision 2 |
| `telegram.bell-notice` | `notifications.notice.created.v1` `{userId, template, data, notificationId}` (notifications emits one per recipient of a bell notice, also when the person switched the bell off for that kind; never for `platform.outbox.gave_up`) | [ADR-097](DECISIONS.md#adr-097): once per event; skips templates with their own message (`tasks.task.assigned`, `tasks.task.reminder`, `telegram.visit.auto_closed`); checks link, active account, the template's permission and the kind's Telegram switch; renders with `describeNotice` in the bot language with an "Open in CRM" URL button; in quiet hours sends it without sound or holds it (the person's `quiet_mode`), folds it past the burst limit (`telegram.notice`). The worker's 60-second tick runs `sweepNotices`: releases due held notices (all checks again), sends one "N more" per person a minute after the last folded one (not in quiet hours), deletes settled rows after 30 days. `telegram.task-notice` uses the same delivery with the Tasks kind | 3, delay 30 s, dead letter | Telegram notices |
| `notifications.push` | `notifications.notice.created.v1` (the same event) | [ADR-119](DECISIONS.md#adr-119): once per event, only when the person has a device; checks active account, the template's permission and the kind's Push switch, then sends, holds (quiet hours) or folds (burst limit) in `notifications.push_notice`; emits one `notifications.push.requested.v1` per device. The worker's 60-second tick runs `sweepPush`: held notices, one "N more" per finished burst, rows after 30 days, devices unseen for 60 days. Runs only with the `VAPID_*` keys | 3, delay 30 s, dead letter | Push |
| `notifications.push-send` | `notifications.push.requested.v1` `{kind: notice, more or test, deviceId, …}` | [ADR-119](DECISIONS.md#adr-119): one device each, so a retry repeats only that device; checks the owner, rights and address again, sends through the `PushGateway` port (`integrations/webpush`); 404 or 410 removes the device | 6, growing delay, dead letter | Push |
| `telegram.fetch-media` | `telegram.media.received.v1` (a kept report with a file) | as `worker:telegram` on behalf of the sender: `getFile`, download capped at the kind's limit (photos and voice 20 MB, audio 50 MB, video and documents 200 MB, and never above the gateway's: cloud 20 MB, our bot-api server 200 MB), `documents.storeFile` (owner `telegram`, type sniffed; then scanned), media row `stored`, `too_large` (the sender is told to upload from the lift's page) or `failed`; audited `telegram.media.fetch`; two at a time | 5 | 5 (built) |
| `documents.erase-file` | `documents.file.purged.v1` `{fileId}` ([ADR-111](DECISIONS.md#adr-111)) | deletes the bytes of a file its module purged (`documents.purgeFiles`); refuses a file still in use; a storage error is retried for about two days, then the dead letter is kept | 12 | Files step 3 (built) |
| `files.purge-bin` | cron `15 3 * * *` Europe/Chisinau (exclusive) | as `worker:files.bin` with `files.manage`: with `FILES_BIN_PURGE=on` deletes what has been in the bin of Files for 30 days and queues the removal of bytes nothing else uses; with `count` (default) only logs the numbers. Also deletes old password tries and records of external links | 2 | Files step 3 (built) |
| `documents.scan-file` | `documents.file.stored.v1` (verified upload or stored import; not platform-rendered PDFs) | on event | 5 | 5 (built) |
| `documents.rescan` | worker start with `CLAMD_URL` set; each batch of 50 queues the next | on start | 3 | 5 (built) |
| `telegram.transcribe` | `documents.file.scanned.v1` (a file became servable: `clean`, or `skipped` without a scanner; payload `{fileId, ownerModule}`) and `telegram.voice.stored.v1` (the fetch linked a voice or audio file to its report; payload `{mediaId}`): whichever comes second does the work | as `worker:telegram`: skips other modules' files; reads the file with `readStoredFile` (`servable`; not yet servable answers `waiting`), takes a 15-minute lease on the media row (`transcribe_claimed_at`, one paid call at a time), sends it to the `Transcriber`, stores `telegram.transcript` once per message (audit `telegram.transcript.create` without the text), emits `telegram.transcript.ready.v1`; a refused file (400, 413, 415, 422) is stored as an empty transcript; auth, quota, 429 and 5xx are retried (then dead letter); no `ELEVENLABS_API_KEY`: skipped; concurrency 2 | 5 | 5 (built) |
| `servicing.transcribe` | `documents.file.scanned.v1` and `servicing.log_files.attached.v1` (2026-12-14): whichever comes second does the work | as `worker:servicing` (`servicing.read`): skips other modules' files, files on no live visit and anything not `audio/*`; reads with `readStoredFile` (`servable`, 20 MB; not yet servable answers `waiting`); at most 60 calls per visit author in 24 hours (`over_limit`); a 15-minute lease row in `servicing.file_transcript`, then the `Transcriber`; stores the text once (audit `servicing.transcript.create` without the text) and the lift history shows it under the player; a refused file stores empty text; outages are retried (lease given back); no `ELEVENLABS_API_KEY`: skipped. Files handed over from Telegram are not sent again | — | built |
| `telegram.understand` | `telegram.words.ready.v1` (intake deferred a report's text because a model is set: a new report it would ask about, or text answering the open question) and `telegram.transcript.ready.v1` | as `worker:telegram`: a report still without its lift; a voice note uses its transcript; outside any transaction, sends the redacted words and the reply language to the `FieldReportStructurer` with the understand prompt (`engine/understand.ts`: street, house, block, entrance, locality, lift code, problem; Zod-checked, links and mentions dropped); then in one transaction `replyToWords` locks the sender's question, searches the register with the address (entrance orders the matches) and asks with a templated reply that repeats the problem and address; no model, a refusal or an error matches the raw words instead (no retry); empty transcript asks for the address in writing; a voice report gets no question before its transcript when a transcriber is set, and a voice note never heard within 3 minutes (fetch too large or failed, scan or provider stuck, no transcriber) gets an empty transcript from the worker's one-minute sweep `sweepUnheardVoices`, so the bot still asks; since CRM revision 2 T1 ([ADR-087](DECISIONS.md#adr-087)) a visit on a known elevator with only photos or videos one minute after the last one gets one question for the problem from the 30-second sweep `sweepWordlessMedia`, a visit open 30 minutes reminds its opener every 30 minutes from 08:00 to 20:00 Chisinau (`sweepOpenVisits`, every minute, [ADR-088](DECISIONS.md#adr-088)); the same minute runs bot v2's `sweepAutoClose` (20:00 Chisinau: open visits close `auto`, bell `telegram.visit.auto_closed` and a private message to Head Of Servicing) and `sweepVisitChats` (10 minutes after close: delete the visit's group reports except the card and @mention tasks, where the bot may delete; [ADR-091](DECISIONS.md#adr-091)), and replies follow each message's own language (`wordsLocale`); concurrency 2 | 2 | 5 (built) |
| `telegram.visit-status` | `telegram.visit.closed.v1` (a technician closed a visit with В работе or Не работает, bot v2, [ADR-091](DECISIONS.md#adr-091)) | as `worker:telegram`: waits (retry) until the visit's voice notes are transcribed and its last report is sorted; skips a visit that already holds a visit item; spends one paid LLM call; sends only the visit's words, redacted and as data (`engine/visit-status.ts`), to the `FieldReportStructurer`; the Zod-checked answer (breakdown, planned maintenance, false call, other problem, plus a one-line summary) becomes a `visit` suggestion written into the lift's history at once by the technician who closed it (`applyNoteNow`: pending with `applied_ref`, the office may reject it) | 5 | 5 (built) |
| `telegram.structure` | `telegram.message.ready.v1` (a report got its target, at intake or when the question is answered) and `telegram.transcript.ready.v1` | as `worker:telegram` on behalf of the sender: once per message (`structured_at`); a voice note waits for its transcript; a photo without words is marked done with no suggestion; takes a 10-minute lease (`structure_claimed_at`), sends the redacted words (IBAN, IDNO, email, phone, runs of 9+ digits) and the target kind to the `FieldReportStructurer`; the answer is checked in `engine/structure.ts` and stored as `pending` suggestions (audit `telegram.suggestion.create`, event `telegram.suggestion.created.v1`); an unusable answer or no model gives one "other" suggestion; a target changed meanwhile releases the lease and retries; concurrency 2. The worker's interval sweep (`sweepUnstructuredReports`) hands reports still unsorted after 2 hours (no transcript, provider down) to review as one "other" suggestion, without the model | 5 | 5 (built) |

| `register.qr.mark-printed` | `printing.job.done.v1` (a sticker job's printer answered ready) | as `worker:register.qr.mark-printed` on behalf of the sender: marks only the job's tags that are still live, audits `register.qr.print` with `via: printer`; skips other sources | 3 | QR printing |

**Voice service ([ADR-123](DECISIONS.md#adr-123)).** Not a pg-boss job but a process of its own from the worker's image, `src/voice/main.ts`: ElevenLabs opens a WebSocket to it for each call (`VOICE_PUBLIC_URL`, port `VOICE_PORT`, health `GET /health`). `gateway.ts` checks the signature, `session.ts` holds one conversation, `protocol.ts` parses its messages with Zod; the answers come from `answerTurn` in the `secretary` module, streamed word by word, and new speech stops the one in progress. It connects as `lift_app` and keeps no state between calls, so a restart only ends the calls in progress.

**Print gateway ([ADR-072](DECISIONS.md#adr-072)).** Not a pg-boss job: the worker also runs a small WebSocket server (`src/worker/print-gateway`, dependency `ws`) on `PRINT_GATEWAY_PORT` (default 8080, 0 turns it off). Zebra printers log in over Zebra Weblink (Basic auth with serial and secret, subprotocol `v1.weblink.zebra.com`, a main and a raw channel). Every 2 s it claims the oldest queued job of a connected printer (one `sending` job per printer, enforced by a partial unique index), writes the ZPL, then asks `~HQES`: ready ends the job `done` (the printer accepted it), an error answer `failed` with the reason and a bell; no answer closes and reopens the raw channel and leaves the job to the 60 s lease, which ends it `unknown`. Jobs are never resent; a claimed job that was never written goes back to the queue, and queued jobs whose printer stays away 90 s fail as `offline`. The demo printer is a simulated ZD421t inside the same worker that logs in over loopback like a real one.

Failed jobs after final retry go to a dead-letter queue and raise an admin notification and a Sentry event.

### 3.6 Outbox pattern

Rule: **services never enqueue jobs or call external systems directly.** They write an outbox row in the same transaction as the state change.

Tables `platform.outbox` and `platform.processed_event`: [DATABASE.md](DATABASE.md) section 6.

The relay selects unpublished rows `FOR UPDATE SKIP LOCKED LIMIT 100`, looks up subscribers in a static registry (`worker/subscriptions.ts`), sends one pg-boss job per subscriber in the same transaction (the pg-boss `db` option), with a job id derived from `subscriber:event_id` so a second send of the same pair is ignored ([ADR-039](DECISIONS.md#adr-039)), then sets `published_at`. A failed send records `attempts` and `last_error` and is retried on the next pass, up to 20 attempts; each event has its own savepoint, so one failure doesn't hold back the batch (`src/platform/outbox/relay.ts`). Consumers insert into `processed_event` inside their own transaction and skip if the row exists. Published outbox rows are kept 90 days, then pruned (the audit log is the permanent record).

### 3.7 Integration adapters (ports and adapters)

| Port (defined in) | Adapter(s) | Fake for tests | Fallback | Milestone |
|---|---|---|---|---|
| `EFacturaGateway` (billing) | `integrations/efactura/soap` (node-soap, XSD validation before send) | in-memory gateway with scripted failures | XLSX/XML export for manual upload | 2 |
| `TaxpayerLookup` (register) | same SOAP adapter, `GetTaxpayersInfo` | static map | manual entry | 2 |
| `PdfRenderer` (documents) | Gotenberg HTTP | returns fixed PDF | none needed | 1 (QR labels, called by the app), 2 (statements, called by the worker) |
| `ObjectStorage` (documents) | S3 client (RustFS locally, ADR-038) | local temp dir | n/a | 1 |
| `Mailer` (notifications) | SMTP (nodemailer) | captured outbox; Mailpit locally | in-app only | 1 (auth emails) |
| `BankFeed` (bank) | `file` (FinComBank XML export, ADR-057; 1C exchange or MT940 when a sample arrives), `berlin-group` (Salt Edge Priora `fincombank_retail` or licensed aggregator) | fixture feed | file import is the default | 3 |
| `TelegramGateway` (telegram-intake) | grammY (cloud Bot API, then local bot-api server) | fake updates | n/a | 5 |
| `MapTileStore` (register) | byte ranges of the `MAP_TILES_KEY` object through the S3 adapter's `getRange` (`appMapTiles` in `src/composition`) | inline store in `service/map-tiles.test.ts` | null: the maps use OpenFreeMap and the tiles route answers 404 | Elevator map |
| `Geocoder` (register) | Nominatim `/search` over `fetch` (`integrations/nominatim`, `GEOCODER_URL`, default the public server; the app URL as user agent) | `integrations/nominatim/fake.ts` (known addresses and locality centres) | pins placed by hand; no `GEOCODER_URL` needed | Elevator map |
| `Transcriber` (telegram-intake) | ElevenLabs Scribe over `fetch` (`integrations/elevenlabs`, model `ELEVENLABS_STT_MODEL`, default `scribe_v2`); Whisper as alternate (bake-off, phase 9) | queued transcripts (`integrations/elevenlabs/fake.ts`) | no `ELEVENLABS_API_KEY`: voice notes are not transcribed, the office listens; a refused file is stored as an empty transcript | 5 (built, phase 6) |
| `AssistantModel`, `Transcriber`, `Speaker` (assistant, [ADR-105](DECISIONS.md#adr-105)) | Claude (`integrations/anthropic/assistant.ts`, `ANTHROPIC_ASSISTANT_MODEL`), Scribe with a 30 s limit, ElevenLabs text to speech (`integrations/elevenlabs/speech.ts`), all over `fetch` | `assistant-fake.ts`, `speech-fake.ts`; the browser test uses a local stand-in (`tests/e2e/support/ai-stand-in.ts`) | without a key the panel says the assistant is not connected yet |
| `PartFinder`, `PartSorter` (procurement, `modules/procurement/ports.ts`, [ADR-108](DECISIONS.md#adr-108)) | Claude over `fetch`: `integrations/anthropic/web-search.ts` (the provider's web search tool, at most 5 searches) and `assistant.ts` (JSON answer, no tools), `ANTHROPIC_ASSISTANT_MODEL` | `web-search-fake.ts`, `assistant-fake.ts`; browser tests use the stand-in | without a key the search says it is not set up yet |
| `TalkModel`, `VoiceProvider` (secretary, [ADR-123](DECISIONS.md#adr-123)) | Claude with tools, streamed (`integrations/anthropic/talk.ts`); ElevenLabs Speech Engine and call tokens (`integrations/elevenlabs/voice-engine.ts`), its signature (`upstream-auth.ts`), all over `fetch` and Node crypto | `talk-fake.ts`, `voice-engine-fake.ts`, `upstream-auth-fake.ts` (a real ML-DSA key); the browser test uses the AI stand-in | without keys or `VOICE_PUBLIC_URL` the call window says the secretary is not connected yet | Voice secretary |
| `QrReader` (telegram-intake) | `zxing-wasm` 3.1.9 reader in WebAssembly (`integrations/zxing`, WASM loaded from the package, no CDN), worker only through `src/composition/qr-reader.ts` ([ADR-091](DECISIONS.md#adr-091)) | queued codes (`integrations/zxing/fake.ts`) | unreadable photo: no lift named, the bot's question stays | Bot v2 (built, PR A) |
| `PushGateway` (notifications) | `web-push` 4.0.0 (`integrations/webpush`), worker only through `pushGatewayFromEnv` in `src/composition`; 10 s timeout, no redirects, errors carry only the HTTP status ([ADR-119](DECISIONS.md#adr-119)) | in-memory gateway (`integrations/webpush/fake.ts`) | bell and Telegram | Push |
| `FieldReportStructurer` (telegram-intake) | Claude Messages API over `fetch` (`integrations/anthropic`, structured outputs with the module's JSON schema, no tools, server-side refusal fallback, model `ANTHROPIC_MODEL`, default `claude-sonnet-5-5`); answers re-checked with Zod in `telegram/engine/structure.ts` | queued answers (`integrations/anthropic/fake.ts`) | no `ANTHROPIC_API_KEY`, a refusal, or a malformed answer: one "other" suggestion with the report text, marked unstructured | 5 (built, phase 6) |
| `ExchangeRateFeed` (currency, `modules/currency/ports.ts`) | National Bank of Moldova's daily XML over `fetch` (`integrations/bnm`, host pinned to `www.bnm.md`, no key; `EXCHANGE_RATE_FEED=bnm`); ([ADR-107](DECISIONS.md#adr-107)) | in the tests |
| `BankRateFeed` (currency, `modules/currency/ports.ts`) | AllRatesToday's JSON over `fetch` (`integrations/allratestoday`, host, country and bank pinned, key `ALLRATESTODAY_API_KEY`), worker only ([ADR-110](DECISIONS.md#adr-110)) | in the tests |
| `TenderFeed` (tenders, `modules/tenders/ports.ts`) | MTender public OCDS API over `fetch` (`integrations/mtender`, host pinned to `public.mtender.gov.md`, no key; `TENDER_FEED=mtender`); an e-Achiziții adapter beside it when that system publishes an API ([ADR-095](DECISIONS.md#adr-095)) | `integrations/mtender/fake.ts` (record packages in memory; tests and demo load `tests/fixtures/mtender`) | `TENDER_FEED=off`: no reads, the pages show what is stored | ADR-095 |
| `BackupArchive` (backups, `modules/backups/ports.ts`) | Cloudflare R2 over the S3 API with a read-only token (`integrations/s3/backup-archive.ts`: ListObjectsV2 under `<BACKUP_PREFIX>/db/`, 5-minute presigned GET) | a list in memory (tests) | `BACKUP_ARCHIVE_S3_*` unset: the page says the archive is not connected | Phase 5 |
| `MalwareScanner` (documents) | clamd `INSTREAM` over TCP (`integrations/clamav`, own client) | EICAR detector (`integrations/clamav/fake.ts`) | no `CLAMD_URL`: files marked `skipped` as before M5; scanner error: file stays unserved and the job retries | 5 (built) |
| `SignatureGateway` (documents) | MSign SOAP | fake | sign outside platform | later, not planned (deferred in M8, ADR-061) |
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
6. Enforcement: `eslint-plugin-boundaries` (element types: `app`, `module-public`, `module-private`, `platform`, `integration`, `composition`, `worker`) runs in CI and editors (today in `eslint.config.mjs`: integrations import only platform, only composition imports integrations, the worker imports modules, composition and platform, and the app may import composition for adapters such as object storage, ADR-047); `pnpm sql:check` (`scripts/check-sql-boundaries.ts`, CI lint job) fails a migration statement that reads (`FROM`/`JOIN`) tables of two module schemas instead of their `v_public_*` views; four older trigger checks are allowed by name with their ADR.

### 4.2 Module catalogue

| Module | Schema / tables owned | Public service API (examples) | Emits | Consumes | Milestone |
|---|---|---|---|---|---|
| **identity** | `identity`: Better Auth tables (`user`, `session`, `account`, `verification`; `two_factor`, ADR-068), `role`, `permission`, `role_permission`, `user_permission_override`, `user_preference` (M1 phase 7), `user_photo` (ADR-120), `telegram_link` (M5), `rate_limit`. Better Auth itself lives in `identity/auth` (`createAuth`, `getAuth`, `currentActor`; route `/api/auth/*`), session policy in `identity/engine` ([ADR-040](DECISIONS.md#adr-040)) | `currentActor(headers)`, `getActor(session)`, `createFirstAdmin` (CLI), `runAction` (the server action runner every module uses), `listUsers`, `getUser`, `updateUser`, `setPermissionOverride`, `removePermissionOverride`, `reactivateUser`, `resendSetPasswordLink`, `forgetTrustedDevices`, `getMyCodeSettings`, `sendPhoneCheck`, `confirmPhoneCheck`, `switchToEmailCodes` (ADR-069), `getPreferences`, `setShellPreferences`, `setThemePreference`, `setTablePreferences`, `saveView`, `deleteSavedView`, `setOwnLocale`, `can(ctx, perm)`, `authorize(ctx, perm)`, `createUser`, `setUserRole`, `grantPermission`, `revokePermission`, `deactivateUser`, `linkTelegram` | `identity.user.created.v1`, `identity.permissions.changed.v1` | none | 1 |
| **register** | `register`: `client`, `client_bank_account`, `client_contact`, `building`, `elevator`, `elevator_qr_tag`, `contract`, `contract_file` (ADR-101), `contract_unit`, `fee_version`, `import_batch`, `import_row` | built M1 phase 8: `listClients`, `getClient`, `createClient`, `updateClient`, `archiveClient`, bank account and contact functions, `createBuilding`, `listCodeAreas` (ADR-094), `createClientWithBuilding` (client and first building in one transaction, 2026-12-14), `updateBuilding`, `setBuildingType`, elevator map (ADR-071): `setLocation`, `markLocationChecked`, `clearLocation`, `listMapBuildings`, `createElevator`, `updateElevator`, `listElevators`, `getElevator`, `createContract`, `updateContract`, `attachElevatorToContract`, `endCoverage`, `cancelContractUnitEntry`, `terminateContract`, `getContract`, `setMonthlyFee`; contract files (ADR-101, files through the documents upload pipeline, owner `contracts`): `attachContractFiles`, `setContractSignedCopy`, `removeContractFile`, `listContractFiles`, `listClientContractFiles`, `previewContractFiles`; later: `resolveQrToken(token)`, `issueQrTags`, `rotateQrTag`, `getBillableUnits(month)`, `resolveClientByIban/Idno`; M8 phase 4: `getDocumentRecipients` (`billing.email.send`; contacts marked "receives documents", else the client's email, with the client's document language) ; company directory ([ADR-062](DECISIONS.md#adr-062)): port `CompanyLookup` (`search`, `byIdno`, `changesForIdnos`, defined in `register/ports.ts`, wired in `src/composition` from `@/modules/companydir`, in-memory fake `src/composition/company-lookup-fake.ts`) behind `lookupCompanies`, `browseCompanies`, `getRegisterCompany` (Company Search), `companyForClientForm`, `getClientRegisterInfo`, `updateClientFromRegister` and `listClientRegisterChanges`; register never reads `companydir` tables | `register.client.created.v1`, `register.building.type_changed.v1`, `register.fee.changed.v1`, `register.contract.terminated.v1` | `sales.contract.signed.v1` (M6) | 1 |
| **companydir** ([ADR-046](DECISIONS.md#adr-046), [ADR-062](DECISIONS.md#adr-062)) | `companydir`: `snapshot`, `sync_run`, `company`, `company_role`, `company_activity`, `activity_code`, `company_change` (read-only copy of the ASP state register) | built: `importRegisterFile`, `syncFromSource` (queue `companydir.sync`, daily cron, skips days 1 to 3), `searchCompanies` (endpoint `GET /api/v1/companydir/search`), `getCompanyByIdno`; step 7: `changesForIdnos` (status, leader and founder changes of given IDNOs in the newest applied snapshots, `companydir.read`), `listSnapshots` (snapshot report, `companydir.sync`); import runs with progress (Max 2026-12-13, table `sync_run`): `listSyncRuns` (current run and history), `requestSync` ("Run Import Now") and `requestUploadSync` ("Upload Register File", upload purpose `companydir.register`, policy `REGISTER_FILES`), both queue a run and emit `companydir.sync_requested.v1`, and `runSyncJob` (the worker job; streams an upload with documents `copyStoredFileTo`); port `RegisterSource` (adapter `src/integrations/asp`, fake `src/integrations/asp/fake.ts`); pure parsers and search ranking in `companydir/engine`; streaming XLSX reader in `platform/spreadsheet` | `companydir.snapshot.applied.v1`, `companydir.sync_requested.v1` (to its own queue) | none | company directory (after Phase 5, built ahead by ADR-062) |
| **servicing** | `servicing`: `idle_period`, `spare_part_charge`, `service_log_entry`, `service_log_file`, `file_transcript` (2026-12-14), `qr_scan`, `elevator_assignment` (M5 phase 3), `ups_reminder` (ADR-118) (M4/M5: `fault`) | `recordQrScan` (M1); built M5 phase 3: `assignElevators`, `unassignElevators`, `listElevatorAssignees`, `listAssignableStaff`, `listMyElevatorIds`; elevator map (ADR-071): `listStoppedElevatorIds` (`register.map.read`); built M2 phase 2: `recordIdlePeriod`, `endIdlePeriod`, `confirmIdlePeriod`, `rejectIdlePeriod`, `replaceIdlePeriod`, `recordSparePart`, `approveSparePart`, `rejectSparePart`, `addServiceLogEntry`, `getElevatorHistory` (keyset), `getBillingInputs(month, elevatorIds)`; port `PeriodLock` wired by composition; 2026-12-14: `transcribeVisitVoice` (worker), port `Transcriber` (the same Scribe adapter as telegram's); ADR-118: `getUpsDischarge`, `listUpsDue`, `recordUpsDischarge`, `sendUpsReminders` (worker) over register's `listUpsElevators` | `servicing.idle_period.confirmed.v1`, `servicing.idle_period.changed.v1` (a confirmed period ended or rejected, M2 phase 2), `servicing.idle_period.changed.v1`, `servicing.spare_part.approved.v1`, `servicing.log_files.attached.v1` (a visit saved with uploads, `{entryId, fileIds}`, 2026-12-14), `servicing.visit.recorded.v1` (CRM revision 2, ADR-081: a visit, repair, inspection or emergency call in the history) | `telegram.suggestion.confirmed.v1` (M5) | 1 (`qr_scan`), 2 (rest) |
| **billing** | `billing`: `vat_rule`, `billing_period`, `statement`, `statement_version`, `statement_line`, `invoice`, `invoice_statement`, `invoice_line` (ADR-049), `efactura_submission`, `payment`, `payment_allocation`, `doc_sequence`, `due_deferral` and view `v_item` (ADR-085) | `requestDeferral`, `decideDeferral`, `listDeferrals` (ADR-085; upload policy `BILLING_FILES`), `generatePeriod`, `approveVersions`, `createCorrection`, `requestEfacturaUpload`, `syncEfacturaStatus`, `recordPayment`, `allocatePayment`, `closePeriod`, `reopenPeriod`, built M2 phase 1: `createVatRule`, `listVatRules`, `isLockedFrom` (the register's `PeriodLock` port); built M2 phase 6: `generatePeriod`, `requestPeriodGeneration`, `refreshAfterChange`, `getPeriodChecklist` (reads `register.getBillableUnits`, `register.listUncoveredElevators`, `servicing.getBillingInputs`, `servicing.getMonthOpenItems`); built M2 phase 8: `approveStatements` (reads `register.getDocumentParties`), `getCompanyProfile`, `saveCompanyProfile`, `renderStatementPdf` (ADR-052); built M2 phase 9: `closePeriod`, `reopenPeriod`, `getCloseBlockers`, `createCorrection` (ADR-053); built M8 phase 4 (ADR-061): `sendDocuments`, `sendStatementDocuments`, `previewDocumentSend`, `listDocumentEmails` (reads register `getDocumentRecipients`, queues notifications `requestDocumentEmail`); built M8 phase 2 (ADR-061): `issueMilestoneStatement` (reads sales `getMilestoneForBilling` and records with `linkMilestoneStatement` in the same transaction), `describeStatements`; later: `getReceivables`, `isPeriodLocked` (implements servicing's `PeriodLockPolicy`) | `billing.period.generated.v1` (built phase 6), `billing.period.generation_requested.v1` (built phase 6), `billing.statement.approved.v1` (built phase 8), `billing.statement.uploaded.v1`, `billing.statement.signed.v1`, `billing.statement.overdue.v1`, `billing.payment.recorded.v1`, `billing.period.closed.v1` (built phase 9), `billing.period.reopened.v1` (built phase 9) | `servicing.*` and `register.fee.changed.v1`, `register.contract.terminated.v1`, `register.building.type_changed.v1` (flag drafts and live statements, phase 6), `bank.transaction.matched.v1` (M3) | 2 |
| **bank** | `bank`: `bank_account`, `bank_import`, `bank_transaction`, `match_suggestion`, `transaction_match`, `expense_category`, `expense_rule` (built M3 phase 1, ADR-057; `bank_consent` only with the optional API feed) | built M3 phase 1: `listBankAccounts`, `createBankAccount`, `archiveBankAccount`, `listExpenseCategories`; later: `importStatementFile`, `pullApiFeed`, `confirmMatch`, `rejectMatch`, `assignExpense`, `startConsent`, `handleConsentCallback` | `bank.transaction.ingested.v1`, `bank.transaction.matched.v1`, `bank.consent.expiring.v1` | `billing.statement.approved.v1` (refresh candidates) | 3 |
| **projects** | `projects`: `project`, `project_stage`, `task`, `task_comment`, `project_file`, `project_event` (built M4 phase 1, ADR-058) | `createProject`, `updateProject`, `advanceStage`, `stepBackStage`, `setProjectStatus`, `listProjects`, `getProject`, `listProjectHistory`; tasks (phase 2) `createTask`, `updateTask`, `assignTask`, `moveTask`, `setTaskStatus`, `commentTask`, `hideTaskComment`, `attachProjectFiles`, `getBoard`, `getTask`, `listProjectFiles`, `listMyTasks`; M6 phase 6 `createProjectFromOffer` (job `projects.from-offer`); M8 phase 6 `listCompletedInstallations` (installation stage completed in a month, with installation-task assignees; for payroll); CRM revision 2 PR B (ADR-080) `project_step`, `permit`: `getConfiguration`, `setStepStatus`, `addPermit`, `updatePermit`, `movePermit`, `cancelPermit`, `attachPermitFiles`, `getProjectPrepayment`; port `PrepaymentPolicy` (sales `signingMilestones` plus billing `statementPaidAmounts`, wired in composition); CRM revision 2 PR C (ADR-081) port `CrewPolicy` (roster `hasCrew`, wired in composition: Procurement > Installation needs a crew, `crew_required`) | `projects.project.created.v1` (optional `salesContractId` since M6 phase 6), `projects.stage.completed.v1`, `projects.task.assigned.v1` (phase 2, `{projectId, taskId, assigneeId, departmentRole}`) | `procurement.request.created.v1`, `procurement.goods.received.v1` (history, phase 6); `sales.offer.approved.v1` (M6 phase 6); later `telegram.suggestion.confirmed.v1` | 4 |
| **procurement** | `procurement`: `supplier`, `purchase_request`, `purchase_request_line` (built M4 phase 5, ADR-058; no purchase order until M8); `quote`, `quote_line`, `import_rate`, `purchase_cost`, `line_certificate` ([ADR-106](DECISIONS.md#adr-106)); `sourcing_search`, `sourcing_candidate` ([ADR-108](DECISIONS.md#adr-108)); `answer_reading` ([ADR-109](DECISIONS.md#adr-109)) | `createSupplier`, `updateSupplier`, `archiveSupplier`, `listSuppliers`, `getSupplier`; `createRequest` (manual or project stage), `markOrdered`, `receiveLines`, `cancelRequest`, `setRequestBuyer` (the Buyer gets a tasks `purchase` task, ADR-084), `listRequests`, `getRequest`; quotes `getQuotes`, `createQuote`, `updateQuote`, `withdrawQuote`, `chooseQuote`, `setPaidAmount`, rates `listImportRates`, `setImportRate`; safety parts `setSafetyKind`, `addCertificates`, `removeCertificate`; web search `startPartSearch`, `getPartSearch`, `listPartSearches`; suppliers' answers `readSupplierAnswer`, `getSupplierAnswer`; `getSavings`; worker `notifyRequestCreated`, `runPartSearch`, `sweepPartSearches`, `runSupplierAnswer`, `sweepSupplierAnswers`. Pure `engine/receipt.ts`, `engine/landed-cost.ts`, `engine/safety.ts`, `engine/part-search.ts`, `engine/request-text.ts`, `engine/supplier-answer.ts`, `engine/savings.ts` | `procurement.request.created.v1` (`{requestId, number, originType, projectId, requestedBy}`), `procurement.goods.received.v1` (`{requestId, number, projectId, complete}`), `procurement.request.cancelled.v1`, `procurement.part_search.requested.v1`, `procurement.supplier_answer.pasted.v1` | `servicing.spare_part.procurement_requested.v1` (phase 6); later `telegram.suggestion.confirmed.v1` | 4/5 |
| **currency** ([ADR-107](DECISIONS.md#adr-107)) | `currency`: `official_rate`, `bank_rate` (migrations `0115`, `0118`); only `lift_app` | `currentRates`, `rateHistory`, `officialRateOn` (`currency.read`), `setBankRates`, `syncOfficialRates`, `syncBankRates` (`currency.manage`) | none | audit, identity (`authorize`) |
| **tenders** ([ADR-095](DECISIONS.md#adr-095)) | `tenders`: `tender`, `participation`, `participation_lot`, `rule`, `setting`, `sync_state` (migration `0097`); only `lift_app` | `listTenders`, `getTender`, `decideTender`, `saveParticipation`, `listTenderLeads`, `getTenderSettings`, `updateTenderSettings`, `addTenderRule`, `setTenderRuleActive`, `requestTenderSync`; worker `runTenderSync`, `sendTenderNotices`; pure `engine/` (OCDS reading, rule matching, Won/Lost suggestion, Chisinau days) | `tenders.sync_requested.v1` | none (uses identity holders, notifications, billing `getCompanyProfile` in the worker) | public tenders |
| **backups** ([ADR-096](DECISIONS.md#adr-096)) | none (reads the off-site archive's listing) | `listBackups`, `backupDownloadUrl`; pure `engine/dumps.ts` (dump names, 26-hour staleness) | none | audit, notifications (holders), identity (`authorize`) | Phase 5 |
| **sales** | `sales`: `opportunity`, `opportunity_event`, `elevator_spec` (CRM revision 2, ADR-079), `vendor_spec_request` (read only since then), `sales_file`, `offer`, `offer_line`, `sales_contract`, `contract_milestone` (built M6 phases 1-7, ADR-059; `statement_id` links billing's milestone statement, M8) | `createLead`, `updateOpportunity`, `qualifyOpportunity`, `moveOpportunity`, `markLost`, `reopenOpportunity`, `getBoard`, `getOpportunity`, `listOpportunityHistory`, `listClientOpportunities`; client specification `addElevatorSpec`, `updateElevatorSpec`, `removeElevatorSpec`, `listElevatorSpecs` (ADR-079), `attachSalesFiles`, `listSpecRequests` (earlier vendor requests, history only), `listSalesFiles`; offers (phase 4) `draftOffer`, `updateOfferDraft`, `submitOffer`, `approveOffer`, `returnOffer`, `listOffers`, `getOffer`, `listOffersAwaitingApproval`, worker `notifyOfferSubmitted` (job `sales.notify-offer-submitted`) and `renderOfferPdf` (phase 5, job `sales.offer.render-pdf` on `sales.offer.submitted.v1`, Gotenberg, file owned by sales with `sales.read`); ports `VatPolicy` (billing's `projectWorkVatRule` and `vatRuleBasis`) and `SupplierDetails` (billing's `documentSupplier`), wired in composition; phase 6 `linkContractProject` (job `sales.link-project` on `projects.project.created.v1` with a `salesContractId`), `getContractForProject` and `describeSalesContracts` (links from other modules); phase 7 `registerContract` (creates the register contract through register's `createContract` in the same transaction, kind installation or supply), `listSalesContracts`, `listMilestones`, worker `markMilestonesDueFor` (job `sales.milestones-due`); M8 phase 2 (ADR-061) `updateMilestones` (`sales.milestone.write`), `getMilestoneForBilling` and `linkMilestoneStatement` (called by billing inside its issuing transaction); CRM revision 2 PR E (ADR-082): `createManualContract`, `getSalesContract`, `describeMilestones`, offers for prospects | `sales.offer.submitted.v1` `{offerId, opportunityId, number, version, submittedBy}`, `sales.offer.approved.v1` `{offerId, contractId, opportunityId, clientId, buildingId, number, title, approvedBy}`; `sales.contract.registered.v1` `{contractId, registerContractId, opportunityId, projectId, number, offerNumber, registeredBy}` (phase 7) | `projects.project.created.v1` (phase 6), `projects.stage.completed.v1` (phase 7) | 6 |
| **telegram** (telegram-intake, `src/modules/telegram`) | `telegram`: `chat`, `chat_member`, `inbound_update`, `user_link`, `link_code`, `outbound` (built phases 2-3), `message`, `media`, `conversation` (built phase 4: field reports, their files, the "which lift?" question), `transcript`, `suggestion` (built phase 6; phase 7 adds button suggestions and the `detail` question step: quick actions, `/mylifts`, `/mytasks` inside `processUpdate`, reading projects `listMyTasks`, servicing `listMyElevatorIds`, register `matchElevators`) | built: `handleWebhook`, `receiveUpdate`, `processUpdate`, `sendOutbound`, `fetchMedia`, `transcribeVoice`, `structureMessage`, `understandMessage`, `classifyVisit`, `listTelegramGroups`, `approveTelegramGroup`, `blockTelegramGroup`, `createLinkCode`, `getMyTelegramLink`, `unlinkMyTelegram`, `unlinkTelegramUser`, `listTelegramUsers`, `listQueries`, `countQueries`, `confirmSuggestion`, `rejectSuggestion` (phase 8); `searchReports`, `listReportMedia` (ADR-084); `askQuery`, `makeQueryTask`, `archiveQuery`, `listAskablePeople`, `listLaunchBlockers`, `solveLaunchBlocker` (ADR-090, `service/query-actions.ts`; calls tasks `createQueryTask`, `listTasksByIds`); `sendBellNotice`, `sweepNotices`, `renderBellNotice` (ADR-097, table `notice`, pure `engine/quiet.ts`); ports `TelegramGateway`, `Transcriber`, `FieldReportStructurer`; later `reassignMessage` | `telegram.update.received.v1`, `telegram.outbound.queued.v1`, `telegram.media.received.v1`, `telegram.voice.stored.v1`, `telegram.message.ready.v1`, `telegram.transcript.ready.v1`, `telegram.words.ready.v1`, `telegram.suggestion.created.v1`, `telegram.suggestion.decided.v1`, `telegram.visit.closed.v1` (built) | documents (`storeFile`, `readStoredFile`, `documents.file.scanned.v1`), identity (`listStaff`, `actorOnBehalfOf`), register (`matchElevators`, `findElevatorByCode`, `resolveQrToken`), servicing (`listMyElevatorIds`; confirming: `recordIdlePeriod`, `confirmIdlePeriod`, `getOpenIdlePeriod`, `endIdlePeriod`, `recordSparePart`, `addServiceLogEntry` with source `telegram`; bot v2: `noteIdlePeriod`, `attachLogFiles`, `removeServiceLogEntry`), projects (`listProjects`, `getProject`, `recordFieldReport`), procurement (`createRequest`), notifications (bell), audit | 5 |
| **documents** | `documents`: `file`, `file_link`, `document_template` | `storeFile`, `getDownloadUrl`, `renderPdf`, `linkFile`, `purgeFiles` | `documents.file.stored.v1`, `documents.file.scanned.v1` (servable, M5 phase 6), `documents.file.purged.v1` | `billing.statement.approved.v1` (render) | 1 (files, QR label PDF), 2 (statement PDF) |
| **audit** | `audit`: `audit_log` | `recordAudit(tx, ctx, entry)`, `history(ctx, {entityType, entityId, also?}, db)`, `searchAudit(ctx, filters, db)` and `auditActors(ctx, db)` (Administration > Audit), `AUDIT_MODULES`; UI `ui/entity-history.tsx`, `ui/audit-screen.tsx` | none | none | 1 |
| **notifications** | `notifications`: `notification`, `notification_preference`, `delivery`, `client_template`, `client_message` (ADR-086) | CRM revision 2 PR H2 (ADR-086): `listClientTemplates`, `createClientTemplate`, `updateClientTemplate`, `queueClientMessage` (in the caller's transaction; billing `sendDebtorReminders`, sales `sendPaymentNotice` / `postponePaymentNotice`, projects `sendStageNotice` / `postponeStageNotice` call it with register `getClientReach`), `recordNoticePostponed`, `listClientMessages`, `listMessagesAbout`; M1: `requestAuthEmail` (in the caller's transaction), `deliver` (worker), `expireStaleDeliveries`, port `Mailer`; M2: built phase 9: `notifyPermissionHolders` (template fixes the permission and data, ADR-053), `listMyNotifications` (options `unreadOnly`, `before` cursor; returns `nextCursor`), `markNotificationsRead`; ADR-097: `describeNotice` (shared bell and Telegram text), `getMyNoticeSettings`, `saveMyNoticeSettings`, `getMyTelegramDelivery`, kinds `NOTICE_CATEGORIES` and `categoryOf`, emits `notifications.notice.created.v1`; ADR-119: `savePushDevice`, `syncPushDevice`, `listMyPushDevices`, `removePushDevice`, `sendTestPush`, `openMyNotice`, `forgetPushDevices` (for identity, in its transaction), worker `requestPush`, `sendPush`, `sweepPush`, port `PushGateway`, quiet-hour rules shared with telegram; M8 phase 3 (ADR-061): `requestDocumentEmail` (template fixes send and read permissions, owner module, data and related kinds; files checked and capped at 10 MB before queueing), `renderDocumentEmail`, `listDocumentDeliveries`; `deliver` attaches the files (read through documents' `readStoredFile`) and sets Reply-To; `Mailer` messages carry `replyTo` and `attachments`; Phase 5 (ADR-069): `requestAuthSms`, `renderAuthSms`, port `SmsSender` (adapter `integrations/smsmd`, fake), `getSmsSettings`, `saveSmsSettings`, `smsAvailable`, `openSmsCredentials`; `deliver` sends channel `sms` | emits `notifications.delivery.requested.v1` | its own `delivery.requested`; M2: most `*.v1` events per subscription table | 1 (auth emails), 2 |
| **reporting** | `reporting`: `refresh_run` and materialized views over the modules' `v_public_*` views (ADR-060) | `getStartFigures` (the start page's figures, each gated by its source permission; ADR-117), `homeAudience`, `mainFigures`, `requestRefresh` (audited, one a minute), worker `refreshReports` (job `reporting.refresh`) | `reporting.refresh_requested.v1` `{trigger}` | `billing.period.closed.v1`, `billing.period.reopened.v1`, `reporting.refresh_requested.v1` | 7 (receivables screen is billing's, M2) |
| **payroll** | `payroll`: `employee`, `base_salary`, `bonus_rate`, `payroll_month`, `installation_credit`, `payroll_line` (built M8 phase 5, migration `0051`, ADR-061); only `lift_app`, no `v_public_*` view | built M8 phase 6: `listEmployees`, `createEmployee`, `updateEmployee`, `archiveEmployee`, `setBaseSalary`, `listBonusRates`, `setBonusRate`, `listPayrollMonths`, `getPayrollMonth`, `generatePayroll`, `addPayrollLine`, `voidPayrollLine`, `listInstallationSuggestions`, `creditInstallation`, `removeCredit`, `approvePayroll`, `reopenPayroll`, `markPayrollPaid`, `exportPayrollXlsx`; all behind explicit-only `payroll.*` grants; reads `projects.listCompletedInstallations` | none | none | 8 |
| **mail** | `mail`: `mailbox`, `mailbox_secret`, `oauth_code`, `inbox_member`, `label`, `thread`, `thread_client`, `message`, `participant`, `attachment`, `message_location`, `thread_link`, `outgoing`, `signature_template`, `address_signature`, `signature` (unused), `public_domain` (built M9 phase 1, migrations `0062`, `0110`, `0111`, ADR-065); only `lift_app`, no `v_public_*` view | M9 phase 2: `startConnect`, `completeConnect` (OAuth callback), `disconnectMailbox`, `setMailboxPaused`, `listMyMailboxes`, `listSharedInboxes`, `addInboxMember`, `removeInboxMember`, worker `runConnect`, `runRevoke`, sweep `sweepExpiredOauthCodes`; M9 phase 1: ports `MailboxGateway` (adapter `src/integrations/gmail`, fake for demos and tests), `ImapGateway` (adapter `src/integrations/zoho`: IMAP by `imapflow`, SMTP by `nodemailer`, fake; [ADR-112](DECISIONS.md#adr-112)) and `ClientAddressBook` (register `matchClientsByAddress`), `StaffDirectory` (identity `getOwnEmail`), `gatewayErrorCode`. M9 phase 6: `requestAttachments`, `attachmentStatuses`, `attachmentDownload`, `copyAttachment` (Save to Files), `requestOutgoing`, `retryOutgoing`, `discardOutgoing`, `listOutgoing`, `listSignatures`, `listMySignatures`, `saveSignature`, `previewSignature`, upload policy `MAIL_ATTACHMENTS`; worker `runFetchAttachments`, `runSend`, `failStuckOutgoing`; port `StaffContacts` (identity `getOwnContact`, `listMailContacts`). M9 phase 5: `assignThread`, `closeThread`, `listThreadAssignees`, `linkThreadClient`, `unlinkThreadClient`, `linkCreatedItem`, `listThreadLinks`, `listItemThreads`; the idle report, purchase request and project task are created by their own modules and joined to the conversation in the app layer (`(app)/mail/_lib.ts`, `createFromMail`), so `mail` imports none of them | `mail.mailbox.authorized.v1`, `mail.mailbox.connected.v1`, `mail.mailbox.disconnected.v1` (phase 2); phase 6: `mail.attachments.requested.v1`, `mail.outgoing.requested.v1`; planned: `mail.thread.received.v1`, `mail.sync.failed` | none | 9 |
| **files** | `files`: `folder`, `folder_access`, `entry` (M9, migration `0067`, ADR-070), `link`, `link_event`, `link_attempt` (`0122`, ADR-111); only `lift_app` | `listFolder`, `createFolder`, `renameFolder`, `deleteFolder`, `addFiles`, `entryDownload`, `deleteEntry`, `listBin`, `restoreFolder`, `restoreEntry`, `purgeBin` (worker), `createLink`, `listLinks`, `closeLink`, `sweepLinks` (worker), for visitors `viewLink`, `openLink`, `downloadFromLink`, `listRights`, `setRight`, `removeRight`; upload policies `PRIVATE_FILES`, `SHARED_FILES`; pure `engine/access.ts` (`effectiveLevel`, `allows`) | none | none | 9 |
| **printing** ([ADR-072](DECISIONS.md#adr-072)) | `printing`: `printer`, `print_job` (migration `0070`); only `lift_app` | `listPrinters`, `addPrinter`, `addDemoPrinter`, `updatePrinter`, `rotatePrinterSecret`; `queuePrintJob(tx, ...)` (in the caller's transaction), `testPrint`, `getPrintJob`, `listPrintJobs`, `cancelPrintJob`; gateway side `authenticatePrinter`, `staleLogins`, `claimPrintJob`, `releasePrintJob`, `finishPrintJob`, `sweepPrintJobs`, `purgePrintPayloads`; pure `engine/status` (`~HQES`) and `engine/zpl-preview` (label pictures for the demo printer). Knows nothing about lifts: a job carries ZPL plus a source module and ref | `printing.job.done.v1` | none | QR printing |
| **tasks** ([ADR-076](DECISIONS.md#adr-076), [ADR-083](DECISIONS.md#adr-083)) | `tasks`: `task` (migration `0077`), `task_note`, `task_reminder` (`0082`), `meeting`, `meeting_participant`, `meeting_skip`, `reminder_sent`, `calendar_feed` (`0128`, ADR-099); only `lift_app` | `addTaskNote`, `listTaskNotes`, `describeTaskExtras`, `setTaskReminder`, `stopTaskReminder`, worker `sendDueReminders`; pure `compareTasks`, `isOverdue`, `nextReminderAt`; `createTask`, `updateTask`, `setTaskStatus`, `getTask`, `listTasks`, `listLinkedTasks`; bot side `createTelegramTask(tx, ...)`, `linkTelegramTasks(tx, ...)`; procurement side `assignPurchaseTask(tx, ...)`, `closePurchaseTasks(tx, ...)` (a request's Buyer, ADR-084); pure `titleFrom`; screens `ui/tasks-screen.tsx`, `ui/linked-tasks-card.tsx`. Calendar (ADR-099): meetings `createMeeting`, `updateMeeting`, `moveMeeting`, `cancelMeeting`, `answerMeeting`, `setMeetingReminders`, `findBusy`, `listCalendar`, `rescheduleTask`, worker `sendCalendarReminders`, calendar link `createCalendarLink`, `stopCalendarLink`, `readCalendarFeed`; pure `engine/calendar.ts` (occurrences, reminder times, Chisinau wall time) and `engine/ical.ts` (RFC 5545); bell templates `tasks.meeting.invited`, `.changed`, `.cancelled`, `.answered`, `.reminder`; Telegram answers them with `mt:` buttons (`telegram/service/meeting-press.ts`); screens `ui/calendar-screen.tsx`, `ui/meeting-drawer.tsx`, `ui/calendar-link-card.tsx`. Telegram calls it from `service/mentions.ts` (an @mention in a group) and `joinVisit` (the report's lift) | `tasks.task.notice.v1` (a task given to someone else, or a reminder ringing; the bot DMs it, ADR-089) | none | Tasks |
| **roster** ([ADR-081](DECISIONS.md#adr-081)) | `roster`: `entry` (migration `0080`); only `lift_app` | `getRosterWeek`, `canOpenRoster`, `assignVisit`, `assignCrew`, `cancelEntry`, `listMyDay` (the bot's `/myday`, ADR-089); worker `recordVisit`; port helper `hasCrew` (projects' `CrewPolicy`, wired in composition); pure `engine/roster.ts` (`shownStatus`, `weekStart`, `weekOf`, `covers`); screen `ui/roster-screen.tsx`. Calls identity `listTeamMembers`, register `describeElevators`, projects `getProject`, tasks `createRosterTask` / `closeRosterTasks` (tasks source `roster`) | none | `servicing.visit.recorded.v1` and `telegram.visit.reported.v1` (queue `roster.visit-recorded`) | CRM revision 2 |
| **help** ([ADR-100](DECISIONS.md#adr-100)) | `help`: `note` (migration `0104`, company notes); the articles are code: `articles/*.ts`, typed ro/ru/en blocks, some with on-screen guides ([ADR-105](DECISIONS.md#adr-105)) | `getHelpForPage`, `getHelpArticle`, `listHelpArticles`, `searchHelp`, `listHelpNotes` (all `help.read`, then the article's page permission); `saveHelpNote`, `archiveHelpNote` (`help.notes.manage`); pure `engine/notes.ts` (language fallback, `linkParts`); pure `engine/match.ts` (route patterns), `engine/search.ts` (words, diacritics folded); screens `ui/help-tabs.tsx` (the window / Help tabs, rendered by the app frame around every page), `ui/help-article.tsx`, `ui/company-notes.tsx` (Company Rules under the article); `backlog.ts` lists pages still without an article (empty since step 7) | none | none | News and Help |
| **news** ([ADR-100](DECISIONS.md#adr-100)) | `news`: `post`, `read` (migration `0103`); only `lift_app`. Version notes are code in `releases/` | `listNews`, `getNewsPost`, `getRelease`, `whatsNew`, `markNewsRead` (`news.read`); `listNewsPosts`, `saveNewsPost`, `archiveNewsPost` (`news.propose`); `declineNewsPost`, `countNewsProposals` (`news.publish`); worker `notifyNewsPublishers`; pure `engine/news.ts` (`mergeFeed`, `nextStatus`, `localText`, read keys); screens `ui/news-screen.tsx`, `ui/news-post-screen.tsx`, `ui/release-screen.tsx`, `ui/news-form.tsx`, `ui/news-list.tsx` (`NewsCard`), `ui/whats-new-dialog.tsx` | `news.post.proposed.v1` (a proposal, for the publishers) | none | News and Help |
| **suggestions** ([ADR-100](DECISIONS.md#adr-100)) | `suggestions`: `request`, `comment`, `vote`, `attachment` (migration `0102`); only `lift_app` | `submitSuggestion`, `listSuggestions`, `getSuggestion`, `supportSuggestion`, `commentSuggestion` (`suggestions.submit`); `countSuggestions`, `setSuggestionStatus` (`suggestions.manage`); worker `notifySuggestionManagers`; pure `engine/suggestions.ts` (statuses, `statusProblem`, `taskListText`); screens `ui/suggestions-screen.tsx`, `ui/suggestion-screen.tsx`, `ui/suggestion-form.tsx` | `suggestions.request.notice.v1` (a new request, or the author's reply, for the managers) | none | News and Help |
| **assistant** ([ADR-105](DECISIONS.md#adr-105)) | `assistant`: `question`, `audio`, `paid_call`, `settings`, `budget_notice` (migration `0112`); only `lift_app` | `askQuestion`, `askByVoice`, `getMyQuestion`, `getMyConversation`, `requestSpeech`, `getMySpeech`, `getAssistantGuide` (`assistant.use` and `help.read`); `getAssistantUse`, `saveAssistantBudget` (`assistant.manage`); worker `answerQuestion`, `speakAnswer`, `sweepAssistant`; `runPaidSearchCall` pays for procurement's part search from its own budget (ADR-108); pure `engine/` (prompt, cost, limits); panel `ui/assistant-panel.tsx`, page `ui/assistant-settings-screen.tsx`. Reads the help through `@/modules/help` only | `assistant.question.asked.v1`, `assistant.speech.requested.v1` | none | AI assistant |
| **secretary** ([ADR-123](DECISIONS.md#adr-123)) | `secretary`: `call`, `lookup`, `engine`, `settings`, `person`, `unanswered` (migrations `0133`, `0135`, `0136`); only `lift_app` | `requestCall`, `joinCall`, `getMyCall`, `hangUp`, `getMyFormat`, `saveMyFormat` (`secretary.call`); `getSecretaryOverview`, `saveSecretarySettings`, `savePersonFormat` (`secretary.manage`); worker `connectCall`, `checkLine`, `sweepSecretary`; voice service `getEngineIdentity`, `answerCall`, `answerTurn`, `finishCall`; `tools/` (25 read tools over other modules' public functions, as the caller); pure `engine/` (character, search by ear, words fit for speech, limits). Nobody imports it; it reads almost every module, never `payroll` | `secretary.call.requested.v1` | none | Voice secretary |
| **platform** (shared kernel, not a domain) | `platform`: `outbox`, `processed_event`, `idempotency_key`, `integration_credential` | `withTx`, `emit(tx, event)`, `money`, `dates`, `problem`, `logger`, `idempotent()` | n/a | n/a | 1 |

Extended accounting (M8: salary distribution, statements from sales contracts) is an extension of `billing` plus a new `payroll` module with its own schema and stricter permissions; corporate email inboxes are the `mail` module (M9, ADR-065); platform emails stay in `notifications`.

### 4.3 Dependency inversion example

```ts
// modules/servicing/ports.ts
export interface PeriodLockPolicy {
  /** true if the billing month containing `date` is closed. Edits after approval but before close are
   *  allowed; billing then marks the affected statement `inputs_stale` and a correction is needed. */
  isLocked(elevatorId: string, date: IsoDate, tx?: Tx): Promise<boolean>;
}
// composition/servicing.ts wires billing.isPeriodLocked into servicing at startup.
```

Built in M2 phase 1 for the register: `modules/register/ports.ts` `PeriodLock.isLockedFrom(tx, day)` (true when the month of `day` or any later month is closed); `src/composition` exports `periodLock = { isLockedFrom }` from billing. `setMonthlyFee` takes it in `deps` and fails closed without it; callers are the app action (`app/[locale]/(app)/register/contracts/[id]/actions.ts`), the import commit (worker) and `scripts/seed.ts`. Servicing's `PeriodLock` port (`modules/servicing/ports.ts`, phase 2) has the same shape and gets the same object. Company directory ([ADR-062](DECISIONS.md#adr-062)): `modules/register/ports.ts` `CompanyLookup` (`search(db, ctx, q, limit?)`, `byIdno(db, ctx, idno)`, `changesForIdnos(db, ctx, idnos)`, register-owned DTOs) lets the client screens use the state register without reading `companydir` tables; `src/composition` exports `companyLookup` over `searchCompanies`, `getCompanyByIdno` and `changesForIdnos` (each authorizes `companydir.read`), and `createFakeCompanyLookup` for tests. The register's functions take it in `deps` and fail closed without it; callers are the client pages and `app/[locale]/(app)/register/clients/actions.ts`. Since phase 2 the register's coverage changes take it too, and their actions moved next to the fee action.

### 4.4 Repository layout

```
lift.md/                                # repository root
  src/
    app/                                # Next.js App Router: UI and HTTP edges only
      [locale]/
        (auth)/ (app)/ ui-preview/      # route tree owned by FRONTEND-ARCHITECTURE.md section 2
      e/[token]                         # QR scan entry (outside [locale]): resolves the sticker token, redirects to m/elevators/[id]
      api/
        auth/[...all]/route.ts          # Better Auth handler
        v1/...                          # versioned JSON API (docs/API.md)
        telegram/webhook/route.ts       # M5 (built: /api/v1/telegram/webhook)
    proxy.ts                            # Next 16 request proxy: locale, auth redirect, request id, rate limit
    modules/
      identity/   { index.ts, actions.ts, permissions.ts, service/, queries/, db/schema.ts, events.ts, ui/ }
      register/   { ..., import/ }
      servicing/  { ..., ports.ts }
      billing/    { ..., engine/ (pure), efactura/mapper.ts (domain -> XML DTO), ports.ts }
      bank/ projects/ procurement/ sales/ telegram-intake/ documents/ audit/ notifications/ reporting/
    platform/     { one folder per concern, each with index.ts: action/, actor/, backup/ (Phase 5: sealed streams, retention, mirror plan, `runBackup` over a `BlobStore` port; S3 adapter `src/integrations/s3/blob-store.ts`, wired in `src/composition/backup.ts`, run by `scripts/backup.ts`), clock/, crypto/, dates/, db/ (pool, tx, platform schema), env/, health/, idempotency/, ids/ (uuid v7), json/ (JsonValue: what may be stored in jsonb), logger/, money/, outbox/, pagination/, phone/ (`toE164`: local Moldovan numbers to +373, [ADR-069](DECISIONS.md#adr-069)), prefs/, problem/, jobs/ (pg-boss install, queues, job ids), http/ (nonce CSP, `safeNextPath`; route helpers join with the first `/api/v1` handler) }
    integrations/ { efactura/, bankfeed/file/, bankfeed/berlin-group/, gotenberg/, s3/, smtp/, telegram/, stt/, llm/, clamav/, msign/, onec/ }
    composition/  { index.ts (wires ports to adapters by env) }
    worker/       { main.ts, queues.ts, subscriptions.ts, schedules.ts, handlers/ }
    ui/           { primitives/, layout/, data/, forms/, patterns/, charts/, theme/, brand/ }   # shared UI (UI-COMPONENTS.md)
    dev/preview/  # dev-only: /ui-preview sections, mock data (never imported by production code)
  messages/ro.json, ru.json, en.json
  drizzle/        # generated + hand-written SQL migrations, ordered
  tests/          { golden/billing/*.json, integration/, e2e/, fixtures/, factories/ }
  docker/         { Dockerfile, compose.yml, compose.prod.yml, Caddyfile, pgbackrest.conf }
  docs/           { ARCHITECTURE.md, DATABASE.md, API.md, SECURITY.md, DESIGN-SYSTEM.md, UI-COMPONENTS.md, FRONTEND-ARCHITECTURE.md, DEPLOYMENT.md, TESTING.md, DECISIONS.md, ROADMAP.md, PROGRESS.md }
  .claude/        { prds/, plans/, rules/ }   # ECC working files: requirements, milestone plans, path-scoped rules
  CLAUDE.md  README.md
  .github/workflows/{ci.yml, deploy.yml}
```

---

### 4.5 Shared components (reuse before writing new)

Anything used by two or more modules lives in a shared layer, never copied into a module.

| Layer | Path | Contents | May import |
|---|---|---|---|
| Platform kernel | `src/platform/` | `withTx`, `emit` (outbox), `ActorContext` + `can`/`authorize`, `money` (bani, `roundDiv`), `dates` (Europe/Chisinau, `daterange`), `problem` (RFC 9457), `idempotent()`, `logger`, `crypto` (AES-GCM), `env` (Zod-validated) | nothing from `modules/` |
| UI kit | `src/ui/` | Components registered in [UI-COMPONENTS.md](UI-COMPONENTS.md); layers in [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#1-layers) (`DataTable`, `MoneyInput`, `MoneyText`, `DateRangePicker`, `StatusBadge`, `PermissionGate`, `FileUploader`, `PageHeader`, ...) | per [FRONTEND-ARCHITECTURE.md](FRONTEND-ARCHITECTURE.md#1-layers); no module code, no data fetching |
| Action runner | `src/platform/action.ts` | `runAction(raw, schema, fn)`: session to `ActorContext`, Zod parse, problem mapping, `revalidatePath` | platform |
| Route helpers | `src/platform/http.ts` | `route(handler)`: auth, `Idempotency-Key`, problem+json, keyset `Page<T>` encode/decode | platform |
| Integration adapters | `src/integrations/` | Implementations of module ports (section 3.7) | `platform/`, the port's types |
| Composition root | `src/composition/` | Wires adapters to ports by environment | everything |
| Test kit | `tests/fixtures/`, `tests/factories/` | Seeded actors per role, entity factories, fake adapters | anything |

A module's own UI (forms, pages specific to it) lives in `modules/<m>/ui/` and composes `src/ui/` components. If a second module needs a module component, it moves to `src/ui/` in the same change.

### 4.6 Where to find things

| Need | Go to | Verify with |
|---|---|---|
| Change how a statement is computed | `src/modules/billing/engine/`, section 5 | `tests/golden/billing/` |
| Add a permission | `modules/<m>/permissions.ts`, [SECURITY.md](SECURITY.md) section 2 | permission coverage test |
| Add a table or column | `modules/<m>/db/schema.ts` + `drizzle/`, [DATABASE.md](DATABASE.md) | migration check in CI |
| Add an endpoint | `src/app/api/v1/`, [API.md](API.md) | route tests |
| Add an external integration | port in `modules/<m>/ports.ts`, adapter in `src/integrations/`, sections 3.7 (ports) and 7 (contracts) | fake + contract test |
| Add a UI component | `src/ui/`, [UI-COMPONENTS.md](UI-COMPONENTS.md) (check it and `/ui-preview` first) | component test, `/ui-preview` section |
| Change a colour, size or font | `src/ui/theme/tokens.css`, [DESIGN-SYSTEM.md](DESIGN-SYSTEM.md#2-tokens) | visual baselines |
| Change deployment or environment variables | `docker/`, `.github/workflows/`, `.env.example`, [DEPLOYMENT.md](DEPLOYMENT.md) | CI image build |

---

## 5. Billing engine

### 5.1 Contract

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

Built in M2 phase 5 (`src/modules/billing/engine`, the code is the exact contract): lines also carry `sourceType`/`sourceId`, `buildingId`, the VAT rule (null with `NO_VAT_RULE`) and a `calculation` breakdown; units not covered in the month get no line. `buildInvoice(period, statements)` makes the client's e-Factura invoice (ADR-049): fee lines with the same unit price and VAT rule become one line with a quantity (description "Deservirea tehnică a ascensoarelor, MM.YYYY"), parts keep a line each, 0-lei lines are left off, and every amount is a sum of statement lines, so the invoice total equals the statements' total. Days are counted as civil day numbers with no `Date`; the inputs hash is sha256 of canonical JSON (keys sorted, arrays of rows sorted by `id`/`contractUnitId`).

The service layer (`billing.generatePeriod`) loads inputs through `register.getBillableUnits(month)` and `servicing.getBillingInputs(month, elevatorIds)`, groups by contract, calls `computeStatement` once per contract, and persists results. The engine throws only on programmer errors; missing VAT rules become a blocking warning that prevents approval. Rules for parts and manual lines are passed only to statements that have such lines, so a new one leaves the other statements' inputs hash alone ([ADR-122](DECISIONS.md#adr-122)).

### 5.2 Per service-fee line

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
8. **By quarter ([ADR-113](DECISIONS.md#adr-113)).** For a contract billed by quarter the statement of March, June, September or December covers three months: each month's net is computed by steps 1 to 5, the nets are added per elevator, and VAT is taken once on the sum. `calculation.months` keeps each month's days, stops and net. In the quarter's first two months the contract is not due.
9. **Edits with approval ([ADR-114](DECISIONS.md#adr-114)).** Accounting's edits of a draft are stored apart and never touch the engine's output. On approval billing calls the register and servicing services for each edit, in a fixed order, and generates the statement again; the preview runs the same code in a savepoint that is rolled back. Lock order everywhere: the billing period key first, then the contract row.

`round` is **half away from zero to the nearest ban**, implemented with `bigint`: `roundDiv(a, b) = (2a + b) / (2b)` for non-negative `a`, `b` (integer division). No floating point.

### 5.3 Spare-part lines

`net = roundDiv(quantity_milli * unitPriceBani, 1000)` where `quantity_milli` is the quantity scaled by 1000 (numeric(12,3) parsed exactly from string). One line per part charge, dated in the month of `installed_on`.

### 5.4 VAT per line

1. Find the single `vat_rule` with matching `buildingType`, `lineKind` and `effective` containing the **last day of the billing month** (the tax point convention; confirm with the accountant).
2. `vat = roundDiv(net * rateBp, 10000)`; exempt and zero treatments yield `vat = 0` and carry their treatment code to the XML.
3. `total = net + vat` per line. Statement totals are sums of line values; totals are never re-rounded. If SFS validation turns out to compute VAT on per-rate subtotals instead, the engine gets a new `engineVersion` with group rounding, and old versions remain reproducible with their own engine version.

### 5.5 Worked example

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

### 5.6 Month close and regeneration

Process for month `M` (target: one working day). **Approval transaction**, in order and covered by an integration test: lock the `statement` row; recompute `inputs_hash` and refuse if it changed; mark any previous live version `superseded`; take the number from `doc_sequence`; mark the new version `approved` with issue and due dates; update `statement.live_version_id`, `total_bani` and dates; write audit and outbox rows. A unique violation on `one_live_per_statement` maps to `409 conflict`.


1. **Servicing cut-off** (default: 2nd working day of `M+1`): Head of Servicing resolves all `reported` idle periods in `M` (confirm or reject) and approves parts. The billing screen shows a blocking checklist: unconfirmed idle periods, open-ended periods, units without fee, elevators without contract.
2. **Generate**: `billing.generate-period` creates or replaces the draft version for every active contract. Idempotent: if a draft exists and its `inputs_hash` is unchanged, it is left untouched. Period status becomes `review`.
3. **Review**: table with diff against month `M-1` per statement (total delta, idle days, parts), filters for warnings.
4. **Approve** (bulk): assigns gapless numbers, issue date (default last day of `M`; configurable), due date = issue date + `payment_terms_days`, freezes snapshot, emits events (PDF render).
5. **Upload to e-Factura** (bulk) and **sign** in e-Factura UI; status sync job moves versions to `signed`/`delivered`.
6. **Close**: allowed when every statement is `uploaded`, `exported` (manual e-Factura upload through the XLSX/XML fallback, marked by the accountant), `signed`, `delivered` or `cancelled`. After close, servicing edits dated in `M` are refused.

Regeneration rules:

- Drafts: regenerated freely; replaced in one transaction (delete draft lines, insert new).
- Approved or later: never recomputed. When a servicing or register event touches inputs of a locked statement, billing recomputes the hash in the background and sets `statement.inputs_stale = true` with a notification to accounting.
- Corrections: `billing.createCorrection(statementId, reason)` requires `billing.statement.correct`, reopens the period if closed (requires `billing.period.reopen`), generates version `n+1` as draft with `corrects_version_id`. On approval the previous live version becomes `superseded`. If the previous version was already in e-Factura, the new version is submitted as a correction according to the SFS correction procedure (exact mechanism to be verified; see [DECISIONS.md](DECISIONS.md#open-decisions), OQ-04).
- A fee line's amount can be set by hand on a draft, for one month (an engine input) or from that month on (the contract's fee); drafts can be deleted with a reason ([ADR-104](DECISIONS.md#adr-104)).
- Manual lines (`kind = 'manual'`) are allowed only with `billing.statement.manual_line` and always require a reason; they are counted in the "statements needing manual correction" success metric.

### 5.7 Tests for the engine

Golden, property and reproducibility tests for the engine are specified in [TESTING.md](TESTING.md) section 3. The accountant signs off the golden set before M2 ships.

---

## 6. Elevator QR codes (MVP)

Added at Max's request on 2026-12-11; the details below were approved by Max on 2026-12-11 ([ADR-018](DECISIONS.md#adr-018)). Items still marked *(guess)* need Max's confirmation.

**What the sticker holds.** A URL `https://qr.lift.md/e/{token}` ([ADR-037](DECISIONS.md#adr-037); the host is the `QR_BASE_URL` setting), where `token` is 16 base32 characters (80 random bits) from `register.elevator_qr_tag`. The token is not the elevator's id or internal code, so stickers can't be guessed or enumerated, and a damaged or copied sticker is replaced by rotating the tag without touching the elevator record. The sticker also prints the elevator ID (`L10001`, [ADR-102](DECISIONS.md#adr-102)), the address and lift.md's service phone number in plain text, so it is useful even without a scan. Stickers are weatherproof labels placed in the cabin or machine room.

**Scan flow.**

```mermaid
sequenceDiagram
  participant P as Phone camera / browser
  participant A as app (Next.js)
  participant DB as Postgres
  participant S as Object storage (S3)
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

**Milestones.** M1: sticker issuing and printing, `/e/{token}`, scan log, and a mobile elevator page with register data (building, contract, status). M2: history, visits, uploads, "stopped" / "back in service" and part requests from the page.

**Who can scan.** Only staff with a platform account. An unauthenticated scan lands on the login page, which shows lift.md's phone number and nothing about the elevator (clients and building managers get no view in the MVP; a read-only client view would be a later, separately authorized feature). Field technicians and installers become platform users with the `technician` or `installation` role from M1 (login identifier and headcount: OQ-25). Session lengths per role are defined in [SECURITY.md](SECURITY.md) section 1.

**What the elevator page offers** (each control shown only if `can()` allows it; opening the page needs `register.read`, the history needs `servicing.read`):

| Action | Permission | Effect |
|---|---|---|
| View status, building, contract (M1); open idle period and history (M2) | `register.read`; history `servicing.read` | read only; fees and amounts only with `billing.read` or `register.fee.write` |
| Add a visit, repair, inspection or note with photos, videos, PDFs (M2) | `servicing.log.write` | `service_log_entry` + files |
| Report "stopped" / "back in service" (M2) | `servicing.idle.write` | opens or ends an idle period as `reported`; the Head of Servicing still confirms before it affects billing |
| Request or record a spare part (M2) | `servicing.parts.write` | `spare_part_charge` as `requested`, price optional; approval unchanged |

Nothing recorded from a scan goes into a statement without the existing confirmation steps, so a mistaken tap can't change a bill.

**Uploads (M2).** Sent from the browser straight to object storage with a presigned PUT ([ADR-022](DECISIONS.md#adr-022)), so large videos never pass through the app; accepted types and size limits are in [SECURITY.md](SECURITY.md) section 7. On `complete`, the app checks size and SHA-256 against what was declared and sniffs magic bytes, setting `upload_status`; a file is downloadable once verified, and from M5 also once ClamAV reports it clean ([ADR-023](DECISIONS.md#adr-023)). HEIC is converted to JPEG and videos get a poster image in the worker. Object keys are `servicing/{yyyy}/{mm}/{uuid}`; downloads go through `/api/v1/files/{id}` like every other file. The mobile form keeps unsent files in IndexedDB and retries when signal returns; full offline mode is out of scope *(guess)*.

**Issuing stickers.** `issueQrTags` creates tags for every elevator covered by an active servicing contract that has no live tag (about 600 at go-live), and a tag is issued automatically when an elevator is created. The printed URL can never change, so the production domain (OQ-21) must be fixed before the first print. `/api/v1/qr-labels.pdf` renders A4 label sheets (24 per page) through Gotenberg, called directly by the app because it is a synchronous download, with the `qrcode` npm package (error correction level M), and sets `printed_at`. `rotateQrTag` revokes the live tag with a reason and issues a new one.

**Printing on the office Zebra ([ADR-072](DECISIONS.md#adr-072)).** `/api/v1/qr-labels.zpl` returns the same selection as ZPL for a 70 x 32 mm roll label (`register/engine/zpl.ts`, `LABEL_ROLL`), for printing from a PC; it marks tags printed like the PDF. "Send to QR Printer" (`printQrLabels`) queues the ZPL as one `printing` job in the caller's transaction; tags are marked printed only when the job is `done` (`register.qr.mark-printed`). Administration, Settings, Printers adds printers and the demo printer.

**Relation to Telegram (M5).** Telegram stays the channel for chat and voice notes. A message that mentions an elevator gets a link to its QR page in the suggestion, and media confirmed from Telegram lands in the same `service_log_entry` history with `source = 'telegram'`.

---

## 7. Integration contracts

### 7.1 e-Factura adapter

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

**As built (M2 phase 10, [ADR-054](DECISIONS.md#adr-054)):** the port is `EFacturaGateway { post(xml, requestId); findByExternalIds(ids); getStatuses(refs) }` in `modules/billing/efactura/gateway.ts`, with adapters `integrations/efactura/soap.ts` (own WS-Security SOAP client on `fast-xml-parser`, no `node-soap`) and `integrations/efactura/fake.ts`, chosen by `EFACTURA_GATEWAY` in the composition root. Submissions are per invoice version; the XML is validated in tests (not at run time) against our stand-in `invoice.xsd`; the attachment variant and `getTaxpayerInfo` are not built. The protocol below is the design; the built one adds claim fencing and a 30-minute post grace (ADR-054).

Reliability protocol for `efactura.post`:

1. Lock the submission row (`FOR UPDATE`), set `in_flight`, increment `attempts`, commit.
2. Build XML with `billing/efactura/mapper.ts`, validate against the SFS XSD locally (`xmllint` in the worker image); invalid XML is `failed_permanent` with no network call. Store request XML as a file.
3. Call `postDrafts`. On `created`: store ids, `state = draft_created`, version -> `uploaded`. On `rejected`: `state = rejected`, notify accounting. On timeout or `transient`: `state = unknown`.
4. Before any retry of an `unknown` submission, call `findBySupplierReference`; if found, record it as created. Only if not found, retry the post. This is what prevents duplicate fiscal invoices.
5. Batches of 20 with concurrency 1, because the SFS service is fragile and rate limits are undocumented.

### 7.2 BankFeed port (M3)

```ts
// modules/bank/ports.ts
// As built (M3 phase 1, ADR-057, see src/modules/bank/ports.ts): files are read by a
// StatementFileParser (FinComBank XML export first; 1c_exchange and mt940 reserved);
// the transaction also carries the bank's line id, document number and counterparty BIC.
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

Matching (in `bank`, feed-agnostic, operating only on `bank.bank_transaction` rows; pure engine `modules/bank/engine/match.ts`, version `bank-match-2` since ADR-115, built M3 phase 3, ADR-057):

References come from the purpose (`engine/references.ts`): e-Factura numbers (`EBO478701672`, `Nr.EBO 472403310`, kept as `SERIA:digits`), our statement numbers (`SW-YYYY-NNNNN`), contract numbers and "f/n". The service passes the open statements those references name, and the clients the payer's IBAN (`register.client_bank_account`), IDNO or a quoted contract point at.

1. **R1, automatic:** every quoted invoice or statement belongs to one client, together they owe exactly the amount, and the payer is not a different known client (an unknown payer, such as a building's administrator, is fine). Creates the billing payment and its allocations.
2. **R2, suggested:** something is quoted but R1 does not hold (another amount, two clients, or a different known payer): per quoted client, its quoted statements first, then the others of their invoices, then its oldest.
3. **R3, suggested:** the payer is known by IBAN, IDNO or contract: the amount pays one open statement, the open statements of one invoice, or the oldest ones exactly, otherwise it is suggested as the client's credit. IBAN and IDNO naming different clients give a suggestion for each.
4. **Debits:** `engine/expense-rules.ts` suggests a category from counterparty rules (IBAN, then IDNO, then a word of the purpose).
5. **R4:** everything else waits in the unmatched queue. Only R1 applies itself; every decision is audited.

Service (built M3 phase 6, `bank/service/matching.ts`): `runMatching` (the job), `confirmSuggestion`, `rejectSuggestion`, `matchManually`, `assignCategory` (optionally remembering the counterparty as an expense rule), `reverseMatch`. A client decision goes through billing's `recordBankPayment` (source `bank_feed`, idempotent per bank line) inside the bank's transaction; reversing it calls `voidBankPayment`. Billing's own `voidPayment` refuses a bank payment (`bank_payment`), so the bank line and its payment never disagree. Payers come from register `findClientsByPayer` (IBAN, IDNO, contract number); statements from billing `findStatementsForMatching` (quoted by number or by the e-Factura number of an invoice covering the live version, and the open ones of known payers).

---

## 8. Scalability and performance

### 8.1 Realistic load

| Dimension | Number | Notes |
|---|---|---|
| Users | 7 to 20 office users plus 10 to 30 field staff from M1, < 15 concurrent | headcount to confirm (OQ-25) |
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

### 8.2 Performance targets

- p95 page server render < 500 ms; table pages < 300 ms server time.
- Month generation for 214 contracts < 30 s end to end (engine itself < 1 s; loading inputs in 3 set-based queries, not N+1).
- PDF render 214 statements < 3 minutes (Gotenberg concurrency 4).
- e-Factura upload of 214 drafts < 15 minutes, bounded by SFS.

### 8.3 What scales how

| Component | Strategy | Trigger to change |
|---|---|---|
| app | single container, Node handles this load trivially | add a second app instance behind Caddy only if CPU > 70% sustained (then move rate limiter to Postgres) |
| worker | separate container from day one (same image, `node dist/worker.js`); per-queue concurrency limits | split STT/media queues into a second worker container at M5 if they starve billing jobs |
| Postgres | one instance, tuned (`shared_buffers` 25% RAM, `work_mem` 16 MB) | read replica not foreseen; reporting via materialized views |
| Object storage | S3-compatible storage (self-hosted on a dedicated volume or managed, chosen in Phase 5) | when media > 70% of volume or > 500 GB, move buckets to a managed S3-compatible service such as R2 (config change only) and add lifecycle rules (videos to cold tier after 12 months) |
| Telegram | cloud Bot API (20 MB file limit) | add local `telegram-bot-api` server when videos > 20 MB are routinely sent (likely at M5 start) |
| PDF | Gotenberg container, 1 GB RAM limit | none expected |
| Splitting services | none planned | only an external integration with very different availability needs (for example a public client portal, out of scope) would justify a split |

### 8.4 Indexes and queries

Indexes in [DATABASE.md](DATABASE.md) cover: register search (trigram on names and addresses), billing inputs per month (GiST on `daterange`, partial indexes on active records), receivables (partial on unpaid with due date), audit lookups per entity, outbox relay (partial on unpublished). Every list endpoint uses keyset pagination on `(sort_key, id)`. Query plans for the month generation and receivables queries are checked in CI with `EXPLAIN` snapshots against a seeded dataset of 3x current volume.

### 8.5 Caching stance

No Redis and no cross-request data caching for business data: correctness beats milliseconds at this scale. Pages that show money or statuses are dynamic. `'use cache'` with tag invalidation is used only for reference data (VAT rules, permission catalog, translations, role list). Static assets cached by Caddy with immutable hashes. The service worker (`public/sw.js`, [ADR-119](DECISIONS.md#adr-119)) only shows push notifications: it caches nothing, so no stale page or figure is ever shown.

---

## 9. Deployment

Moved to [DEPLOYMENT.md](DEPLOYMENT.md): environments, Compose services, configuration and secrets, health checks, logging, backups, CI/CD, rollback, monitoring and the Phase 5 hosting selection. In short: one image runs as `app`, `worker` and `migrate` next to Postgres, MinIO and Gotenberg under Docker Compose on a provider-neutral Linux VPS; nothing is hosted until Phase 5 ([ADR-028](DECISIONS.md#adr-028)).

---

## 10. Open architectural questions

Tracked in one place: [DECISIONS.md, open decisions](DECISIONS.md#open-decisions). The ones that block implementation are also listed as blockers in [PROGRESS.md](PROGRESS.md).
