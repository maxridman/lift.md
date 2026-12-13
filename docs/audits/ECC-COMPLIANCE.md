# ECC Compliance Audit

| | |
|---|---|
| **Audited commit** | `729ff1818dbeffbaaa9df1381e0d6c0089eb55a0` (`claude/project-thread-uvz78f`, "Merge pull request #47 from maxridman/claude/companydir", 2026-12-13 11:01 Chisinau) |
| **Audit date** | 2026-12-13 |
| **Requested by** | Max |
| **Mode** | Read-only. Application code, dependencies, infrastructure and existing configuration were not changed. This file is the only write. |
| **ECC baseline** | Installed plugin `ecc` **2.2.3**, compared with the official repository https://github.com/affaan-m/ECC (its README "What's New" names 2.2.3, dated 2026-10-01, as the latest release) |
| **Status** | Proposal. Corrective work waits for Max's approval. |

> The score in this report is this audit's own estimate. It is **not** an official ECC certification; ECC has no certification programme.

Two other threads were pushing to the dev branch while this audit ran (menu reorganisation, state register import status). Their later commits are **not** covered. Every finding refers to the commit above.

## How to read this report

- **PASS**: requirement met, with evidence.
- **PARTIAL**: met in part, or met with documented gaps.
- **FAIL**: not met.
- **NOT VERIFIED**: could not be checked from repository or session evidence. Not counted in the score.
- **Confirmed** means checked directly (a command was run, a file was read, the GitHub API was queried). **Assumption** marks anything inferred and not checked.

---

## 1. Summary

**Proposed overall score: 79 / 100** (method in section 9). The codebase is in good technical health. Every automated quality gate I could run at this commit passed. Business-critical engines (billing, payroll, bank, sales, reporting, permission resolver) have 95 to 100 % unit line coverage. Module boundaries, authorization and audit rules are enforced in code and in tests.

The gaps are mostly in process and governance, not in the code:

1. **No release branch and no protection on the deployed branch (high).** There is no `main`. The repository's default branch is the PRD branch `claude/project-thread-6ayknq`. All work lives on `claude/project-thread-uvz78f`, which Railway auto-deploys to crm.lift.md. That branch has no protection. All 47 PRs were merged under Max's account, and the 8 sampled PRs have 0 GitHub reviews. The CI job "Image build, scan and push" only runs on `main`, so it has never run.
2. **Six milestones are "in review" at the same time (high, authorized).** M1 to M4 and M6 to M8 are built and merged, but none is `done`. Open sign-offs include the accountant's golden-set check and the e-Factura test-server spike (M2), plus Max's demo checks (M3, M4, M6, M7, M8). Max authorized building them back to back, so none of them is an unapproved milestone. It is still a growing set of unverified acceptance criteria.
3. **Status documents drifted (medium).** `CLAUDE.md` still says "M1 is in progress" and "nothing hosted yet". The `PROGRESS.md` header still says "Next: the M2 plan". The company directory row still says "in progress" although it is merged. All 13 M0 acceptance criteria in `ROADMAP.md` are unticked although M0 is `done`. The `ROADMAP.md` blocking-questions table still lists OQ-06 and OQ-14 as blocking M8, although ADR-037 answered them. A new session reading the repo alone would start from the wrong picture.
4. **ECC is only partly configured for this repo (medium).** The plugin is installed and active: agents, skills and hooks work in this session. ECC's shared rules (`rules/common`, `rules/typescript`) are not installed. There is no project `.claude/settings.json`. ECC's own `doctor` cannot see the install. ECC `harness-audit` scores the repo 15/39.
5. **Small design-system drift (low).** 50 feature files import `lucide-react` directly, against `.claude/rules/frontend.md`. There are 7 raw `<table>` elements in 6 feature files where the rule says `DataTable` only. Three UI utility dependencies have no ADR. The component registry misses about 4 real components.

No critical security finding was confirmed.

---

## 2. ECC installation and configuration

### 2.1 What is installed (confirmed)

| Item | Value | Evidence |
|---|---|---|
| Plugin | `ecc` 2.2.3 by Affaan Mustafa, repository `https://github.com/affaan-m/ECC` | `~/.claude/plugins/synced/<org>/ecc/.claude-plugin/plugin.json`, `VERSION` |
| Delivery | Account marketplace "ECC" (`plugin_01HauFdExrmhbLxchTYTwBMD`, sync version `0001`, updated 2026-12-11 15:15 UTC), synced into the cloud container | `manifest.json`, `ecc.meta.json` |
| Version vs upstream | Same as the latest official release (2.2.3). The synced copy also carries the upstream `CHANGELOG.md` "Unreleased" entries (GateGuard changes, UI Canvas), so it was built from a recent default-branch snapshot | `CHANGELOG.md`; upstream README |
| Agents | 72 | `ecc/agents/` |
| Skills | 328 | `ecc/skills/` |
| Legacy command shims | 99 | `ecc/commands/` |
| Hooks | `hooks/hooks.json`: PreToolUse (10), PostToolUse (2), PostToolUseFailure (2), UserPromptSubmit (2), SessionStart (2), PreCompact (1), Stop (8), SessionEnd (1) | `ecc/hooks/hooks.json` |
| ECC rules | Shipped in the plugin (`rules/common`, `rules/typescript` and others) but **not installed**: there is no `~/.claude/rules/`. Upstream README: "Plugins can't distribute rules, so they must be copied manually" | `ls ~/.claude/rules` (missing) |
| Project-local ECC files | `.claude/plans/` (12 plans), `.claude/prds/` (PRD, stack research), `.claude/rules/` (8 project rules). No `.claude/settings.json`, `.mcp.json`, `.claude/agents`, `.claude/skills` or `.claude/commands` | repository tree |

### 2.2 Installed vs. active (confirmed in this session)

| Capability | Installed | Active in this session | Evidence |
|---|---|---|---|
| ECC agents (`ecc:planner`, `ecc:architect`, `ecc:code-reviewer`, `ecc:security-reviewer`, `ecc:database-reviewer`, `ecc:tdd-guide`, `ecc:typescript-reviewer`, …) | yes | yes, all listed as available agent types | session agent list |
| ECC skills (`ecc:search-first`, `ecc:tdd-workflow`, `ecc:verification-loop`, `ecc:plan`, `ecc:code-review`, `ecc:security-review`, `ecc:harness-audit`, …) | yes | yes, all listed as invocable skills | session skill list |
| ECC hooks | yes | yes. GateGuard's PreToolUse "Fact-Forcing Gate" blocked this session's first Bash command and the first write of this report until the facts were stated | hook output in this session |
| ECC rules (common, typescript, web) | shipped in plugin | **no**, not installed | no `~/.claude/rules/` |
| Project rules (`.claude/rules/*.md`, path-scoped) | yes | loaded by Claude Code when matching files are touched (assumption: standard Claude Code behaviour, not traced in this session) | `.claude/rules/` |
| ECC session persistence (`save-session` / `resume-session`) | yes | not used. `~/.claude/session-data/` is empty, and the cloud container is ephemeral | `ls ~/.claude/session-data` |
| Continuous learning / instincts | yes | no learned instincts present | `~/.claude/skills/learned` empty |

### 2.3 Diagnostics run

| Tool | Result | Note |
|---|---|---|
| `node scripts/harness-audit.js --root <repo>` (ECC 2.2.3) | **15/39**. Tool coverage 0/7, context efficiency 3/5, quality gates 7/7, memory persistence 0/2, eval coverage 0/2, security guardrails 2/6, GitHub integration 3/10. 11 of 16 checks fail | It would not run from the installed copy (`Cannot find module '@iarna/toml'`: the synced plugin ships without `node_modules`). I ran it from a scratch copy in `/tmp` after `npm ci --ignore-scripts`; the installed plugin was not touched |
| `node scripts/doctor.js --target claude` / `claude-project` | "No ECC install-state files found" | `doctor` only knows installs made by `ecc install` / `install.sh`. This plugin came from the account marketplace, so `doctor` cannot see it. A tooling gap, not a broken install |
| `node scripts/list-installed.js` | "No ECC install-state files found" | same reason |

Harness-audit checks, with my reading of each:

| Check | Result | Reading |
|---|---|---|
| consumer-plugin-install (`~/.claude/plugins/ecc/`) | FAIL | **False negative.** The plugin is installed under `~/.claude/plugins/synced/...` and is active |
| consumer-project-overrides (`.claude/` hooks/commands/skills/settings) | FAIL | Real. `.claude/` has plans, PRDs and rules but no settings, hooks or project skills |
| consumer-instructions | PASS | `CLAUDE.md` present |
| consumer-project-config (`.mcp.json` or `.claude/settings.json`) | FAIL | Real |
| consumer-test-suite / consumer-ci-workflow | PASS | `tests/`, `.github/workflows/ci.yml` |
| consumer-memory-notes (`.claude/memory.md`) | FAIL | Partly a false negative. Continuity lives in `docs/PROGRESS.md` and in the project's memory outside the repo |
| consumer-eval-coverage (`evals/`) | FAIL | Real, but low value here: the app has no LLM features yet (M5 deferred) |
| consumer-security-policy (`SECURITY.md` at root) | FAIL | Mostly a false negative. `docs/SECURITY.md` exists, but not at the root |
| consumer-secret-hygiene (`.gitignore`) | PASS | |
| consumer-hook-guardrails (`.claude/settings.json`) | FAIL | Real. No project-level hook config; the plugin's hooks apply instead |
| github-workflows | PASS | |
| github-pr-template, issue templates, CODEOWNERS, dependabot | FAIL | Real |

### 2.4 Section verdicts

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 2.1 | ECC version identified | PASS | 2.2.3, matches the latest upstream release |
| 2.2 | Agents installed and available | PASS | 72 agents, all exposed in session |
| 2.3 | Skills installed and available | PASS | 328 skills, all exposed in session |
| 2.4 | Hooks active | PASS | GateGuard fired in this session |
| 2.5 | ECC rules installed | FAIL | No `~/.claude/rules/`. 8 project rules exist but do not replace ECC's common/typescript rules |
| 2.6 | Project-level ECC configuration (`.claude/settings.json`, `.mcp.json`) | FAIL | Absent (harness-audit) |
| 2.7 | ECC diagnostics usable | PARTIAL | `harness-audit` needs dependencies the synced plugin lacks. `doctor`/`list-installed` cannot see marketplace installs |
| 2.8 | ECC active in the current session | PASS | 2.2 |
| 2.9 | Harness-audit baseline | PARTIAL | 15/39 measured. About 2 checks are false negatives, so the real score is closer to 17 to 18/39 (assumption) |

---

## 3. Development workflow

Sources: `git log` of the audited commit (241 commits: 196 by the Claude sessions, 45 by `maxridman`, 60 merges), the GitHub API (47 PRs, check runs, reviews, branch protection), `docs/PROGRESS.md`, `.claude/plans/`, `docs/DECISIONS.md`.

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 3.1 | Research-first (`search-first`) | PARTIAL | Stack research in `.claude/prds/lift-md-stack-research.md`. New dependencies after M0 got ADRs: `@dnd-kit/*` (ADR-032), `fast-xml-parser` and `@aws-sdk/s3-request-presigner` (approved with the M2 plan, ADR-049), FinComBank XML format (ADR-057). But "search-first" appears in no commit and no PROGRESS entry. `class-variance-authority`, `tailwind-merge` and `tw-animate-css` appear in no doc |
| 3.2 | Plan-first | PASS | A plan in `.claude/plans/` for every milestone built (M0, M1, M2, M3, M4, M6, M7, M8, company directory, two brand-colour plans). Phase work in PROGRESS references the plan |
| 3.3 | Plan approved before implementation (CLAUDE.md workflow step 1) | PARTIAL | Confirmed by Max: M0, M1, M2, company directory. **Posted, not individually confirmed** before build: M3, M4, M6, M7, M8 (PROGRESS: "posted to Max … building under 'Keep going including m4'" / "Skip m5 and move up to m8 incl"). Max's blanket instructions authorized building. The plans' open questions were answered with defaults (ADR-059, M8's 13 plan questions), not by Max |
| 3.4 | Architecture review | PASS | 62 ADRs in `docs/DECISIONS.md`, superseded ones marked. "architect" appears in 34 commit messages and in 10 plans |
| 3.5 | Test-driven development | PARTIAL | 98 of 104 non-merge commits that change `src/` code also add or change tests. Golden tests (`tests/golden/billing/`) and property tests (`fast-check`) exist for the billing engine. **Test-first order cannot be proven** from history: phases are committed as whole units, with only 16 `test:` commits. Order is NOT VERIFIED; presence of tests is confirmed |
| 3.6 | Code review | PARTIAL | PROGRESS records code-review outcomes for some phases ("Code and security reviews: no critical or high", M4). GitHub shows **0 reviews** on all 8 sampled PRs (#2, #11, #20, #26, #37, #41, #46, #47). All PRs were merged by `maxridman`. The integration branch has **no protection**. No review record is attached to the PRs |
| 3.7 | Security review | PASS | 28 security-review mentions in PROGRESS with concrete fixes (e.g. company directory: 8 fixes incl. zip-bomb pre-scan, host pinning, narrower grants). CI runs gitleaks and `pnpm audit --prod --audit-level high` |
| 3.8 | Verification loop | PASS | CI (`.github/workflows/ci.yml`) runs lint, format, typecheck, i18n, SQL-boundary check, unit+component with coverage floors, integration on Postgres 17, production build without preview code, preview e2e + axe + visual, auth e2e with the worker, secrets and dependency audit. All 6 applicable jobs **succeeded** on PR #47's head `49cc456`, whose tree is identical to the audited merge commit (`git diff 49cc456 729ff18` is empty). I re-ran them locally (section 6) |
| 3.9 | Milestone-based implementation, one at a time, next only after all gates | PARTIAL | Work is done in milestones and phases, with a PR per phase. But M1–M4 and M6–M8 are all `in review` at once and none is `done`. Max explicitly authorized this ("Merge and go until 12", "Keep going including m4", "Skip m5 and move up to m8 incl"), so it is an **authorized deviation** from the project rule "Do not start the next milestone until the current one passes all gates" |
| 3.10 | Session continuity | PARTIAL | `docs/PROGRESS.md` is detailed and updated per phase. But its header, CLAUDE.md status and some rows are stale (section 4). ECC session files are not used (ephemeral container) |
| 3.11 | Documentation synchronization | PARTIAL | Most PRs update the owning docs (DATABASE, API, SECURITY and DEPLOYMENT entries track migrations 0033–0054). Drift listed in section 4 |

---

## 4. Project documentation

| # | Document | Status | Findings |
|---|---|---|---|
| 4.1 | `CLAUDE.md` | PARTIAL | Rules and workflow are clear and match ECC. **Stale:** "M1 is in progress" (M1–M4 and M6–M8 are in review). "Docker Compose on a provider-neutral Linux VPS (hosting chosen later, nothing hosted yet)" (crm.lift.md has been live on Railway since 2026-12-12, ADR-051). "Never push to `main` directly" (there is no `main`) |
| 4.2 | Approved PRD (`.claude/prds/lift-md-operations-platform.prd.md`) | PASS | Present; its status column points to PROGRESS |
| 4.3 | Architecture (`docs/ARCHITECTURE.md`, 759 lines) | PASS | Owner table, module map, flows. The code matches the documented module list (`audit`, `bank`, `billing`, `companydir`, `documents`, `identity`, `notifications`, `payroll`, `procurement`, `projects`, `register`, `reporting`, `sales`, `servicing`) |
| 4.4 | Implementation plans (`.claude/plans/`) | PASS | 12 plans, one per milestone plus brand and company directory. Copies in project files |
| 4.5 | Roadmap (`docs/ROADMAP.md`) | PARTIAL | **M0's 13 acceptance criteria are all unticked** although PROGRESS says M0 is `done`. The "Blocking questions" table still lists OQ-06 and OQ-14 as blocking M8, though ADR-037 answered both and ADR-061 deferred MSign. M1's criterion "CI is green on `main`" cannot be met while `main` does not exist |
| 4.6 | Milestone acceptance criteria | PARTIAL | Ticked: M1 10/12, M2 8/11, M3 4/4, M4 4/4, M6 4/4, M7 2/2, M8 6/7. Open items in section 7 |
| 4.7 | Design system (`docs/DESIGN-SYSTEM.md`, `docs/COLOUR-SCHEME-GREY-BLUE.md`) | PASS | Grey & Blue (ADR-050) is in the tokens (`#1F4FB8` in `src/ui/theme/brand.css` and DESIGN-SYSTEM). `#0466C8` remains only in historical ADR and PROGRESS entries, marked superseded. No hex colours outside the token files in `src/` |
| 4.8 | Component registry (`docs/UI-COMPONENTS.md`) | PARTIAL | 87 names are exported from `src/ui/index.ts`. Not counting sub-parts (dropdown, popover, chart types), these have no registry row: `Label`, `Separator`, `Spinner`, `ToastProvider` |
| 4.9 | ADRs (`docs/DECISIONS.md`) | PASS | ADR-001 to ADR-062 with an index. Superseded ADRs are marked, not rewritten. Open decisions listed (OQ-01 to OQ-04, OQ-08, OQ-09, OQ-13, OQ-15, OQ-18, OQ-19, OQ-22, OQ-23, OQ-27) |
| 4.10 | `docs/PROGRESS.md` | PARTIAL | The header line "Phase: M1 built and verified … Next: the M2 plan" is out of date. The "Company directory (ASP register)" row says `in progress` / "Next: step 8", although PR #47 merged it with step 8 done. "Docs and project structure" has said `in review` since 2026-12-11 |

Doc vs. implementation mismatches (confirmed):

1. CLAUDE.md says nothing is hosted. Reality: a Railway dev environment at crm.lift.md, auto-deployed from `claude/project-thread-uvz78f` (ADR-051, `docs/DEPLOYMENT.md` section 11).
2. CLAUDE.md, ROADMAP and CI refer to `main`. Reality: there is no `main` branch. The default branch is `claude/project-thread-6ayknq` (PRD only). The CI job "Image build, scan and push (main only)" has never run (`skipped` on PR #47).
3. ROADMAP has M0's criteria unticked, while PROGRESS marks M0 `done`.
4. ROADMAP's blocking-questions table contradicts ADR-037 and ADR-061.
5. `.claude/rules/frontend.md` says feature code never imports `lucide-react`. Reality: 50 feature, app and dev files do, and no lint rule stops it (section 5).

---

## 5. Architecture compliance

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 5.1 | Next.js + TypeScript | PASS | `next` 16.5.1 (App Router, `output: "standalone"`), `typescript` 6.0.3 |
| 5.2 | TailAdmin Free | PASS | Restyled primitives in `src/ui/`, licence `src/ui/LICENSE-tailadmin`, `THIRD_PARTY_NOTICES.md` |
| 5.3 | Tailwind CSS v4 | PASS | `tailwindcss` / `@tailwindcss/postcss` 4.3.5 |
| 5.4 | Inter Variable | PASS | `@fontsource-variable/inter` 5.3.1, self-hosted (ADR-029); Space Grotesk headings per ADR-035 |
| 5.5 | PostgreSQL | PASS | Postgres 17 in Compose, CI and Railway. 55 forward-only migrations in `drizzle/` |
| 5.6 | Docker portability | PASS | `docker/Dockerfile`, `docker/compose.yml` (postgres, object storage, gotenberg, mailpit, demo app/worker/migrate). The only Railway-specific code is the optional `X-Real-IP` client-IP header (`src/platform/http/client-ip.ts`, chosen by an env variable) |
| 5.7 | TanStack Table | PASS | `@tanstack/react-table` 9.3.1, used only inside `src/ui` (`DataTable`) |
| 5.8 | Recharts | PASS | `recharts` 3.11.3, used only inside the `src/ui/charts` wrapper (ADR-029) |
| 5.9 | React Hook Form + Zod | PASS | `react-hook-form` 7.93.0, `zod` 4.6.7, `@hookform/resolvers`. The form and the server action share one schema (`SchemaFormDrawer`) |
| 5.10 | dnd-kit | PASS | `@dnd-kit/core`, `sortable`, `utilities` (ADR-032), used only in `src/ui/data/kanban-board.tsx` |
| 5.11 | ro / ru / en localization | PASS | `messages/{ro,ru,en}.json`, `next-intl`. `pnpm i18n:check` passes (keys in sync) |
| 5.12 | Shared UI and centralized tokens | PARTIAL | No hex or arbitrary pixel values in feature `className`s. Brand lives in `src/ui/brand` + `src/ui/theme/brand.css`. **But:** 50 files under `src/modules/*/ui`, `src/app` and `src/dev` import glyphs straight from `lucide-react` (e.g. `iconLeft={<Plus />}` in `src/modules/identity/ui/users-screen.tsx:109`), against `.claude/rules/frontend.md` line 12, and ESLint has no rule for it. The `Icon` wrapper takes a Lucide component as a prop, so the rule and the API disagree: one of them should change |
| 5.13 | Dedicated background worker | PASS | `src/worker/main.ts` on `pg-boss` 12.41.0; a separate Railway service; outbox pattern for external calls |
| 5.14 | Hosting-provider-independent architecture | PASS | No Vercel or Cloudflare runtime features. Storage, mail, PDF, e-Factura, bank and register sources sit behind ports with fakes (`src/integrations`, `src/composition`) |
| 5.15 | No unauthorized dependencies | PARTIAL | Every runtime dependency but three has an ADR, a plan approval or a stack-research entry. **Undocumented:** `class-variance-authority`, `tailwind-merge`, `tw-animate-css` (styling helpers from the M0 UI foundation; they appear in no doc). Low risk, but undocumented |
| 5.16 | No duplicated components | PARTIAL | 7 raw `<table>` elements in 6 feature files instead of `DataTable`: `reporting/ui/overview-screen.tsx` (2), `sales/ui/offers-panel.tsx`, `bank/ui/import-detail-screen.tsx`, `register/ui/import-detail-screen.tsx`, `register/ui/contract-detail-screen.tsx`, `register/ui/import-screen.tsx`. Some may be deliberate small read-only grids (assumption). Code duplication overall is low (section 6) |
| 5.17 | Module boundaries | PASS | `eslint-plugin-boundaries` in lint (passes). `pnpm sql:check` passes (no cross-schema SQL). Reporting reads `v_public_*` views |

---

## 6. Code quality and testing

All commands below were run at `729ff18` in this session, with Node 24.22 and pnpm 12.29.0, the same versions CI uses.

| Check | Command | Result |
|---|---|---|
| Install | `pnpm install --frozen-lockfile` | OK; the lockfile passes the supply-chain policy |
| Typecheck | `pnpm typecheck` | **pass** (0 errors) |
| Lint | `pnpm lint` | **pass** |
| Format | `pnpm format:check` | **pass** |
| i18n keys | `pnpm i18n:check` | **pass** |
| SQL boundaries | `pnpm sql:check` | **pass** |
| Unit + component tests with coverage floors | `pnpm test:coverage` | **pass**: 109 files, 1,290 tests passed. The 57 skipped files / 394 tests are the integration project, which needs a database and ran separately |
| Integration tests | `vitest run --project integration --coverage` on a scratch Postgres | **pass**: 55 files, 387 tests passed. 2 files / 7 tests skipped (they need Mailpit and an S3 server). Ran on Postgres **16**, the only version available locally; CI runs them on 17 and passed |
| Production build | `pnpm build` | **pass** |
| Preview build + e2e (desktop and phone) | `pnpm build:preview` then `playwright test --project=e2e-desktop --project=e2e-mobile` | **pass**: 27 passed, 30 skipped (the auth journeys, which need `E2E_AUTH=1`, a database and the worker). The first run failed 27 of 27 only because Playwright 1.66 looked for a browser build this sandbox lacks. Re-run against the preinstalled Chromium: all pass |
| Auth e2e (16 specs incl. billing, bank, projects, sales, payroll, company register) | CI job "Auth e2e (Postgres 17)" | **pass in CI** on the identical tree (`49cc456`); not re-run locally |
| Dependency audit | `pnpm audit --prod` | 2 **moderate**, 0 high, 0 critical. Both come through `exceljs` 4.4.0 (`uuid` < 11.1.1, `glob` ≤ 14.0.5) |
| Duplication | `jscpd src --min-tokens 70` (tests and `src/dev` excluded; run from `/tmp`, not added to the repo) | 31 clones, 325 lines, **0.37 %** |

Coverage (v8, lines):

| Area | Unit/component run | Integration run |
|---|---|---|
| All files | 47.7 % | 62.1 % |
| `billing/engine` | 99.4 % | — |
| `payroll/engine` | 100 % | — |
| `bank/engine` | 100 % | — |
| `sales/engine` | 98.0 % | — |
| `reporting/engine` | 100 % | — |
| `companydir/engine` | 100 % | — |
| `identity/engine` (permission resolver) | 100 % lines and branches floor, passes | 97.2 % |
| `platform/money` | 100 % | — |
| Services (`billing`, `bank`, `identity`, `payroll`, `projects`, `procurement`, `register`, `sales`, `servicing`, `audit`, `notifications`, `documents`, `companydir`) | 13–41 % | **87–100 %** |

The two runs are separate; I did not merge them. Critical financial logic, auth and permissions are well above 80 %. The low "all files" figures come mostly from UI and composition code, which unit tests do not cover. E2E and auth e2e exercise it but are not measured.

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 6.1 | TypeScript strict mode | PASS | `tsconfig.json`: `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride` (`exactOptionalPropertyTypes` is off, a stated choice) |
| 6.2 | Linting | PASS | `pnpm lint`, `format:check` |
| 6.3 | Build | PASS | `pnpm build`, `pnpm build:preview`, CI `assert-no-preview` |
| 6.4 | Unit and integration tests | PASS | 1,290 + 387 passed |
| 6.5 | E2E tests | PASS | 27 passed locally; auth e2e green in CI on the identical tree |
| 6.6 | Coverage of critical business logic (≥ 80 %) | PASS | Table above; floors enforced in `vitest.config.ts` |
| 6.7 | Overall meaningful coverage target (80 %+) | PARTIAL | Not measured as one combined number; each run is below 80 % overall |
| 6.8 | Error handling | PARTIAL | RFC 9457 `problem+json` in `src/platform/problem` (≥ 90 % floor). No empty `catch {}` blocks in `src/`. Error paths were not reviewed exhaustively (no `silent-failure-hunter` pass in this audit) |
| 6.9 | Code duplication | PASS | 0.37 % |
| 6.10 | Dependency health | PARTIAL | Exact version pins, lockfile policy, CI audit gate at `high`. 2 moderate advisories via `exceljs` 4.4.0. No Dependabot or Renovate (harness-audit) |
| 6.11 | Database integrity | PASS | 55 migrations apply cleanly to an empty database (integration global setup). Forward-only migrations, guard triggers, partial uniques, and audit rows in the same transaction (rules and integration tests) |
| 6.12 | Security and access control | PASS | 314 `authorize(` calls in module services; `src/modules/permission-coverage.test.ts` makes every mutating service prove its permission. No `dangerouslySetInnerHTML`. `sql.raw` is used only in Drizzle CHECK constraints built from constants (`reporting`, `sales` schemas), never from user input. gitleaks runs in CI. 2FA is deliberately absent (ADR-036, demo data only) |
| 6.13 | Performance | NOT VERIFIED | Only the company directory search benchmark (p95 ≈ 25 ms) is recorded. No load or Lighthouse runs in this audit |
| 6.14 | Maintainability | PASS | Modular monolith with lint-enforced boundaries, pure engines, ports and fakes, low duplication |

---

## 7. Milestone compliance

**Current state at `729ff18`:** the company directory was just merged (PR #47). Phase 5 (infrastructure) is in progress, with a dev environment only. M1 to M4 and M6 to M8 are `in review`. M5 is `not started` because Max deferred it, so it is not unapproved. **No milestone after M0 is `done`.**

| # | Requirement | Status | Evidence |
|---|---|---|---|
| 7.1 | Current milestone identifiable | PARTIAL | Identifiable from PRs and project notes, but PROGRESS's header and company directory row contradict the merged state |
| 7.2 | Implemented functionality matches acceptance criteria | PARTIAL | Every criterion a test can prove is ticked and backed by tests. Open criteria are listed below |
| 7.3 | No unapproved milestone started | PASS | M2→M4 and M6→M8 were built back to back on Max's explicit instructions. Max moved the company directory forward on 2026-12-13 (ADR-062) and deferred M5. ROADMAP's "M8 cannot start without OQ-06/OQ-14" is outdated (ADR-037 answered both) |
| 7.4 | M0 UI approval gate respected | PASS | Max approved the nine M0 screens in writing on 2026-12-11, before M1 (PROGRESS; screenshots in project files) |
| 7.5 | Later screen/demo sign-offs | PARTIAL | The M3, M4, M6, M7, M8 and company directory screens are merged and deployed but still await Max's demo checks (PROGRESS). No rule requires approval before merge, but no milestone can be `done` until they happen |
| 7.6 | One milestone at a time; next only after all gates | PARTIAL | Authorized deviation, see 3.9 |

Unfinished or unverified acceptance items (from `docs/ROADMAP.md` and `docs/PROGRESS.md`):

- **M0:** all 13 criteria are unticked in ROADMAP (docs drift; PROGRESS says done).
- **M1:** CI green on `main` (there is no `main`); the real register import from the client Excel (Max sends it after M8).
- **M2:** the accountant's sign-off of the golden set; the e-Factura test-server spike with the accountant's API user (OQ-04); the two-month parallel run after Phase 5 (ADR-033); Max's sign-off. Open decisions: OQ-03 (net vs gross, VAT codes), OQ-22 (the accountant checks the layout), OQ-23 (target numbers).
- **M3, M4, M6, M7:** Max's demo checks (for M4, also touch drag on a phone).
- **M8:** confirm the MSign deferral (ADR-061); demo check 4; the 13 plan questions answered with defaults.
- **Company directory:** Max's check on the real file and screens; the first live ASP download on Railway is unverified.
- **M5:** not started (deferred).
- **Phase 5:** all 5 criteria open (staging and production, rollback, port exposure, off-site restore, OQ-10 data residency).

---

## 8. Critical issues, missing requirements and deviations

### Critical

None confirmed. I found no secret, no injection, no broken authorization and no failing gate.

### High

| ID | Issue | Evidence |
|---|---|---|
| H1 | **No `main`, no branch protection, no recorded reviews on the deployed branch.** Railway auto-deploys `claude/project-thread-uvz78f`, and anyone with push access (incl. every Claude session) can push straight to it. GitHub has 0 reviews on the sampled PRs. The CI job that builds and scans the image is gated on `main` and has never run | GitHub API: `branches/…uvz78f/protection` → 404 "Branch not protected"; default branch `claude/project-thread-6ayknq`; reviews = 0 on #2, #11, #20, #26, #37, #41, #46, #47 |
| H2 | **Gate debt across six milestones.** The billing-loop MVP (M2) still lacks the accountant's golden sign-off and the e-Factura spike, and five other milestones await demo checks. Later milestones build on unverified earlier ones (e.g. M8 milestone billing on top of M2) | Section 7 |

### Medium

| ID | Issue | Evidence |
|---|---|---|
| M1 | Status docs are stale: CLAUDE.md, the PROGRESS header and company directory row, the ROADMAP M0 ticks and blocking table | Section 4 |
| M2 | ECC rules are not installed, there is no project `.claude/settings.json`, and ECC diagnostics cannot see the install | Section 2 |
| M3 | The M3, M4, M6, M7 and M8 plans were built on defaults without individual confirmation; many plan questions are still answered only by defaults | Section 3.3 |
| M4 | Code review is not recorded where it can be checked (PR reviews or the PR description) | Section 3.6 |

### Low

| ID | Issue | Evidence |
|---|---|---|
| L1 | 50 files import `lucide-react` directly against the frontend rule; no lint rule enforces it | Section 5.12 |
| L2 | 7 raw `<table>` elements in feature screens | Section 5.16 |
| L3 | `class-variance-authority`, `tailwind-merge`, `tw-animate-css` are undocumented | Section 5.15 |
| L4 | The registry is missing `Label`, `Separator`, `Spinner`, `ToastProvider` | Section 4.8 |
| L5 | 2 moderate advisories via `exceljs` 4.4.0 | Section 6 |
| L6 | No PR template, CODEOWNERS, Dependabot/Renovate or issue templates | harness-audit |
| L7 | Integration tests could only run locally on Postgres 16 (CI uses 17 and passes) | Section 6 |

---

## 9. Score

**Method.** Each audited requirement with a status scores PASS = 1, PARTIAL = 0.5, FAIL = 0. NOT VERIFIED is left out of both numerator and denominator. Score = points ÷ scored requirements × 100, rounded. Every requirement weighs the same; there are no category weights.

| Category | Items | PASS | PARTIAL | FAIL | NOT VERIFIED | Points | Category |
|---|---|---|---|---|---|---|---|
| 2. ECC installation | 9 | 5 | 2 | 2 | 0 | 6.0 / 9 | 67 % |
| 3. Workflow | 11 | 4 | 7 | 0 | 0 | 7.5 / 11 | 68 % |
| 4. Documentation | 10 | 5 | 5 | 0 | 0 | 7.5 / 10 | 75 % |
| 5. Architecture | 17 | 14 | 3 | 0 | 0 | 15.5 / 17 | 91 % |
| 6. Code quality and testing | 14 | 10 | 3 | 0 | 1 | 11.5 / 13 | 88 % |
| 7. Milestones | 6 | 2 | 4 | 0 | 0 | 4.0 / 6 | 67 % |
| **Total** | **67** | **40** | **24** | **2** | **1** | **52.0 / 66** | **79 %** |

**Proposed overall score: 79 / 100.** This is a project-internal estimate, **not an official ECC certification**. It weighs every requirement equally, so the many PASSes in architecture and code quality pull it up, while the two high findings (H1, H2) pull it down only through PARTIALs. A weighted score that stresses governance would be lower.

---

## 10. Recommended corrective actions and prioritized plan

Nothing below has been started. Each step waits for Max's approval. Effort estimates are rough.

### Priority 1: governance (before team-wide use or real data)

1. **Create `main` from `claude/project-thread-uvz78f`** and make it the default branch. Point Railway at it, or keep the dev branch as a staging line and protect both. This also lets the CI image build and scan job run. *Needs Max (repository settings, deploy source). About 30 minutes.*
2. **Protect the deployed branch.** Require the 6 CI checks and a PR, and block force-pushes. Optionally require one review, with the Claude code-review summary posted on the PR. *Max, in GitHub settings. About 15 minutes.*
3. **Record reviews on the PR.** Each PR description gets a short "Reviews" section with the code-reviewer, security-reviewer and database-reviewer results. *A process change plus one CLAUDE.md line.*

### Priority 2: close the gate debt (in order of business risk)

4. M2: the accountant's golden-set sign-off (`/mnt/project-files/m2-golden-set/billing-calculation-check.md`), the e-Factura test-server spike once the API user exists, and OQ-03, OQ-22, OQ-23.
5. Demo checks in order M3 → M4 → M6 → M7 → M8 → company directory. Record each sign-off in PROGRESS and move the milestone to `done`.
6. Max confirms or changes the plan defaults for M3–M8 (ADR-059, M8's 13 questions, M7 definitions) as one list.

### Priority 3: documentation sync (one docs-only PR)

7. Update the CLAUDE.md status and hosting lines. Refresh the PROGRESS header and company directory row. Tick or re-scope the M0 criteria in ROADMAP, and update its blocking-questions table (OQ-06 and OQ-14 answered). Close "Docs and project structure: in review".
8. Add ADR lines (or one ADR) for `class-variance-authority`, `tailwind-merge` and `tw-animate-css`. Add the missing registry rows.

### Priority 4: ECC configuration

9. Install ECC's `rules/common` and `rules/typescript` (plus `web`/`react` if wanted) into the project, e.g. `.claude/rules/ecc/`, so every session loads them; upstream says plugins cannot ship rules.
10. Add a minimal `.claude/settings.json` (permissions, plugin enablement), and decide whether to keep the ECC hooks as they are.
11. Optional: PR template, CODEOWNERS, Dependabot or Renovate.

### Priority 5: code hygiene (small, low risk)

12. Settle the Lucide rule. Either re-export the glyphs in use from `@/ui` and add a lint `no-restricted-imports` rule, or relax the rule text to allow glyph imports passed to `Icon` / `iconLeft`.
13. Move the 7 raw tables to `DataTable`, or document a small read-only `SimpleTable` in `@/ui`.
14. Track the `exceljs` advisories and plan an upgrade or replacement when a fixed version exists.
15. Optional: one combined coverage report (unit + integration) in CI, so the 80 % target can be measured.

---

## 11. Assumptions and limits

- The upstream comparison uses the ECC repository README as fetched on 2026-12-12 (a stored copy). The last part of that page was not read.
- "Max approved" items are taken from PROGRESS, DECISIONS and the project's recorded instructions. I did not re-read the original chat messages.
- Test-first order, review depth, and ECC agent use in earlier sessions cannot be seen in Git. They were judged from PROGRESS entries and commit structure.
- The auth e2e suite and the S3/Mailpit integration tests were not re-run locally; the CI result on the identical tree is used instead.
- Integration tests ran locally on Postgres 16 (CI uses 17).
- Railway's live state was not inspected; it is out of scope for a repository audit.
