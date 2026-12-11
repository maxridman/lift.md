# lift.md Operations Platform

## Problem
lift.md installs and services elevators. About 7 administrative staff across accounting, servicing, installation, project management, sales, procurement, legal and administration coordinate almost entirely by phone, Telegram and word of mouth. The servicing contract base is 200+ client firms and 600+ elevators. Each month the Head of Servicing phones accounting about which elevators stood idle, and accounting adjusts statements of works by hand, applying the right VAT rule each time (services for residential buildings are VAT-exempt, commercial buildings are charged VAT). New installation projects are arriving faster than this manual process can handle. Each project adds procurement, contract, accounting and later servicing work. Leaving this unsolved costs days of staff time each month, risks billing errors, and limits how many projects the company can take on.

## Evidence
- Accounting spends **3 full working days per month** to fill in **214 statements of works** and issue **214 invoices**, sign them via MSign and send them to clients via fisc.md. (Reported by Max, 2026-12-11)
- The Head of Servicing spends **about a full week per month** delivering some of the invoices. (Reported by Max)
- Sales handles **10+ prospective clients per month**. Each needs a vendor specification before a proper commercial offer can be issued. (Reported by Max)
- Lawyers prepare contracts from confirmed commercial offers. The handoff from sales to legal is manual. (Reported by Max)
- Billing changes caused by idle elevators are communicated verbally every month. Error rate: **TBD — needs validation via a review of the last 3 months of corrected or reissued invoices.**
- Project status across configuration, ordering and installation is tracked manually. Delay impact: **TBD — needs validation via interviews with project management and installation staff.**

## Users
- **Primary: Accountant.** Triggered every month by billing: statements of works, invoices, payment matching and salaries.
- **Primary: Head of Servicing.** Tracks clients, elevators, idle periods, spare-part requests and who has or hasn't paid service fees.
- **Primary: Project manager.** Runs each installation project through configuration, ordering, procurement and installation stages, and assigns tasks to other departments.
- **Secondary: Sales.** Tracks the client pipeline, prepares commercial offers, and sends them for approval and on to project management, legal and accounting.
- **Secondary: Installation team and service technicians.** Report from the field (photos, videos, voice notes in Romanian or Russian), mainly through Telegram.
- **Secondary: Lawyer.** Drafts and registers contracts from approved offers.
- **Secondary: Procurement.** Receives part and equipment requests from servicing and projects.
- **Secondary: Administration / management.** Needs an overview of problems, debtors and creditors, project stages, servicing summary, accounting brief, budget forecast and leads.
- **Not for (initially):** lift.md's clients (no client portal), and external vendors or subcontractors.

## Hypothesis
We believe **a single web platform with role-based workspaces for each department, built on one shared register of clients, buildings and elevators, with idle periods, spare parts and project tasks recorded where the work happens,** will **replace the phone and Telegram handoffs between departments** for **lift.md's administrative and field staff**.
We'll know we're right when **monthly statements of works for all serviced elevators are generated from platform data with no manual edits, and the monthly billing cycle drops from 3 days to a target of TBD (proposed: 1 day or less — needs confirmation from Max and accounting).**

## Success Metrics
| Metric | Target | How measured |
|---|---|---|
| Accounting time to produce monthly statements of works and invoices | From 3 days to TBD (proposed ≤ 1 day) | Accountant time log for the first 3 billing cycles after launch |
| Head of Servicing time spent on invoice delivery and billing communication | From ~5 days per month to TBD (proposed ≤ 1 day) | Self-reported time log |
| Statements of works needing manual correction after generation | TBD (proposed < 2%) | Count of edited or reissued statements per cycle |
| Idle periods and spare-part requests recorded in the platform instead of by phone | TBD (proposed 100% by the 3rd month) | Platform records compared with servicing chief's confirmation |
| Active installation projects with all stages and tasks tracked in the platform | TBD (proposed 100% of new projects) | Platform project count compared with management's project list |
| Incoming bank payments automatically matched to a client | TBD | Share of matched vs. unmatched FinComBank transactions |
| Staff adoption | All 7 admin staff log in weekly | Platform login activity |

## Scope
**MVP** — The minimum to test the hypothesis is the servicing-to-accounting billing loop. The rest of what Max described is a full multi-department platform, and is sequenced as later milestones below.
- Staff log in with their own account. An administrator assigns each user a role (department) and can grant or revoke access to individual functions.
- A shared register of client firms, their buildings (residential or commercial, which determines VAT) and their elevators or other equipment, with contract and service fee per unit.
- The Head of Servicing marks idle or stopped periods per elevator and whether the service fee changes, records spare-part requests to be invoiced, and sees which clients have paid.
- Accounting generates the monthly statements of works from that data, with idle-period adjustments and the correct VAT treatment applied, ready to be turned into e-invoices in fisc.md.
- Accounting marks invoices as paid, unpaid or overdue.
- **Elevator QR codes** (added by Max, 2026-12-11): every serviced elevator gets a printed QR sticker. A staff member who scans it with a phone opens that elevator's page, with its full history (idle periods, spare parts, service visits, files), and can add records and upload photos, videos and documents on the spot. *Assumptions to confirm: only logged-in staff can open the page (a client or passer-by who scans sees only lift.md's contact details); technicians get their own platform accounts for this; uploads are photos, short videos, PDFs and text notes; the sticker sits in the machine room or cabin.*

Note: Max's own MVP answer was "all functions described, for every department". This PRD treats that as the full product and proposes the billing loop as the first testable slice, because it has the clearest evidence (3 days and 214 documents a month). **This sequencing needs Max's confirmation.**

**Out of scope**
- Creating e-invoices inside the platform — they continue to be created in fisc.md.
- MSign e-signature integration — optional, deferred.
- A native mobile app — mobile access is the web platform opened in a webview or mobile browser.
- A client-facing portal — not requested.
- Replacing bookkeeping software — 1C integration is an open question, not a replacement.

## Delivery Milestones
<!-- Business outcomes, not engineering tasks. /plan turns each into a plan. -->
<!-- Status here is historical; live status is in docs/PROGRESS.md, scope and acceptance criteria in docs/ROADMAP.md. -->

| # | Milestone | Outcome | Status | Plan |
|---|---|---|---|---|
| 1 | Access and shared register | Every staff member logs in with their own role and permissions; all clients, buildings (residential/commercial) and elevators are in one place; every serviced elevator has a QR sticker that opens its page | pending | — |
| 2 | Servicing-to-accounting billing | Servicing records idle periods, spare parts and service visits (on site by scanning the elevator's QR code, or from the office); accounting generates all monthly statements of works with VAT applied, and tracks paid/unpaid | pending | — |
| 3 | Bank payment matching | Incoming and outgoing FinComBank payments appear in the platform and are matched to clients or expenses | pending | — |
| 4 | Project management workspace | Each installation project has a kanban board with stages (configuration, ordering, procurement, installation), tasks assignable to any department, and a history | pending | — |
| 5 | Telegram field reporting | Technicians' and installers' messages, photos, videos and Romanian/Russian voice notes from a Telegram group are transcribed and attached to the right elevator or project stage; procurement tasks are created when parts are needed | pending | — |
| 6 | Sales pipeline and contracts | Sales tracks prospects on a kanban, prepares commercial offers, sends them to administration for approval, then to project management, legal (contract registration) and accounting (invoices, milestone payments) | pending | — |
| 7 | Management overview | Administration sees problems, debtors and creditors, project stages, servicing summary, accounting brief and a budget forecast | pending | — |
| 8 | Extended accounting | Salary distribution, statements of works from sales contracts, corporate email integration, and optionally MSign | pending | — |

## Open Questions
*Status of each question, its default and its owner is tracked in [docs/DECISIONS.md](../../docs/DECISIONS.md#open-decisions); milestone acceptance criteria are in [docs/ROADMAP.md](../../docs/ROADMAP.md).*

- [x] *Decided 2026-12-11 (ADR-018):* Elevator QR codes: who may scan (staff only, or also clients/building managers with a read-only view)? What should field staff be able to record from the scan (visits, idle periods, parts, photos/videos)? Is a record of who scanned when needed as proof of visit? Where is the sticker placed?
- [ ] Is the billing loop (milestones 1–2) the right first release, or must project management ship at the same time because of the current project load?
- [ ] Should the platform integrate with 1C for bookkeeping, and in which direction does data flow?
- [ ] Does FinComBank offer an API that lift.md can access, and under what agreement?
- [ ] Can fisc.md accept data exported from the platform (file import or API), or do accountants keep re-entering invoices by hand? This decides how much of the 3 days the MVP can actually save.
- [ ] "Automatic tracking of fisc.md legislation changes": is this a news feed for accountants, or must the platform's VAT and invoice rules update automatically? The second is a much larger commitment.
- [ ] Interface language(s): Romanian, Russian, English?
- [x] *Decided 2026-12-11 (ADR-006: pro-rata by calendar day, configurable per contract, Head of Servicing confirms):* How are service fees calculated when an elevator is idle (pro-rata by day, fixed reduction, waived)? Who approves the change?
- [ ] Which corporate email provider is used, and what should "integrate email" do (notifications, sending invoices, logging client correspondence)?
- [ ] Is salary distribution in scope for this platform, or handled in 1C?
- [ ] Personal and financial data: are there Moldovan data-protection requirements for storing client, staff and salary data?
- [ ] Is the historical data (214 contracts, 600+ elevators) available in any digital form for import?

## Risks
| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Scope is a full ERP; trying to ship everything at once delays any value | High | High | Ship the billing loop first and measure against the 3-day baseline before expanding |
| Staff keep using phone and Telegram alongside the platform | Medium | High | Bring Telegram into the platform (milestone 5); management requires idle periods to be logged in the platform to be billed |
| Third-party integrations (FinComBank, fisc.md, MSign, 1C) lack accessible APIs | Medium | High | Validate each integration's API before committing to its milestone; fall back to file import/export |
| VAT or invoicing law changes break billing rules | Medium | Medium | Keep VAT treatment as configurable data per building type, owned by accounting |
| Voice transcription quality for Romanian/Russian technical speech is poor | Medium | Medium | Prototype with real technician voice notes before milestone 5; keep a human confirmation step |
| Initial data entry for 200+ firms and 600+ elevators is a heavy one-time load | High | Medium | Plan a data import from whatever records exist; TBD — needs validation of current data sources |
| One person defines requirements for 8 departments | Medium | Medium | Review each milestone with that department's lead before planning |

---
*Status: DRAFT — requirements only. Implementation planning pending via /plan.*
