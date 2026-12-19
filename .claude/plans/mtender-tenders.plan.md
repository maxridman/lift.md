# Plan: MTender tenders in the CRM (elevators, escalators, travelators, platforms)

Status: confirmed by Max 2026-12-19 (answers in section 9; go to build 13:38 UTC, "Да, обновление базы раз в сутки"); built in one PR, in review. As built: the tender opens on its own page instead of a drawer; attaching participation files and decline-reason counts are follow-ups (PROGRESS known issues). ECC 2.2.3 checked at the start of the build: agents `typescript-reviewer`, `security-reviewer`, `database-reviewer`, skills `search-first`, `tdd-workflow`, `verification-loop` available. Decision: [ADR-095](../../docs/DECISIONS.md#adr-095). ROADMAP section: [MTender tenders](../../docs/ROADMAP.md#mtender-tenders-public-procurement-adr-095).

## 1. What Max asked for (2026-12-19, in Russian, paraphrased)

- The CRM shows **all possible public tenders** from MTender as **suggestions**, so a person sees them inside the CRM.
- Relevant subjects: **elevators, travelators, platforms, escalators and everything related** (installation, maintenance, repair, modernisation, parts).
- Suggestions land **in a list for approval of which ones we take part in**; after approval the **procurement department fills in the participation**.
- The function is **added to roles** (permissions, editable by Global Admin like every other right).

## 2. Research (search-first)

**MTender** (mtender.gov.md, Ministry of Finance, operated by the state enterprise CTIF) is Moldova's public procurement system. Every public tender is published there in the Open Contracting Data Standard (OCDS, JSON). Bids are not placed on MTender itself but through accredited e-procurement platforms (for example achizitii.md), which talk to MTender.

**Public read API** (no key, no account, open data licence):

| Call | What it returns |
| --- | --- |
| `GET https://public.mtender.gov.md/tenders/?offset=<ISO time>` | Changed contracting processes, oldest first: `data: [{ocid, date}]` and the next `offset` (cursor). Empty `data` = up to date. Only about the last year is served. |
| `GET https://public.mtender.gov.md/tenders/plan/?offset=…` | Same, for procurement plans (back to 2018) |
| `GET https://public.mtender.gov.md/tenders/<ocid>` | One process as an OCDS record or release package: buyer, title, description, items with CPV classification, lots, value and currency, `tenderPeriod.endDate` (bid deadline), enquiry period, documents (links to `storage.mtender.gov.md`), status, awards and suppliers |

Sources: [MTender API documentation](https://ebrd-digital-transformation-mtender.github.io/Documentation/API), the Open Contracting Partnership's [Kingfisher Collect spider for Moldova](https://github.com/open-contracting/kingfisher-collect/blob/main/kingfisher_scrapy/spiders/moldova.py) (how it pages, the one-year window, empty 200 responses that must be retried), the [OCP data registry entry](https://data.open-contracting.org/en/publication/34) (243,000 tenders since October 2018, known quality issues: blank fields, buyer ids not always matching IDNO).

**Facts that shape the design:**
- There is **no CPV or keyword filter on the server**. The CRM reads the change feed and filters itself. Volume: roughly 30,000 processes a year, so a few hundred changes a day; fine for one worker job a day (Max: once a day).
- Ids look like `ocds-b3wdp1-MD-1603913785143`; one process can appear under several ids (plan, tender and contract stages). The CRM keeps one tender per process and remembers the stage ids.
- The API sometimes answers 200 with an empty body or an error object (seen by OCP); the client treats that as retryable.
- The sales module already has an opportunity `source = tender` (ADR-059), so a later "Create opportunity" from a won tender fits without a schema change there.

**e-Achiziții.** The Ministry of Finance is building a new State Register of Public Procurement, "e-Achiziții" (concept approved by Government decision, CTIF to develop it, 35.8 M lei). In October 2026 the Ministry proposed to move its launch from 1 January 2027 to **1 January 2028** ([Logos Press](https://logos-pres.md/en/news/the-launch-of-the-e-achizitii-system-has-been-postponed-by-one-year/)). No public API is published yet. So: MTender is the source for at least 2027; the CRM reads it through a **port** (`TenderFeed`) so an e-Achiziții adapter can be added beside it later without touching the module, the screens or the stored tenders (each tender records its `source`).

**Libraries:** none needed. Node `fetch`, Zod for the OCDS subset we read, pg-boss for the schedule (already used). Rejected: an OCDS toolkit package (Python only, heavy), scraping the MTender website (fragile; the API exists).

**CPV codes** (CPV 2008, EU regulation 213/2008; to be checked against MTender's own classifier in step 1):

| Code | Name |
| --- | --- |
| 42416000-6 | Lifts, skip hoists, hoists, escalators and moving walkways, and every code under it (42416100 lifts, 42416110 bath lifts, 42416120 goods lifts, 42416130 mechanical lifts, 42416400 escalators, 42416500 moving walkways …) |
| 42419500-4 | Lift, skip hoist or escalator equipment parts (42419510 lift parts, 42419530 escalator parts, 42419540 moving walkway parts) |
| 45313000-4 | Lift and escalator installation work (45313100 lifts, 45313200 escalators, 45313210 travelators) |
| 50750000-7 | Lift-maintenance services |
| 50740000-4 | Repair and maintenance services of escalators |

Platforms for disabled people and stair lifts are often filed under other codes (for example 33196200 "devices for the disabled") or under a general building-works code, so the CPV rule is backed by **keywords** in the title, description and item names, in Romanian and Russian: `ascensor`, `lift`, `elevator`, `escalator`, `scară rulantă`, `travelator`, `trotuar rulant`, `platformă de ridicare`, `platformă pentru persoane cu dizabilități`, `лифт`, `эскалатор`, `травалатор`, `подъёмник`, `подъемная платформа`, matched with and without diacritics. Codes and keywords are **data** (a settings page), not code, so the company can widen or narrow them.

## 3. Scope

**In scope**
1. Worker job `tenders.sync` once a day (07:00 Chisinau) reads the MTender change feed, fetches each changed process, keeps those that match the rules, and updates the ones already kept (deadline changes, clarifications, cancellation, award).
2. The first run looks back 90 days (setting), so the list is not empty on day one.
3. Page **Tenders** with tabs: Suggestions, Participating, Declined, Closed. Columns: buyer, title, value (MDL), bid deadline with days left, CPV, locality, status on MTender; filters and search like the other lists. A drawer shows the full tender: lots, items, documents (links to MTender storage), questions period, and "Open on MTender".
4. **Decision:** a holder of `tenders.decide` (the procurement department, Max 2026-12-19) marks a suggestion **Participate** (optionally picking lots and the procurement person who leads it) or **Decline** with a reason (not our profile, too far, deadline too short, price, other + note). It can be changed while the tender is open; every change is audited.
5. **Participation form** (holders of `tenders.bid`, the procurement department): lead person, lots we bid on, our price per lot (bani, with or without VAT), bid guarantee (amount, bank, due date), the platform used to submit (default achizitii.md, list editable), questions sent to the buyer, documents prepared (files in the CRM's own storage), submitted at, outcome. Statuses: Preparing, Submitted, Won, Lost, Withdrawn.
6. **Outcome from MTender:** when the process gets an award, the CRM compares the supplier's IDNO with the company's IDNO (Company Details) and suggests Won or Lost; a person confirms.
7. **Bells:** new suggestions once a day after the run to `tenders.decide` holders (one bell with the count, not one per tender); a deadline reminder 3 days and 1 day before the bid deadline to the lead person; a bell when a tender we take part in changes on MTender (new deadline, clarification, cancelled).
8. **Administration > Settings > Tenders:** CPV codes and keywords (add, remove, switch off), look-back days, the list of submission platforms, a "Run Now" button and the last run's result (like the company register import).
9. **Permissions and roles:** `tenders.read`, `tenders.decide`, `tenders.bid`, `tenders.settings`. Defaults: Global Admin all; Procurement read + decide + bid; Management read; Admin read + settings; Sales read. Global Admin can change them on the Roles page as usual.
10. Demo tenders in `db:seed` from recorded MTender fixtures (public data), so crm.lift.md shows the feature at once.

**Not in scope (later, if wanted)**
- Submitting bids from the CRM. Bids go through an accredited platform with a qualified signature; the CRM tracks them.
- "Create opportunity" or "Create project" from a won tender (one button, a small follow-up after Max's first use).
- Tenders from other countries, private tenders, buyers outside MTender.
- Reading the contents of tender documents (PDF text search, AI summary).
- The e-Achiziții adapter: added when the Ministry publishes its API (the port is ready).

## 4. Design

- **Module `tenders`** (schema `tenders`), own tables only; reads Company Details and users through the other modules' `index.ts`.
  - `tenders.tender`: id, `source` (`mtender`), `ocid` (unique per source), stage ids, buyer name and IDNO, title, description, CPV codes, matched rules, value and currency, `value_bani` when in MDL, locality, status on MTender, bid deadline, enquiry deadline, published at, changed at on the source, the raw OCDS release (jsonb, for fields added later), `decision` (`suggested`, `participate`, `declined`), decided by, at, reason.
  - `tenders.tender_lot`: lots and their values.
  - `tenders.participation`: one per tender we take part in; status, lead user, platform, guarantee, submitted at, outcome, notes, `version`.
  - `tenders.participation_lot`: our price per lot.
  - `tenders.participation_file`: file ids in the CRM file storage.
  - `tenders.rule`: kind (`cpv`, `keyword`), value, active.
  - `tenders.sync_state`: cursor per feed, last run, counts, last error.
- **Port** `TenderFeed` (`listChanged(cursor)`, `getProcess(id)`) in the module; adapters in `src/integrations/mtender` (fetch, timeouts, retry on empty 200, Zod for the OCDS subset) and a fake reading fixtures. Chosen by env `TENDER_FEED` (`mtender` or `fake`), like `MAIL_GATEWAY`. A future `eachizitii` adapter sits beside it.
- **Pure engine:** `tenders/engine/match.ts` (OCDS release + rules → match or not, and why) and `tenders/engine/outcome.ts` (awards + our IDNO → won, lost or unknown). Both test-first on real MTender fixtures.
- **External calls only in the worker** (CLAUDE.md): pages never call MTender; "Run Now" queues the job.
- **Politeness:** one request at a time with a short pause, a few hundred calls per run, a generic User-Agent.
- **Menu:** Projects > Procurement subhead gets **Tenders** (`/procurement/tenders`), because procurement fills them in; Settings > Tenders under Administration (left-menu rule). Management reaches it through `tenders.read`.
- **i18n:** ro, ru, en for the CRM's own text. MTender text stays as published (mostly Romanian).

## 5. Steps (each a PR into `main`, standard gate on each)

1. **Spike and fixtures.** Pull a week of live changes from `public.mtender.gov.md` (the host must be allowed in the build session), save 15 to 20 real matching and non-matching releases as fixtures, confirm the CPV codes and the record shape, note page sizes and timings. Findings go into this plan.
2. **Engine (TDD).** `match` and `outcome` on the fixtures; a property test that any code under a listed parent matches.
3. **Schema and adapter.** Migration (tables above; indexes on decision and deadline), `TenderFeed` port, MTender adapter and fake, permissions in the catalogue, ADR-095 accepted. `database-reviewer`.
4. **Sync job.** `tenders.sync` (exclusive, cron `TENDERS_SYNC_CRON`, default once a day at 07:00 Chisinau; Run Now for an extra run), cursor, back-fill, updates of kept tenders, cancellation, award; one audit row per run with counts. Integration tests on the fake.
5. **Services.** list, get, decide, participation create and update, files, outcome confirm, rules; each with `authorize` first and an audit row. Integration tests per permission (RBAC).
6. **Screens.** Tenders list and drawer, participation form, settings page, menu, loading, empty, error and disabled states, phone layout. Component tests and one e2e: suggestion → Participate → form filled → Submitted.
7. **Bells and seed.** Daily digest, deadline reminders, change alerts; demo tenders in `db:seed`.
8. **Gate.** Verification loop, code and security reviews (external input), ECC audit, docs.

## 6. Docs updated by the build

ARCHITECTURE (module, integration), DATABASE (schema), SECURITY (permissions, external input), API (any route), DEPLOYMENT (`TENDER_FEED`, `TENDERS_SYNC_CRON`), FRONTEND-ARCHITECTURE (routes), TESTING (fixtures), DECISIONS (ADR-095), ROADMAP, PROGRESS.

## 7. Risks

| Risk | Mitigation |
| --- | --- |
| MTender API down, slow or answering empty bodies | Retry with back-off, keep the cursor, show the last run and error on the settings page; a bell to admins after 6 hours of failures |
| Rules miss a relevant tender (buyer chose an odd CPV) | Keywords in RO and RU beside CPV; rules editable; declined tenders are kept, nothing is lost |
| Too many false suggestions (for example car lifts) | Decline reason "not our profile" counted on the settings page so rules can be narrowed |
| e-Achiziții replaces MTender (proposed for 2028) | Port and `source` column; adapter added when its API is published |
| One process under several ids across stages | Keep the process id and stage ids; match updates by any of them |
| The build sandbox can't reach MTender | Fixtures recorded once in step 1; the Railway worker has open egress |

## 8. Acceptance criteria

In [docs/ROADMAP.md](../../docs/ROADMAP.md#mtender-tenders-public-procurement-adr-095).

## 9. Questions for Max, answered 2026-12-19

1. Who decides participation? **The procurement department** (`tenders.decide` on the Procurement role; any role can get it on the Roles page).
2. Where in the menu? **Projects > Procurement > Tenders** (yes).
3. How far back on the first run? **90 days** (ok); only open tenders (deadline not passed) become suggestions, older matches are kept as Closed for reference.
4. Spare-parts-only tenders (42419500): no answer, default **yes**.
5. Which platform do you submit bids through today? No answer, default list **achizitii.md, Other** (editable).
6. How often to check? **Once a day**, not every 30 minutes (Max's own addition).

## 10. Step 1 findings (live spike, 2026-12-19)

Pulled the change feed from 2026-12-12 to 2026-12-17 and every changed process (4,000) from `public.mtender.gov.md`.

- **Volume:** about 730 changed processes a day; the feed returns 100 per page. A daily run is about 8 list calls and 730 record calls, a few minutes with 4 requests at a time.
- **Shape:** `/tenders/<ocid>` returns a record package whose `records[]` hold one `compiledRelease` per stage: the process itself (`ocds-b3wdp1-MD-<n>`: title, description, value, buyer in `parties`, main CPV in `tender.classification`), `-PN-` (plan), `-EV-` (the tender: `tenderPeriod.endDate` is the bid deadline, `lots`, `items` with their CPV, `documents`, `enquiries`, `awards` with `suppliers[].id = MD-IDNO-<idno>`), or `-NP-` (negotiated without publication: no bid period). A process is open for bids when its `-EV-` stage is `active`/`tendering` and the deadline is ahead.
- **What matched in 5.5 days:** 8 relevant processes (lift maintenance, repair, modernisation, lift testing; RO and RU), 1 open for bids at the time (`ocds-b3wdp1-MD-1796914483022`, deadline 2026-12-23). Most use CPV 50750000-7; one lift repair tender used 50800000-3 (general repair) and was found only by its title, which confirms the keyword rule. No process used 42416, 42419 or 45313 that week; they stay in the rules.
- **Where keywords are read:** the process title and description, lot titles and item descriptions. Not parties (lift companies such as ÎMS Liftservice and LIFTMONTAJ are buyers of fuel and services too), not lot descriptions (a sanatorium tender lists "disponibilitatea ascensorului" as a condition) and not enquiries. A keyword is a whole word or phrase, or a stem marked `*` that matches at the start of a word (`ascensor*`, `lifturi*`, `лифт*`), so "liftier" (operator) and "электростеклоподъемники" (car windows) do not match.
- **Competitors are visible:** awards name the winning supplier by IDNO, so the outcome rule works, and later the list could show who won tenders we skipped.
- **Fixtures:** 12 processes in `tests/fixtures/mtender/` (7 matching, 5 not), with contact points removed.
