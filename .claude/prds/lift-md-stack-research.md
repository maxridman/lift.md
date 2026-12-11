# lift.md Platform: Stack and Tools Research

*Companion to [lift-md-operations-platform.prd.md](lift-md-operations-platform.prd.md). Research only, no code. Checked 2026-12-11.*

**Decision (Max, 2026-12-11): TypeScript stack (Next.js + Postgres) chosen.**

## TL;DR

1. **Build a custom app, don't adopt an ERP.** Odoo and ERPNext cover parts of the domain, but neither has a Moldovan e-Factura or VAT localization, and the lift.md core (elevator register, idle-period billing, kanban across departments, Telegram intake) would be custom modules either way. A focused web app is smaller than an ERP customization project for 7 users.
2. **Recommended stack:** TypeScript modular monolith. Next.js 16 + PostgreSQL + Drizzle ORM + Better Auth + shadcn/ui, background jobs in pg-boss, Telegram bot in grammY, one Docker Compose deployment.
3. **Biggest finding:** e-Factura (SFS) has a **SOAP API** that accepts invoice XML. The platform can push all 214 monthly invoices as drafts, and the accountant only signs them in the e-Factura web interface. This removes most of the 3-day re-typing, without moving invoicing out of e-Factura (consistent with Max's decision). B2B e-invoicing has been **mandatory since 1 Oct 2026**, so this channel is stable and required anyway.
4. **MSign is not needed for the MVP.** Signing stays in e-Factura's own UI. MSign integration is SOAP with STISC certificates and IP whitelisting via the e-Government Agency; eligibility for private companies is unconfirmed.
5. **FinComBank has a PSD2 (Berlin Group) API, but for licensed third parties and retail accounts.** It is published through Salt Edge Priora (`fincombank_retail`, live since Sept 2025) and offers accounts, balances, transactions and payments. Calling it requires a TPP signing certificate and authorisation under BNM's Open Banking rules, which lift.md as a company most likely doesn't have, and no business-account variant is listed. Plan: start with statement file import, and in parallel ask FinComBank / Salt Edge whether business accounts are covered and whether a licensed aggregator can connect lift.md's own account.
6. **Speech-to-text:** start with ElevenLabs Scribe (best measured accuracy on Russian voice memos; supports Romanian), keep the provider behind an interface, and test with real technician voice notes before committing.

## 1. Need analysis

| Capability | Milestone | Shape of the problem |
|---|---|---|
| Users, roles, per-function permissions | 1 | ~7–20 internal users, admin toggles functions per user |
| Register: firms → buildings (residential/commercial) → elevators, contracts, fees | 1 | Relational CRUD, ~200 firms, ~600 units, data import |
| Idle periods, spare parts, monthly statements of works, VAT rules | 2 | Domain logic + PDF/XLSX documents, 214 per month |
| e-Factura draft upload | 2 | SOAP client, XML per SFS XSD |
| Bank payment matching | 3 | File import + matching rules |
| Project kanban with cross-department tasks | 4, 6 | Board UI, task assignment, history/audit log |
| Telegram group bot, RO/RU voice, media to elevator/project | 5 | Webhook, file storage, STT jobs, human confirmation |
| Management overview | 7 | Read-only dashboards over the same DB |
| UI in Romanian and Russian | all | i18n |

## 2. Adopt vs build: existing platforms

| Option | Fit | Problems for lift.md | Verdict |
|---|---|---|---|
| **Odoo** (Community / Enterprise) | Strong accounting, CRM, project kanban, helpdesk. Field Service and many useful apps are Enterprise-only (paid per user). | No Moldovan fiscal localization or e-Factura connector found (only Romania's RO e-Factura modules exist, a different system). Idle-period billing, elevator register and Telegram intake all need custom Python modules. Major version upgrades regularly break custom modules. | Not recommended: heavy to customize, licence cost, and still needs the hard parts built. |
| **ERPNext / Frappe** (GPL, free) | Has Maintenance Schedule/Visit, Asset, Subscription billing, Projects, RU translation. Frappe gives CRUD + permissions quickly. | No Moldova localization. Its accounting would duplicate 1C/e-Factura rather than replace them (PRD says don't replace bookkeeping). Generic UI; kanban and Telegram flows still custom. Smaller local talent pool. | Credible if Max wants lots of generic ERP for free. Second choice. |
| **1C extension** | Accounting likely already in 1C; local 1C configurations have e-Factura modules. | Not a web platform for 8 departments; Telegram/kanban awkward; vendor lock-in. | Integrate later (open question), don't build on it. |
| **SaaS field-service tools** (Jobber, ServiceTitan, FieldPulse…) | Good for technician dispatch. | US-centric billing, no e-Factura, no RO/RU, no project/procurement workflow. | No. |
| **Custom build** | Exactly the PRD scope, staged by milestone. | You own maintenance; must build auth, audit, documents. Mitigated by mature libraries (below). | **Recommended.** |

## 3. Recommended stack (custom build)

Versions checked on npm 2026-12-11.

| Layer | Choice | Why | Alternatives considered |
|---|---|---|---|
| Language | TypeScript end to end | One language for UI, API, bot, jobs; huge library pool; strong AI-assisted development | Python/Django (see §6) |
| Web framework | **Next.js 16** (App Router, server actions) | Mature; fast back-office screens; works as a mobile webview | React Router 7, SvelteKit |
| UI kit | **shadcn/ui** + Tailwind + **TanStack Table v9** | Data-dense tables (statements, registers) with sort/filter; components you own | Mantine; Refine (`@refinedev/core` 5) for admin scaffolding, but adds an abstraction layer |
| Database | **PostgreSQL 17** | Relational data, JSONB, full-text search, also hosts the job queue | — |
| ORM / migrations | **Drizzle ORM** (0.45) | SQL-first, typed, light; good for reporting queries | Prisma (heavier, also fine) |
| Validation | **Zod 4** | Shared schemas for forms, API, imports | Valibot |
| Auth + RBAC | **Better Auth** (1.7) with admin + access-control plugins | Self-hosted, Postgres-backed, roles and fine-grained permission statements; matches "admin assigns per-user function access" | Auth.js (weaker RBAC), Keycloak (overkill for 7 users), Clerk (SaaS, data abroad) |
| Permission model | Roles = departments, plus per-user overrides, checked in one `can(user, action, resource)` helper | Matches PRD | CASL if rules get complex |
| Background jobs | **pg-boss** (12.x) | Queues in Postgres, no Redis: e-Factura uploads, STT, imports, monthly generation | BullMQ + Redis |
| Kanban | **@dnd-kit** (`@dnd-kit/react`) + own board component | Full control of columns per project stage | Ready-made kanban packages are thin and poorly maintained |
| Documents (PDF) | **@react-pdf/renderer** for statements of works, or HTML templates rendered by **Gotenberg** (Chromium container) | Both handle Romanian diacritics and Cyrillic with embedded fonts (e.g. Noto Sans). Gotenberg makes it easy to reproduce accountants' existing layouts in HTML/CSS. | Typst (excellent output, extra template language) |
| Spreadsheets | **ExcelJS** for XLSX import/export | Register import, bank files, accountant exports | SheetJS |
| i18n | **next-intl** (4.x), locales `ro`, `ru` | Standard for App Router | — |
| Telegram | **grammY** (1.48) via webhook into the same app | TypeScript-first, maintained, conversation/menu plugins | Telegraf (older) |
| Large Telegram files | Self-hosted **telegram-bot-api** server once videos exceed 20 MB | The cloud Bot API only lets bots download files up to 20 MB; the local server raises that to 2 GB | — |
| File storage | S3-compatible (MinIO self-hosted, or R2/Backblaze) | Photos, videos, PDFs, attachments | Local disk |
| Speech-to-text | **ElevenLabs Scribe** first, behind a `Transcriber` interface; bake-off vs Whisper large-v3 (Groq or self-hosted) and Deepgram on 30–50 real voice notes | Independent RU voice-memo benchmark: Scribe (experimental) 11.5% WER, Whisper-v3-turbo 17.9%, Deepgram Nova-3 21–24%. No trustworthy public Romanian benchmark found, so test with lift.md's own audio. | Self-hosted Whisper (data stays local, needs GPU) |
| Structuring transcripts | LLM step (Claude) to extract address/elevator, fault, part needed → suggested record for a human to confirm | Turns "lift at Dacia 23 stopped, need a contactor" into an idle-period + procurement-task draft | — |
| SOAP clients | **node-soap** for e-Factura (and MSign later) | Both government services are WSDL/SOAP | Hand-written XML over fetch |
| Hosting | One VPS (Hetzner/DigitalOcean, or a Moldovan DC if data residency matters), Docker Compose: app, Postgres, MinIO, Gotenberg, bot-api; nightly off-site backups | Cheapest, simple ops for ~7 users | Managed PaaS (Vercel + Neon) if nobody will run a server |
| Observability | Sentry + uptime ping | Minimal | — |

## 4. Architecture patterns

- **Modular monolith**: one deployable app, modules per bounded context: `identity`, `register` (firms, buildings, elevators, contracts), `servicing` (idle periods, parts requests), `billing` (statements, e-Factura, payments), `projects` (boards, tasks), `procurement`, `sales`, `telegram-intake`. Modules call each other's service functions, not each other's tables. Microservices would be pure overhead at this size.
- **One shared register as source of truth.** Every module references `client_id` / `building_id` / `elevator_id`. VAT treatment derives from building type and is stored as data owned by accounting (PRD risk mitigation).
- **Billing as a pure function + snapshot.** `generateStatement(contract, month, idlePeriods, parts, vatRules)` is deterministic and unit-tested. Results are saved as immutable snapshots with a status (`draft → approved → sent to e-Factura → signed → paid`); corrections create a new version, never an in-place edit.
- **Audit log on every write** (who, when, before/after). Needed for billing disputes and for task history.
- **Integration adapters** (ports and adapters) for e-Factura, bank import, STT and MSign, each with a fake for tests and a file-based fallback. These APIs are fragile (SFS rotated every API account on 30 Oct 2026).
- **Outbox + job queue** for anything external (upload invoices, transcribe audio, fetch Telegram files), with retries and idempotency keys so a timeout never creates a duplicate fiscal invoice.
- **Human in the loop for Telegram.** The bot proposes; a dispatcher confirms the elevator match and resulting record. Never bill automatically from a transcript.
- **Mobile = responsive web** (installable PWA), no native app, per Max.

## 5. Moldovan integrations: what is known

### e-Factura (SFS, efactura.sfs.md)
- **API exists: SOAP/WSDL over HTTPS** (`basicHttpBinding`), authenticated with a dedicated **API user** (username/password) that the company's Manager/Administrator creates in e-Factura settings.
- Documented **semi-automated** mode: invoices are posted via API **unsigned**, then **signed in the e-Factura web interface** by an authorised person. SFS also publishes a "fully automated" integration guide (system-side signing); its details could not be read here and need checking.
- 15 operations, including `PostInvoices` (XML validated against an SFS XSD; status 0 = unsigned), `PostInvoicesWithAttachment` (PDF up to 10 MB, so the statement of works can ride along), `CheckInvoicesStatus`, `GetAcceptedInvoices`, `GetRejectedInvoices`, `SearchInvoices`, `GetTaxpayersInfo` (lookup by IDNO).
- **SFS deactivated all old API accounts on 30 Oct 2026**; the Administrator must create new ones. Expect further changes; keep the adapter isolated.
- **B2B e-invoicing mandatory from 1 Oct 2026** (VATupdate, Sovos).
- Open-source reference: `navicom-solutions/efactura-gateway` wraps the SOAP API as REST + MCP. AGPL-3.0 and very young (1 star): use it as a reference for XML and flows, don't depend on it.
- **Impact on PRD:** "e-invoices stay in fisc.md / e-Factura" still holds while the platform pushes drafts. This answers the PRD's open question about re-entry; recommend pulling draft upload into milestone 2.

### MSign (e-Government Agency)
- SOAP service (`MSign.svc?singleWsdl`), redirect flow: platform sends the user to MSign, they sign, the browser returns, the platform calls `GetSignResponse`.
- Access needs a client certificate (STISC CA), registration of the platform's public IP with the service owner, and mandatory testing in the test environment. Docs don't say whether private companies qualify; ask the e-Government Agency.
- Not needed for invoices (signed inside e-Factura). Keep for milestone 8 (contracts, statements) if wanted.

### FinComBank
- **A PSD2 API exists** (link from Max): [Salt Edge Priora, FinComBank Retail](https://priora.saltedge.com/docs/berlingroup/fincombank_retail). Berlin Group NextGenPSD2 v1.3.6, provider code `fincombank_retail`, production live since 09 Sept 2025, sandbox since April 2024.
  - **AIS:** consents (create/status/delete), accounts, account details, balances, transactions. **PIS:** payment initiation and status. No confirmation-of-funds endpoint listed.
  - Consent uses redirect SCA (the account holder approves in FinComBank's own app). Consent expiry and rate limits exist (`ConsentExpired`, HTTP 429) but durations aren't stated.
- **Who can call it:** this is the regulated third-party (TPP) interface required by BNM's national Open Banking standard (in force 2026, PSD2-aligned, mandatory for Moldova's 15 licensed payment providers). Requests must be signed with a TPP certificate (`TPP-Signature-Certificate`, role checks), and access is for "authorised third parties" under Salt Edge's TPP terms. **lift.md, as an ordinary company, most likely can't call it directly** without becoming an authorised AISP.
- **Retail only, as published.** The page is `fincombank_retail`; no corporate/business provider is listed. Business accounts may not be reachable through it yet. Unconfirmed.
- **Paths for lift.md:**
  1. **Licensed aggregator**: a provider authorised in Moldova (possibly Salt Edge's own account-information service) connects to `fincombank_retail` on lift.md's behalf. Needs: business accounts covered, aggregator licensed for Moldova, price.
  2. **Direct host-to-host / corporate API** from FinComBank under a bilateral agreement (other Moldovan banks such as maib offer accounting-system integration on request).
  3. **Statement file import** (XLS/CSV or 1C exchange file from business internet banking). Works on day one with no agreements.
- **Recommendation:** build milestone 3 on statement file import behind a `BankFeed` adapter, so an API feed can replace it later without touching the matching logic. Matching uses IDNO, IBAN, amount and invoice number in the payment purpose. Questions to send now: to **FinComBank**, "Is the PSD2 API available for legal-entity accounts, and do you offer a corporate/host-to-host API?"; to **compliance@saltedge.com**, "Can a licensed aggregator connect a Moldovan company's own FinComBank business account, and at what cost?"

### 1C
- Many Moldovan 1C configurations already exchange data with e-Factura. If accounting keeps 1C, export invoices and payments from the platform in a 1C-importable format later rather than syncing live.

## 6. Main alternative: Python / Django

| | TypeScript (Next.js) | Django |
|---|---|---|
| Back-office CRUD speed | Good with shadcn + TanStack Table; admin screens are built | **Excellent**: Django admin gives register screens almost for free |
| Permissions | Better Auth plugins + own `can()` | Built-in groups/permissions; per-object via django-guardian |
| Rich UI (kanban, dashboards) | **Strong**, same language | Needs a React or HTMX layer anyway |
| Telegram / STT / SOAP | grammY, node-soap | aiogram / python-telegram-bot, zeep (very mature SOAP) |
| One language | **Yes** | Python + JS for interactive parts |

Django is a sound choice if the developers are Python-first or want an admin UI for data entry on day one. Given the kanban, Telegram and dashboard work in later milestones, the TypeScript stack keeps everything in one codebase. Either is defensible, and the architecture in §4 applies to both.

## 7. Suggested next steps

1. Max confirms the stack (TypeScript vs Django) and the MVP slice.
2. The accountant creates an e-Factura **API user**; get the XSD and test a draft upload before planning milestone 2.
3. Ask FinComBank whether its PSD2 API covers business accounts, about a corporate/host-to-host API, and for a sample statement export; ask Salt Edge about aggregator access.
4. Collect 30–50 real technician voice notes (RO + RU) for an STT bake-off before milestone 5.
5. Gather existing client/elevator data in any form for the import plan.

## Sources
- SFS, [Ghid de integrare semi automatizat SIA e-Factura](https://efactura.sfs.md/Help/Ghid_integrare_Semi_Automatizata.pdf); [Ghid integrare complet automatizată](https://sfs.md/uploads/files/Comunicate/Ghid_integrare_Complet_Automatizata.pdf)
- Telegraph.md, [SFS dezactivează conturile API vechi pentru e-Factura](https://telegraph.md/astazi-sfs-dezactiveaza-conturile-api-vechi-pentru-conectarea-la-e-factura-ce-trebuie-sa-faca-utilizatorii/)
- VATupdate, [Moldova's 2026 e-invoicing mandate](https://www.vatupdate.com/2026/01/30/moldovas-2026-e-invoicing-mandate-from-local-compliance-to-european-digital-integration); [Sovos, Moldova e-invoicing](https://sovos.com/vat/tax-rules/moldova-e-invoicing/)
- Lole Works, [e-Factura în Moldova](https://loleworks.com/blog/e-factura-moldova-sfs)
- [navicom-solutions/efactura-gateway](https://github.com/navicom-solutions/efactura-gateway)
- e-Gov Moldova, [MSign integration development](https://egov-moldova.github.io/egov4dev/guides/msign/integration-development)
- [Salt Edge Priora, FinComBank Retail PSD2 API](https://priora.saltedge.com/docs/berlingroup/fincombank_retail); [BNM, national Open Banking standard in force](https://bnm.md/ro/print/content/bnm-face-un-nou-pas-dezvoltarea-platilor-digitale-intrat-vigoare-standardul-national-pentru); [Comertbank PSD2 note](https://comertbank.md/en/about/?id=26)
- [Open Banking Tracker, Moldova](https://openbankingtracker.com/country/moldova); [maib accounting integration questionnaire](https://www.maib.md/en/chestionar-privind-integrarea-sistemului-de-contabilitate-in-platforma-de-internet-banking-maib-business)
- [Smolevich/stt-benchmarks](https://github.com/Smolevich/stt-benchmarks) (RU voice memos); [ElevenLabs Romanian STT](https://elevenlabs.io/speech-to-text/romanian)
- [Better Auth organization plugin](https://better-auth.com/docs/plugins/organization.md)
- Telegram 20 MB bot download limit and local server: [tdlib/telegram-bot-api](https://github.com/tdlib/telegram-bot-api/issues/1), [aiogram discussion](https://github-redirect.dependabot.com/aiogram/aiogram/discussions/557)
- Odoo [pricing](https://odoo.com/pricing), [Romania e-Factura localization](https://www.odoo.com/documentation/18.0/applications/finance/fiscal_localizations/romania.html) (no Moldova equivalent found); [Odoo vs ERPNext 2026](https://ecosire.com/blog/odoo-vs-erpnext-deep-comparison-2026)
- npm registry, versions as of 2026-12-11: next 16.5.1, better-auth 1.7.30, drizzle-orm 0.45.4, pg-boss 12.41.0, grammy 1.48.0, @react-pdf/renderer 4.9.2, next-intl 4.17.2, zod 4.6.7, @tanstack/react-table 9.3.1

*Search channels used: web search and the npm registry. GitHub code search and PyPI were not queried; Python library notes come from general knowledge.*
