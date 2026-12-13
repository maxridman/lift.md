# M5 Telegram field reporting: Gate C and ECC compliance audit

| | |
|---|---|
| **Audited commit** | `4b3330b` (`main`, "Merge pull request #78", 2026-12-13 18:28 UTC) |
| **Date** | 2026-12-13 |
| **Required by** | Max's mandatory ECC quality gates ([quality-gates.md](../../.claude/rules/quality-gates.md)) |
| **ECC** | plugin `ecc` 2.2.3; skills `verification-loop`, `search-first`, `plan`, agents `typescript-reviewer`, `security-reviewer`, `database-reviewer` used in this milestone |
| **Result** | **M5 stays `in review`**: four of five acceptance criteria verified; criterion 5 needs two Railway services that are not set up yet, plus Max's live check |

Format follows [ECC-COMPLIANCE.md](ECC-COMPLIANCE.md): PASS, PARTIAL, FAIL or NOT VERIFIED, with evidence.

## 1. Verification loop (run on `4b3330b`)

```
VERIFICATION REPORT
==================
Build:     PASS (pnpm build)
Types:     PASS (0 errors)
Lint:      PASS (0 errors, 26 warnings, all outside M5: preview screens, two window.location calls)
Format:    PASS (prettier --check)
i18n:      PASS (ro, ru, en in sync)
SQL:       PASS (module boundaries hold)
Tests:     PASS unit+component 1588/1588; integration 541 passed, 10 skipped (whole suite, local Postgres 16)
Coverage:  telegram module 85.0 % lines, 80.8 % statements, 72.1 % branches (unit + telegram integration)
Security:  PASS (gitleaks clean on every M5 PR; no secrets in code)
CI:        PASS on every merged M5 PR (#52, #54, #63, #65, #68, #71, #72, #73, #75, #77, #78), Postgres 17
Overall:   READY (code); milestone not done, see criterion 5
Target:    PARTIAL: bot live on crm.lift.md (dev) since 2026-12-13 12:12 UTC, webhook registered,
           Max tested reports, voice, buttons, /language live; large videos and ClamAV NOT PERFORMED (services missing)
```

## 2. Acceptance criteria (ROADMAP M5)

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Only allow-listed chats and linked users; duplicates ignored | PASS | `telegram-intake.test.ts`: "keeps nothing from a group until it is approved", "stores each update once and answers 200 to repeats and junk", "answers an unlinked private sender and never links from a group", "blocks a group" |
| 2 | Voice transcribed; suggestions confirmed or rejected by a person; nothing applied automatically | PASS | `telegram-picker.test.ts`: "waits for a voice note's transcript, after the scan, then sorts it", "lists a lift's suggestion only under Maintenance and confirms it once" (nothing changes before confirm); live ElevenLabs Scribe and Anthropic on dev |
| 3 | A confirmed part need creates a procurement request | PASS | Projects: "applies project reports and materials under Installation Queries" (purchase request). Lifts: "turns a needed part into a requested part" (requested spare part, ordered through the parts queue as the servicing process requires) |
| 4 | Confirmed media in the elevator's or project's history, `source = telegram` | PASS | "puts a confirmed report's photos into the lift's and the project's history" (PR 78) |
| 5 | Videos over 20 MB through the local Bot API server; every file virus-scanned before download | PARTIAL | Code PASS: "takes a 25 MB video through our own server and refuses it on the cloud API", "stores a report's photo once, to be scanned before anyone sees it", EICAR tests (phase 1). Infra NOT DONE: no `telegram-bot-api` or ClamAV service on Railway; without `CLAMD_URL` files are `skipped` (SECURITY.md, accepted for dev only) |

## 3. Mandatory gates

| Gate | Status | Evidence |
|---|---|---|
| ECC verified before start | PASS | Gate S, PROGRESS "M5 gate S" |
| PRD and architecture reviewed, search-first, plan-first | PASS | plan `.claude/plans/m5-telegram-intake.plan.md` approved by Max 2026-12-13; ADR-063 and its amendments |
| Measurable acceptance criteria | PASS | ROADMAP M5 (above) |
| verification-loop | PASS | section 1 |
| Code and security review | PASS | `typescript-reviewer`/`security-reviewer` on every phase PR, `database-reviewer` on migrations 0057-0066; findings fixed, recorded in PR bodies and PROGRESS phase sections. No open critical or high finding |
| All checks | PASS | section 1 |
| Architectural compliance | PASS | imports only via `@/modules/<m>` (pages import module `ui/` as other modules do); `sql:check`; services authorize first (permission coverage test); audit rows in the same transaction; external calls only in worker jobs; one new dependency (`grammy` 1.48.0, approved with the plan); Docker-only services |
| Docs and status | PASS | DATABASE, API, SECURITY, ARCHITECTURE, DEPLOYMENT, TESTING, DECISIONS (ADR-063), ROADMAP, PROGRESS updated per phase |
| Unresolved issues recorded | PASS | section 4 and PROGRESS known issues |

## 4. Open items and technical debt

1. **Criterion 5 infrastructure (blocks `done`):** create the Railway `telegram-bot-api` service (volume, `TELEGRAM_API_ID`/`HASH` moved there, `logOut` from the cloud API, `TELEGRAM_API_ROOT`/`TELEGRAM_FILE_ROOT` on the worker) and a ClamAV service with `CLAMD_URL`; then run the rescan and a live 25 MB video.
2. **Max's live check** on crm.lift.md of the Queries pages with photos in history (the demo seed needs one `db:seed` run).
3. Spoken numbers and names are not redacted before the model; the "unstructured" suggestion keeps unredacted text in the database (SECURITY.md).
4. Provider data-processing terms (ElevenLabs, Anthropic) still to be reviewed before real staff use.
5. Reports confirmed before PR 78 keep their photos under telegram; photo-only reports before PR 75 have no item.
6. Retargeting a report after quick-action suggestions does not yet supersede them (deferred in phase 8).
7. Menu count badge and reviewer bell for new queries are not built (deferred).
