# Phase 5 · Infrastructure and production

Status: **confirmed by Max 2026-12-13 12:51 Chisinau; building.** Decided by Max: hosting option A (Railway Amsterdam, ADR-064); 2FA by email codes first, SMS through sms.md; inbox (M9) in go-live scope; plan questions answered: production `crm.lift.md`, staging `staging.lift.md`, stickers `qr.lift.md`; no Sentry for now; Workspace SMTP relay from `no-reply@lift.md`; repo private with GitHub Pro; accounts held by Max for now.

- **Branch:** `claude/project-thread-uvyi2u` from `main` (1a1d3bb). PRs into `main`, about one per step group.
- **Sources:** [ROADMAP Phase 5](../../docs/ROADMAP.md#phase-5-infrastructure-and-production); [DEPLOYMENT.md](../../docs/DEPLOYMENT.md) sections 7 to 11; [SECURITY.md](../../docs/SECURITY.md) section 1; ADR-011, ADR-028, ADR-033, ADR-036, ADR-037 (OQ-10 "don't pay attention to that", OQ-20 Gmail), ADR-051; PRD; the ECC audit ([docs/audits/ECC-COMPLIANCE.md](../../docs/audits/ECC-COMPLIANCE.md)). Next free ADR: check DECISIONS.md at the first commit (ADR-063 or later).

## Gate: before starting (quality-gates.md)

| Check | Result |
|---|---|
| ECC verified | ECC plugin 2.2.3 per the last audit; in this session the `planner`, `architect`, `security-reviewer`, `database-reviewer`, `typescript-reviewer`, `tdd-guide` agents and the `search-first`, `tdd-workflow`, `verification-loop` skills are listed and the GateGuard hook is active. ECC rules are still not installed (known audit finding) |
| PRD and architecture read | PRD, ARCHITECTURE, DEPLOYMENT, SECURITY section 1, the ADRs above |
| Search first | Done (sources at the end): Moldovan law, Railway, Better Auth 2FA, mail, monitoring, backups, GitHub plans. **No new npm dependency is needed** (2FA is a plugin inside `better-auth` 1.7.30; QR codes use the existing `qrcode`; mail uses the existing `nodemailer`) |
| Acceptance criteria | Section 5 below; they replace the five in ROADMAP Phase 5 once confirmed |

## 1. The Moldova data question

**Finding (research, not legal advice):** Moldova's new personal data law, **Law 195/2024**, replaced Law 133/2011 and took effect on **23 August 2026**. It follows the EU GDPR. It has **no rule that personal data must be stored inside Moldova**; transfers to EU countries are allowed (free movement with the EU, and the NCPDP's list of adequate countries), and registration of databases with the NCPDP was abolished in 2022. Duties that do apply: a data-processing agreement with each processor (hosting, email, backups), a data protection impact assessment before processing, breach notice to the NCPDP within 72 hours, and records of processing.

**Accounting archive:** the accounting law (287/2017) sets retention periods for primary documents, but the legal originals of our documents live elsewhere: invoices in SFS e-Factura, signed statements as MoldSign files. The platform is a working system, not the legal archive, so its hosting location does not change those duties. (A proposal to legalise private electronic archives is still only a draft.)

**Max already decided** on 2026-12-11 (ADR-037, OQ-10): data residency is not a constraint. The finding supports that. **Recommendation:** close OQ-10 with this finding and ask the company's lawyer or accountant for a one-line confirmation before real data goes in (acceptance criterion 1), not a full legal review.

## 2. Hosting decision (for Max)

| | A. Railway, Amsterdam (recommended) | B. VPS in Chisinau (e.g. AvaHost/TRABIA, StarNet) | C. VPS in the EU (e.g. Hetzner) |
|---|---|---|---|
| Location | EU (Netherlands) | Moldova | EU |
| Monthly cost | Pro plan $20 already paid, includes $20 usage. The dev environment uses far less than that today. Production + staging estimate: **$0 to $25 extra a month** | about €30 to €45 for 4 vCPU / 8 GB / 160 GB NVMe, plus off-site backup storage | about €15 to €25 |
| Who runs the server | Railway (OS, TLS, restarts, health-checked deploys, point-in-time recovery for Postgres) | us: Caddy, OS updates, firewall, Docker, pgBackRest, disk monitoring | us, the same as B |
| Work to set up | small: second environment in the same project | larger: Compose prod files, deploy workflow over SSH, server hardening | the same as B |
| Static outgoing IP (MSign, maybe e-Factura) | paid add-on on Pro when needed | yes | yes |
| Moving later | same Docker images; `pg_dump` + variables | n/a | n/a |

**Why A:** the law does not require Moldova, Max already pays for Railway, and it removes server administration for a 7-to-20-user tool that a developer and Claude sessions maintain (OQ-24). The images stay plain Docker (ADR-028), so B or C stays possible later.

## 3. Scope

In:
1. **Environments.** Railway project `lift-md-platform`: the existing `dev` environment becomes **staging** (demo data, deploys every merge to `main`); a new **production** environment with its own Postgres, bucket, Gotenberg and secrets. No Mailpit in production.
2. **Production deploys with Max's approval.** Production services track a `production` branch. A deploy is a "Release" PR from `main` into `production` that only Max merges (the merge is the approval and records the SHA). A CI check on PRs into `production` fails on days 1 to 3 of the month (Europe/Chisinau). Railway only switches traffic when the new deployment passes `/api/v1/health`, so a failed deploy leaves the previous one running; rollback is "Redeploy" of the previous deployment (runbook). GitHub's required reviewers for environments are not available on private repos below Enterprise, which is why the approval is a PR merge.
3. **2FA back (ADR-036), decided by Max 2026-12-13: email codes first, SMS next.** Staff are "old school", so no authenticator app is forced. Better Auth `twoFactor` plugin with its OTP method: after the password, a 6-digit code goes to the user's work email (Google Workspace), valid 5 minutes, one use, 5 tries; "trust this device for 30 days" so a code is asked about once a month per computer. Required for roles with `requires_2fa`: Global Admin, Admin, Accounting, Management (a data migration sets the flag); optional for others. A session of such a role without a verified code reaches only the verify page (`proxy.ts` + server layout). The code mail is sent by the worker through the outbox like every other mail (ADR-010), so it arrives within seconds, not instantly. "Reset 2FA" and "untrust devices" for admins (audited, reason required); audit rows for codes sent, passed, failed and locked out. ro, ru, en. The 15-minute step-up for sensitive grants returns (SECURITY section 4). An authenticator app (TOTP) stays possible as an option for those who want it. Lockout of the only Global Admin: a documented break-glass one-off command, audited.
   **SMS codes through sms.md (Max 2026-12-13, "lets use it", https://sms.md/developers)**, added as a second channel right after email: a `SmsSender` port and an `integrations/smsmd` adapter (`POST https://api.sms.md/v3/messages`, `X-Api-Token`, sender name registered with the operators in 1 to 2 business days), sent by the worker; the token is entered by an admin under Settings and sealed with `CREDENTIALS_MASTER_KEY` like other integration credentials; IP allowlist left off (Railway's outbound IPs change). Users pick email or SMS when they have a verified mobile number. Delivery reports are polled with `GET /v3/messages/{id}` rather than an unsigned webhook. Max's part: a contract with sms.md (they serve Moldovan legal entities only), their legal name and a personal-data processing agreement (Law 195/2024), the 500 MDL first deposit, the sender name (suggestion `LIFTMD`). Test to Orange, Moldcell and Unite numbers before staff rely on it.
4. **Least-privilege database role.** Code and doc disagree today: DEPLOYMENT.md lists `DATABASE_MIGRATE_URL`, but `scripts/migrate.ts` uses `DATABASE_URL`. Fix: migrate reads `DATABASE_MIGRATE_URL` (owner) when set. A deployment script creates the login `lift_app_login IN ROLE lift_app` with a generated password; app and worker connect as it; only the worker's pre-deploy migration uses the owner. pg-boss grants checked. Integration test: the app role cannot run DDL and every runtime path works (CI runs the suite as `lift_app`).
5. **Off-site backups.** In Railway: Postgres point-in-time recovery (pgBackRest, about 4 weeks, every commit archived) and daily volume backups. Off-site at a second provider: **Cloudflare R2** (Max already uses Cloudflare; free up to 10 GB): a nightly Railway cron service (`backup`, built from our image's `tools` stage) runs `pg_dump`, encrypts it with a key held only in Railway and Max's password manager, uploads it, and mirrors the files bucket; 30 daily and 12 monthly kept; it pings a heartbeat. `docs/runbooks/restore.md` and a timed restore drill onto staging.
6. **Monitoring and alerts.** Better Stack free plan: uptime check on production `/api/v1/health` (it also catches a stalled worker through `queueLagSeconds`), a staging check, heartbeats for the nightly backup; alerts by email to Max. Railway monitors for crashes, memory and volume over 80%. The existing in-app notifications for dead jobs and stuck e-Factura stay. Error tracking: question 3.
7. **Real email.** Staff mail stays on Google Workspace (Max 2026-12-13: paid Gmail accounts). Platform mail (set-password, notifications, M8 client statements; a few hundred a month) goes through **Google Workspace SMTP relay** (`smtp-relay.gmail.com:587`, STARTTLS, SMTP authentication with a dedicated sending address such as `no-reply@lift.md`): no new vendor or data processor, and lift.md's existing Google DKIM applies. SPF, DKIM and DMARC on lift.md checked (Max adds records in Cloudflare and turns on the relay in the Google Admin console; I give exact steps). Fallback if Workspace limits or Railway's changing IPs cause trouble: Brevo (EU, free 300 a day) on a subdomain `mail.lift.md`. No own mail server.
8. **Production hardening at startup.** In the production environment (`APP_ENV=production`) the app and worker refuse to start on: `SMTP_URL` pointing at Mailpit, `EFACTURA_GATEWAY=fake`, `APP_URL` not https, the example S3 key, a database URL using the owner role, or no `CLIENT_IP_HEADER`. A test for each refusal.
9. **Branch protection and CI budget.** If the repo goes private: GitHub Pro ($4 a month) for protected branches. Rules on `main` and `production`: PR required, CI checks required, no force-push or deletion. CI trimmed so a private repo fits the minutes (long e2e on PRs into `main` and on `main`, not on every push to feature branches).
10. **Gates and audit.** verification-loop, security review (auth, secrets), database review (role grants), docs (DEPLOYMENT, SECURITY, DATABASE, DECISIONS ADR, ROADMAP, PROGRESS, CLAUDE.md status line), ECC compliance audit under `docs/audits/`.

11. **Go-live with the M9 inbox (Max, 2026-12-13: private and shared Google Workspace inboxes in the first production version).** Phase 5 supplies: production origin from `APP_URL`; secrets `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET` (and optional `MAIL_COMPANY_DOMAINS`) in the production environment only; mail data in backups and records of processing; storage sized for 10 to 30 GB of attachments a year (R2 off-site then costs about $0.20 to $0.50 a month beyond the free 10 GB). Max's Google steps (Internal OAuth app, Gmail API, redirect URI, Trusted app) and the lawyer-approved staff and client notice come from the M9 plan (PR #58) and join the go-live checklist.
12. **Railway DPA:** Max signs Railway's self-service data-processing agreement; Railway encrypts all stored data at rest (ADR-064).

Out: moving any real data (Max imports after M8); MSign and the static IP add-on (when MSign starts); a log stack (Loki/Grafana); HA or multi-region Postgres; the public website.

## 4. Steps

| # | Step | Who | Docs |
|---|---|---|---|
| 1 | Hosting ADR (closes OQ-10 with the finding), cost estimate | me after Max picks | DECISIONS, DEPLOYMENT 10, SECURITY data residency |
| 2 | `DATABASE_MIGRATE_URL` in migrate, app role script, integration suite as `lift_app` in CI | me (TDD) | DATABASE 10, DEPLOYMENT 4 |
| 3 | 2FA: email codes (plugin OTP method), migration, enforcement, verify page, trusted devices, reset, audit, step-up, i18n; then the sms.md adapter and settings | me (TDD) | SECURITY 1 and 4, API, FRONTEND-ARCHITECTURE, UI-COMPONENTS if a component is added |
| 4 | Production startup refusals | me (TDD) | DEPLOYMENT 4 |
| 5 | Release PR flow: `production` branch, date-guard CI job, release checklist | me | DEPLOYMENT 8 |
| 6 | Backup cron and restore runbook | me | DEPLOYMENT 7, `docs/runbooks/restore.md` |
| 7 | Railway production environment, variables, domain; dev renamed staging | me through Railway MCP where it works; dashboard steps for Max where Railway asks for confirmation | DEPLOYMENT 11 |
| 8 | Workspace relay and DNS records, Better Stack, R2 bucket and keys, GitHub Pro and rules | **Max** (accounts, payment, DNS); I write step-by-step instructions | DEPLOYMENT 9 |
| 9 | Restore drill on staging, port scan, deliverability test, 2FA walkthrough, first production admin | me, with Max for the walkthrough | PROGRESS |
| 10 | Completion gates and ECC audit | me | PROGRESS, ROADMAP, CLAUDE.md, audits |

## 5. Acceptance criteria (replace ROADMAP Phase 5)

1. OQ-10 closed in an ADR with the law finding; the lawyer's or accountant's confirmation (or Max's explicit waiver) recorded.
2. A merge to `main` deploys staging automatically and staging passes the health check; production changes only through a Release PR merged by Max; the date-guard check fails a Release PR on day 1, 2 or 3 (unit test with a fixed clock).
3. A deploy whose health check fails leaves the previous deployment serving (shown once on staging with a deliberately broken build).
4. From the internet only the app's HTTPS endpoint answers; Postgres, Gotenberg and the worker are private (external check recorded).
5. Users of Global Admin, Admin, Accounting and Management cannot reach any page or API except the 2FA verify page until they enter the emailed code (e2e against Mailpit); a code works once, expires after 5 minutes and locks after 5 wrong tries (unit); a trusted device skips the code for 30 days and "untrust devices" ends that (integration); an admin reset is audited with its reason (integration); an SMS code reaches an Orange, a Moldcell and a Unite number through sms.md (manual check recorded).
6. App and worker in production connect as `lift_app_login`; the integration suite passes as `lift_app`; a DDL attempt as the app role fails (integration test).
7. Production refuses to start with Mailpit SMTP, fake e-Factura, http `APP_URL`, the example S3 key or the owner database URL (unit tests).
8. The nightly off-site backup lands encrypted in R2 and its heartbeat reaches Better Stack; a restore of last night's off-site dump onto staging finishes within the 4-hour RTO and is recorded in PROGRESS with timings.
9. A set-password email from production reaches a Gmail and an outside mailbox with SPF, DKIM and DMARC passing (headers recorded).
10. The uptime monitor alerts Max by email within 5 minutes of the health endpoint failing (tested by stopping staging's app).
11. `main` and `production` protected (PR required, CI checks required, no force-push), recorded with API output, or recorded as deferred by Max.
12. gitleaks clean; no secret in Git, images or a sample of production logs; security review has no open critical or high finding; all CI checks green; verification-loop PASS; ECC audit saved.

## 6. Questions for Max (defaults used if no answer)

1. **Hosting:** A, B or C above. *Default: A (Railway Amsterdam).*
2. **Production domain:** *default: production at `crm.lift.md`, staging moves to `staging.lift.md`; stickers `qr.lift.md`.*
3. **Error tracking:** add Sentry (EU region, free tier, new dependency `@sentry/nextjs`) or rely on logs, uptime and in-app alerts for now. *Default: no Sentry now; revisit after the first month of real use.*
4. **Platform email:** Workspace SMTP relay with a dedicated `no-reply@lift.md` (a group alias or a Workspace seat). *Default: relay; Brevo only as fallback.*
5. **Repo private + GitHub Pro $4 a month** for branch protection. *Default: yes when Max makes the repo private; until then rules on the public repo are free.*
6. **Who holds the accounts:** Railway, Cloudflare, Better Stack, Google Admin all under Max. *Default: Max; the backup encryption key also in his password manager.*

## 7. Risks

- Railway's outgoing IPs change: Workspace relay and MSign may need Railway's static IP add-on (a cost then).
- Railway prompts that need interactive confirmation time out in sessions: those steps become dashboard steps for Max.
- 2FA lockout of the only Global Admin (mailbox unavailable): a documented break-glass one-off command that resets 2FA for a named user and writes an audit row; Google's own 2-step verification on Workspace accounts protects the mailbox the codes go to.
- An emailed code is only as safe as the mailbox: Max should keep Google 2-step verification on for office staff in the Google Admin console.
- The least-privilege role may expose missing grants in rare paths: the whole integration suite runs as `lift_app` before production switches.

## Sources

[DLA Piper: Moldova transfers](https://www.dlapiperdataprotection.com/index.html?t=transfer&c=MD) · [DLA Piper: Moldova law](https://www.dlapiperdataprotection.com/?t=law&c=MD) · [ECOM: Law 195/2024](https://ecom.md/en/blog/protectia-datelor-lege-195-2024) · [Accounting law 287](https://mf.gov.md/sites/default/files/legislatie/Law%20no%20287%20on%20accounting%20and%20financial%20reporting.pdf) · [AmCham e-archive proposal](https://logos-pres.md/en/news/businesses-are-proposing-to-legalize-electronic-document-archives/) · [Railway pricing](https://docs.railway.com/pricing/plans) · [Railway PITR](https://docs.railway.com/volumes/point-in-time-recovery) · [Chisinau VPS prices](https://sites.google.com/view/cloudlogbook/chisinau-vps-what-it-costs-which-plan-fits-your-project-and-is-the-netwo) · [Better Auth 2FA](https://better-auth.com/docs/plugins/2fa) · [Better Stack pricing](https://betterstack.com/uptime/pricing) · [Brevo](https://www.brevo.com/free-smtp-server) · [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [GitHub plans](https://docs.github.com/en/get-started/learning-about-github/githubs-plans) · [GitHub environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
