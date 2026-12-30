# Mandatory ECC quality gates

Set by Max on 2026-12-13. They apply to every milestone, the company directory, Phase 5, and every significant architecture change. They are not optional, and no default or blanket go-ahead waives them.

## Before starting a milestone

1. **Verify ECC.** Confirm the ECC plugin version, and that the agents, skills and hooks this milestone needs are active in the session. Note anything missing in the plan. The last audit is in [docs/audits/](../../docs/audits/).
2. **Review the approved PRD and architecture.** Read `.claude/prds/lift-md-operations-platform.prd.md`, `docs/ARCHITECTURE.md` and the relevant ADRs in `docs/DECISIONS.md`.
3. **Search first, plan first.** Run `search-first` before adding a dependency or building something a library may already do. Write the plan with `/plan` into `.claude/plans/` and get Max's confirmation before implementing (CLAUDE.md, workflow step 1).
4. **Define measurable acceptance criteria.** Put them in `docs/ROADMAP.md` under the milestone. Each criterion is a test, a command result, a number, or a named sign-off.

## Before completing a milestone

1. **Run the ECC `verification-loop` skill** on the milestone's final state, and keep its PASS/FAIL report.
2. **Code and security review.** Run `typescript-reviewer` or `/code-review`. Also run `security-reviewer` for auth, money, files or integrations, and `database-reviewer` for migrations. Record the outcomes in the PR description and in `docs/PROGRESS.md`.
3. **All applicable checks pass:** `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm i18n:check`, `pnpm sql:check`, unit, component and integration tests, `pnpm build`, and e2e (`test:e2e`, `test:e2e:auth`) as relevant.
4. **Verify architectural compliance** against `docs/ARCHITECTURE.md`, `.claude/rules/` and the ADRs: module boundaries, `@/ui` only, tokens, no unapproved dependency, Docker portability.
5. **Update documentation and status.** Update the owning docs, tick the ROADMAP criteria, and update the `docs/PROGRESS.md` milestone row and header. Also update the CLAUDE.md status line if the milestone changes it.
6. **Record unresolved issues and technical debt** in `docs/PROGRESS.md` (known issues, delete-zone).

## Always

- **Never mark a milestone `done` if a mandatory check fails** or a criterion is unverified. Use `in review` or `blocked`, and say why.
- **CI is the enforcement.** `.github/workflows/ci.yml` must keep running build, lint, typecheck and tests deterministically on every PR. Never skip, disable or weaken a check to get green. Approved exceptions to "every PR" ([ADR-073](../../docs/DECISIONS.md#adr-073)): the auth e2e job runs on pull requests only for sign-in, permission or shared layout changes, and the CRM jobs skip pull requests that change only docs, plans, Markdown or `website/` (which has its own "Website checks"), and the on-screen guides run on pull requests only for window, guide or assistant changes and every night on `main`, not on each push; `main` runs everything else on every push.
- **Audit.** Run an ECC compliance audit after each milestone and after any significant architecture change. Save it under `docs/audits/`, following [ECC-COMPLIANCE.md](../../docs/audits/ECC-COMPLIANCE.md) (PASS, PARTIAL, FAIL or NOT VERIFIED per requirement, with evidence).
- **Never silently bypass** an ECC workflow or an approved project standard. If a step can't be done, say so in the PR and in PROGRESS, and ask Max.
