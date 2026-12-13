# Security

*Owner of: authentication, roles and permissions, security controls, data protection and audit logging. Status: designed, not yet implemented. Items marked "to verify" need a legal or accounting answer before go-live; they are tracked in [DECISIONS.md](DECISIONS.md#open-decisions).*

**Non-negotiables** (also in [CLAUDE.md](../CLAUDE.md)):

1. Every exported service or query function calls `authorize(ctx, permission)` before anything else. Hiding a button is never access control.
2. No secret in the repository, in logs, in the database unencrypted, in a document under `docs/`, or in an AI session (Claude works with `.env.example` only).
3. Every mutation writes an audit row in the same transaction.
4. Money documents are immutable once approved; corrections are new versions.
5. Personal data (client contacts, staff, later salaries) is collected only where a module needs it and never sent to LLM or STT providers.

## 1. Authentication

- Better Auth email **or phone number** + password ([ADR-037](DECISIONS.md#adr-037); Better Auth phone-number plugin, no SMS in the first version), public sign-up disabled. Admins create users; the user receives an email link to set the password (link valid 24 h). The email is not sent inside the request: the token is stored encrypted in `notifications.delivery` and the worker sends it through the outbox ([ADR-024](DECISIONS.md#adr-024)). The first admin (a `global_admin`, ADR-043) is created with a CLI command (`pnpm admin:create`), never through the web. Better Auth's own admin-plugin role, ban and impersonation routes are blocked; lift.md uses its own `role_code` and permission tables. Field staff without an email address: OQ-25.
- Password policy ([ADR-041](DECISIONS.md#adr-041)): 8 to 128 printable Latin characters with at least one capital, one lowercase letter and one digit, checked in the form and again on the server (Better Auth hook); hashing per Better Auth default (scrypt). The offline breached-password list (shipped with the image, no external call) is planned and not built yet ([PROGRESS.md](PROGRESS.md#known-issues)).
- Set-password and reset links point at our own page (`APP_URL/{locale}/reset-password?token=`), never at Better Auth's GET redirect. Tokens are stored hashed (`verification.storeIdentifier: "hashed"`); a set-password link lasts 24 h, a reset link 1 h, each works once, and setting a password ends the user's other sessions. A link whose user is deactivated is refused and deleted. A reset request answers the same for known and unknown addresses (the response time can still differ slightly; accepted, the limiter caps probing).
- `pnpm admin:create` refuses once an active admin exists, except that run again with the same email before a password is set it sends a fresh link (audited `identity.password_link.reissue`), so a lost email can't lock the company out.
- **Not in the first version ([ADR-036](DECISIONS.md#adr-036)):** no 2FA in M1; TOTP for the roles below returns before the platform is hosted. Planned design: TOTP 2FA (two-factor plugin) **required** for roles with `requires_2fa = true`: `admin`, `accounting`, `management`; optional for others. Enforced in `proxy.ts` plus server layout: a session without verified 2FA for such roles can only reach the 2FA setup/verify pages. Backup codes issued at setup.
- Sessions: database sessions, cookie `__Secure-` prefixed, `HttpOnly`, `Secure`, `SameSite=Lax`. Lifetime depends on the role:
  - `global_admin`, `admin`, `accounting`, `management` (2FA roles): 7-day expiry with sliding refresh and a 12-hour idle timeout.
  - Other office roles: 7-day expiry with sliding refresh.
  - `technician` and `installation`: 30-day sliding expiry, so a technician scanning a QR sticker in a basement is not asked to log in each time ([ADR-018](DECISIONS.md#adr-018)).
  - Better Auth cookie cache and its own refresh are disabled. Expiry, sliding and the idle limit are ours (`checkSession` in `identity/engine`, applied by `actorForSession` on every request, which deletes an expired or idle session); activity is written at most every 5 minutes ([ADR-040](DECISIONS.md#adr-040)). A deactivated user or a service account gets no session and no actor.
  - Cookies are `lift.session_token` (`__Secure-lift.session_token` over HTTPS). `proxy.ts` only checks that the cookie is present to redirect to the login page; the server layout and every service check the session for real.
- Login rate limiting (database storage, `identity.rate_limit`):
  - per IP (Better Auth limiter): `/sign-in/email` and `/sign-in/phone-number` 5 per 15 minutes, `/request-password-reset` 3, `/reset-password` 10, other auth routes 100 per minute;
  - per account, whatever the IP: 10 sign-in attempts per 15 minutes for one email or phone number (key `acct:` + sha256, so no address is stored). A wrong-password flood can lock one account out for 15 minutes; accepted for an internal tool.
  - The client IP comes from `X-Forwarded-For`, so the edge proxy must overwrite that header ([DEPLOYMENT.md](DEPLOYMENT.md#9-network-exposure-and-monitoring)); the per-account limit holds even if it doesn't.
- The `next` parameter after login only accepts a path on this site (`platform/http/safeNextPath`, checked again after dot-segment normalization).
- Admin impersonation is disabled.

## 2. Authorization model

Role = department (one per user). Built-in roles: `global_admin`, `admin`, `management`, `accounting`, `servicing`, `technician`, `projects`, `installation`, `sales`, `legal`, `procurement`.

Custom roles ([ADR-045](DECISIONS.md#adr-045), `identity/service/roles.ts`): a user with `identity.role.manage` (sensitive; only `global_admin` by default) creates roles with names in ro, ru and en and a sign-in class, and edits any role's permissions and sign-in class at `/admin/roles`. Rules: `global_admin` always holds every permission and can't be edited (`role_locked`); nobody edits the role they hold (`self_change`); every role keeps `identity.self.manage` and `register.read`; a change that leaves nobody able to manage users is refused (`last_admin`); a built-in role can't be deleted (`role_builtin`) and a custom role only when no user, deactivated ones included, holds it (`role_in_use`). Every change writes an audit row (`identity.role.create|update|delete`, with added, removed and sensitive permissions) and emits `identity.role.changed.v1`; holders get the new permissions on their next request. A plain user manager (`identity.user.manage` without `identity.role.manage`) can't give, take, deactivate or reactivate the Global Admin role, nor grant or remove `identity.role.manage` (`role_locked`); overrides never apply to a Global Admin, whose actor gets every permission from code; at least one active Global Admin with a password must remain (`last_admin`). In the database, `lift_app` may update only a role's sign-in class and names, and a trigger (`identity.guard_role_write`) stops it creating or deleting built-in roles and touching the Global Admin role or its permissions. Sign-in classes: `office_idle` (7 days, 12 h idle limit), `office` (7 days), `field` (30 days).

Effective permissions:

```
effective(user) = (rolePermissions(user.role) ∪ activeGrants(user)) \ activeRevokes(user)
```

A revoke always wins. Grants and revokes can carry `expires_at` (for holiday cover).

Permission catalog (MVP, extendable per module):

| Permission | Meaning | Default roles |
|---|---|---|
| `identity.user.manage` (sensitive) | create users, set role, grants/revokes | admin |
| `identity.role.manage` (sensitive) | create roles, edit any role's permissions and sign-in class (ADR-045) | (Global Admin only) |
| `identity.self.manage` | change one's own profile, language, theme, table preferences and saved views (own rows only: the service takes the user from the session, never from the input; at most 20 views per table and 200 table and view rows per user; values validated by Zod and capped at 12 KB, the database checks 16 KB) | all roles |
| `audit.read` | view audit history | admin, management, accounting |
| `register.read` | view register | all staff roles |
| `register.client.write` | create/edit clients | admin, accounting, servicing, sales |
| `register.building.write` | create/edit buildings | accounting, servicing |
| `register.building.set_type` (sensitive) | change residential/commercial (affects VAT) | accounting |
| `register.elevator.write` | create/edit elevators | servicing, installation |
| `register.contract.write` | contracts and coverage | accounting, legal |
| `register.fee.write` (sensitive) | set monthly fees | accounting |
| `register.import` | bulk import | admin, accounting |
| `servicing.read` | view idle periods, parts and elevator history | servicing, accounting, management, technician, installation |
| `servicing.idle.write` | record idle periods | servicing, technician |
| `servicing.idle.confirm` | confirm/reject idle periods; also needed to end, reject or replace a confirmed period (built M2 phase 2) | servicing |
| `servicing.parts.write` | record spare parts (a price is kept only from someone with `billing.read` or `servicing.parts.approve`) | servicing, technician |
| `servicing.parts.approve` | approve parts for billing | servicing |
| `servicing.log.write` | add service visits, notes and files to an elevator's history | servicing, technician, installation |
| `register.qr.manage` | issue, print and rotate elevator QR stickers | admin, servicing |
| `billing.read` | view statements, amounts and receivables; also shows fees in the register (seeded in M1) | accounting, management |
| `billing.receivables.read` | view which clients have paid, partial or overdue amounts, without statement detail | servicing |
| `admin.jobs.read` | view any background job's progress | admin |
| `billing.statement.generate` | generate drafts | accounting |
| `billing.statement.approve` (sensitive) | approve statements; with `billing.statement.generate` and `sales.contract.read` also issue a due milestone's statement and invoice (M8 phase 2, `/billing/milestones`) | accounting |
| `billing.statement.correct` (sensitive) | create corrections | accounting |
| `billing.statement.manual_line` (sensitive) | add manual lines | accounting |
| `billing.efactura.upload` | push drafts to e-Factura | accounting |
| `billing.payment.write` | record/allocate payments | accounting |
| `billing.period.close` | close month | accounting |
| `billing.period.reopen` (sensitive) | reopen a closed month | accounting (chief) via grant, management |
| `billing.vat_rule.write` (sensitive) | add dated VAT rules (built M2 phase 1: a new rule ends the current one; never in or before a closed month); listing them needs `billing.read` | accounting |
| `billing.export` | download exports (XLSX, e-Factura XML); marking invoices exported needs `billing.efactura.upload` (ADR-056) | accounting, management |
| `billing.email.send` | email approved statements (PDF) and invoice references to clients, resend; the sent-mail log needs `billing.read`; gets the bell when a document email fails (built M8 phase 3, ADR-061) | accounting |
| `admin.integrations.manage` (sensitive) | rotate e-Factura/bank credentials | admin |
| `projects.read` | see projects, boards, tasks, files and the project history (built M4 phase 1, ADR-058) | every built-in role except technician |
| `projects.task.work` | move, finish, reopen and attach files to tasks assigned to oneself, or to one's role with no person named; comment on any task of an open project; hide one's own comments; upload project files (purpose `projects.files`) (built M4 phase 2) | as `projects.read` |
| `projects.task.write` | create, edit, assign, move and cancel any task, hide any comment, attach files to the project itself (built M4 phase 2) | projects, installation, management, admin |
| `projects.manage` | create and edit projects, move a stage forward or back (with a reason), hold, resume, cancel (with a reason) | projects, management, admin |
| `procurement.read` | see purchase requests and suppliers (M4 phase 5), including a request's project link, note and supplier contacts with IDNO, phone and email (no `projects.read` needed for that; project numbers, elevator labels and staff names on the pages still need `projects.read`, `register.read` or the staff list's permission) | procurement, projects, servicing, installation, accounting, management, admin |
| `procurement.request.create` | create a purchase request, send an approved spare part to procurement together with `servicing.parts.approve`; without it the approval switch "Order Through Procurement" is off (M4 phases 5 and 6) | procurement, projects, servicing, installation, management, admin |
| `procurement.manage` | order, receive and cancel requests; suppliers (M4 phase 5). A requester may withdraw their own request while it is new; someone else's request answers 404 | procurement, admin |
| `bank.read` (sensitive) | view own bank accounts, statement imports, bank lines and their matches; debits show salaries and personal accounts (built M3 phase 1, ADR-057) | accounting, management, admin |
| `bank.import` | upload and commit bank statement files | accounting, admin |
| `bank.match` | confirm, reject or reverse a client match, match by hand (recording or voiding the payment also needs `billing.payment.write`; category suggestions also need `bank.expense.assign`). Built M3 phase 6: the `bank.match` job writes suggestions as the worker (`bank.match`, `billing.read`, `register.read`, audited as the worker) and applies rule 1 on the committer's behalf with their current permissions (audited as them); billing refuses to void a bank payment outside `reverseMatch` (`bank_payment`). `register.findClientsByPayer` needs only `register.read` and is called only from bank matching | accounting |
| `bank.expense.assign` | give a bank line an expense category, or clear it | accounting |
| `bank.settings.write` | own bank accounts, expense categories and counterparty rules | accounting |
| `sales.read` | see the sales board, opportunities (with prospect contacts, estimates and lost reasons), vendor specification requests, sales files and the opportunity history (built M6 phase 1, ADR-059) | sales, legal, management, admin |
| `sales.write` | create leads, edit, qualify, move, lose and reopen any opportunity, reassign its owner (to a holder of `sales.write`), request, receive and cancel vendor specifications and attach files (upload purpose `sales.files`). The sales team shares the board, so this is not limited to one's own opportunities; every change is audited | sales, management, admin |
| `sales.offer.approve` (sensitive) | approve or return an offer and set payment milestones (built M6 phase 4). The holder may approve an offer they submitted themselves (one manager approves at this size; `submitted_by` and `decided_by` are both kept and audited; ADR-059) | management |
| `sales.contract.read` | see sales contracts (`/sales/contracts`) and payment milestones (`/billing/milestones`) (built M6 phase 7). Without `sales.read` the list shows the offer number instead of the opportunity title (titles often name the client); client names need `register.read`, project links `projects.read` | sales, legal, accounting, management, admin |
| `sales.contract.register` | register a sales contract (also needs `register.contract.write`; built M6 phase 7, idempotent action, a taken number is 409) | legal |
| `sales.milestone.write` (sensitive) | change payment milestones (label, amount, a dated milestone's future date) before they are due or invoiced, with a reason; amounts keep adding up to the contract total (built M8 phase 2, `/sales/contracts` "Edit Milestones") | management |
| `reporting.overview.read` (sensitive) | the management overview (M7); each card also needs its source module's read permission, each open-problem count the permission of the list it links to (parts: `servicing.parts.approve`, offers: `sales.offer.approve`), the forecast `billing.read`, `bank.read` and `sales.contract.read` together | management (Admin lacks most source permissions; the Global Admin can grant it) |
| `reporting.refresh` | refresh the overview's data on request (M7); audited; not queued within a minute of the last run or request (advisory lock), and the job runs once for a burst | management |
| later: `intake.*`, `reports.*`, `payroll.*` | per module | per module |

User administration rules (M1 phase 6, `identity/service/users.ts`):
- A grant, revoke or removal may carry a reason (optional since 2026-12-12, [ADR-042](DECISIONS.md#adr-042); up to 500 characters, kept on the row and in the audit row, which also marks sensitive permissions). Who changed what and when is always audited. An optional last day is a Chișinău date; it must not be in the past and the override stops at midnight after it.
- Nobody changes their own role or grants themselves a permission (`self_change`): a second manager does it, and both appear in the audit. Revoking one's own permission and editing one's own name, phone and language are allowed.
- At least one active user who has set a password must keep `identity.user.manage` for good (from the role or a grant without expiry, and no active revoke). An invited user doesn't count. A role change, revoke, removed grant or deactivation that would leave none is refused with `last_admin`; these changes take one advisory lock, so two at once can't both pass.
- Deactivation deletes the user's sessions in the same transaction; reactivation does not restore them. A set-password link can be re-sent only while no password is set; it is only queued (outbox), and a link whose user is deactivated meanwhile is refused at use.
- The audit row of a profile edit records whether a phone number is set and whether it changed, never the number.
- The admin pages return 404 without `identity.user.manage`; the services check again.

`global_admin` ([ADR-043](DECISIONS.md#adr-043)) holds the union of every other role's defaults, computed in `roleDefaults`, so it is not listed in the table above and follows any change to it; the first admin created by `pnpm admin:create` is a global admin. Note the separation of duties: `admin` manages users and integrations but does not approve money documents by default. Max can be given `management` plus a grant of `identity.user.manage`.

## 3. Enforcement

```ts
// platform/actor.ts
export type ActorContext =
  | { kind: 'user'; userId: string; role: string; permissions: ReadonlySet<string>; locale: 'ro' | 'ru' | 'en'; requestId: string; ip?: string }
  | { kind: 'system'; name: `worker:${string}`; permissions: ReadonlySet<string>; onBehalfOf?: string; requestId: string };

export function can(ctx: ActorContext, permission: PermissionCode): boolean;
export function authorize(ctx: ActorContext, permission: PermissionCode): void;   // throws Forbidden -> 403 problem
```

- `PermissionCode` is a TypeScript union generated from `modules/*/permissions.ts`, so typos fail typecheck.
- Every exported service and query function calls `authorize` first. UI hides controls using the same `can`, but hiding is cosmetic.
- Permissions are loaded once per request (`React.cache`) from the database. No caching across requests; the cost is one indexed query.
- A Vitest "permission coverage" test imports every module's public API and asserts each exported mutating function rejects an actor with no permissions.
- **Row-level considerations**: MVP has no row-level restrictions; all staff with `register.read` see all clients. Planned exceptions: technicians only see elevators and tasks assigned to them (M4/M5, via a scoped query helper, not Postgres RLS), but any staff member may still open any elevator by scanning its sticker (OQ-26); `payroll.*` data (M8) restricted to explicit grants. Postgres RLS is not used: one application role, authorization in the service layer, simpler to test.

## 4. Admin UI

`/admin/users`: list, create, deactivate, set role, reset 2FA; per-user permission matrix showing role default, override (grant/revoke), reason and expiry, with the effective result. Sensitive grants are marked in the audit row (the 2FA-within-15-minutes step-up returns with 2FA, [ADR-036](DECISIONS.md#adr-036)). Resetting 2FA appears only once 2FA exists. All changes emit `identity.permissions.changed.v1` and audit rows.

## 5. Telegram user linking (M5)

User opens Profile, clicks "Link Telegram", gets a one-time code (valid 10 minutes) and a deep link `t.me/<bot>?start=<code>`. The bot receives `/start <code>`, stores `telegram_link(user_id, telegram_user_id, linked_at)`. Messages in the field group from unlinked Telegram users are stored but flagged and cannot produce suggestions until linked. Unlinking is immediate from the admin UI.

## 6. Service accounts for jobs

The worker runs handlers with a `system` actor per job family (`worker:billing`, `worker:efactura`, `worker:bank`, `worker:intake`) holding only the permissions it needs, declared in `worker/actors.ts`. When a user triggered the job, `onBehalfOf` is set and recorded in the audit log. M1 phase 4: M6 phase 6: `worker:projects.from-offer` holds `projects.read` and `sales.read` and creates the project on the approver's behalf with their current permissions (it reads the contract from sales instead of trusting the event payload); `worker:sales.milestones-due` holds `sales.contract.read` and `billing.read` (to reach accounting); `worker:projects.contract-registered` holds `projects.read` and closes the Legal task as the registering user (`done_by`, in the audit row). `worker:sales.link-project` holds `sales.write` but only sets a contract's project once, which a trigger ties to the project made for it (a narrower permission was judged not worth it). `worker:notifications.deliver` and `worker:notifications.sweep` hold no permissions; they only send queued deliveries and audit the outcome. The worker connects as `lift_app` with no DDL, and in `pgboss` it can't add, change or drop queues ([DATABASE.md](DATABASE.md) section 10). Auth emails: the link is sealed per row (AES-256-GCM, context `delivery:<id>`) and never enters the outbox payload, a log line or `last_error` (an unreadable secret is reported as "delivery secret unreadable"); the SMTP adapter requires TLS except towards a local catcher (Mailpit) and times out within 30 s; email is plain text only ([ADR-039](DECISIONS.md#adr-039)). In-app notifications (M2 phase 9, ADR-053): a template fixes its recipients (holders of one permission, resolved with the same rule as a session, Global Admin included, revoked and deactivated users excluded) and a strict data shape (ids, months, counts, event types; never personal data or secrets); the sender must hold the permission. Each user lists and marks read only their own rows (`user_id` from the session). The worker actors `worker:billing.refresh` and `worker:outbox.relay` hold `billing.statement.generate` and `admin.jobs.read` for this. e-Factura (M2 phase 10, [ADR-054](DECISIONS.md#adr-054)): the worker actor `worker:efactura` holds only `billing.efactura.upload` and acts on behalf of the requesting accountant; claims, `unknown` outcomes and retries are operational state on `efactura_submission` (not audited), while the request, a created draft, a failure and a status change from e-Factura are audited. External API clients (if 1C or others ever call `/api/v1`) get a `user` row with `is_service_account = true`, a hashed API key, no password, and explicit grants only.

---

## 7. Security controls

| Area | Control |
|---|---|
| Transport | The edge proxy (Caddy on a plain VPS, or the deployment platform's proxy) terminates TLS (Let's Encrypt), HTTP to HTTPS redirect; the app sends HSTS (`max-age=31536000; includeSubDomains`), TLS 1.2+ |
| Headers | Set by the app, so they do not depend on the edge proxy. Since M0 `next.config.ts` sends `nosniff`, `Referrer-Policy`, `X-Frame-Options: DENY`, HSTS, `Permissions-Policy` and a CSP with `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'` on every route. From M1 phase 5 `proxy.ts` sends a per-request nonce CSP (`script-src 'self' 'nonce-…' 'strict-dynamic'`, built by `platform/http/buildCsp`; the nonce reaches next-themes through the `x-nonce` request header). Since M2 phase 3 the page CSP adds the storage's public origin (`S3_PUBLIC_ENDPOINT`, else `S3_ENDPOINT`; only an http(s) origin is accepted) to `img-src`, `media-src` (new, with `'self' blob:`) and `connect-src`, for direct uploads and photo and video display (ADR-022). `Permissions-Policy` allows camera and microphone for self |
| CSRF | Server actions: Next.js compares `Origin` with the request host (`X-Forwarded-Host` behind the proxy), so the reverse proxy must pass the real host; `serverActions.allowedOrigins` stays unset, because it only adds origins and never narrows the check (M1 phase 12 review). Better Auth: `trustedOrigins` pinned. Route handlers with cookie auth reject mutating requests whose `Origin` is not the app origin. `SameSite=Lax` cookies |
| Input validation | Zod at every boundary (actions, route handlers, imports, webhooks, LLM output, bank files). Drizzle parameterized queries only; raw SQL via `sql` template tag, never string concatenation |
| Output encoding | React escaping; PDF templates rendered server-side from escaped data; no `dangerouslySetInnerHTML` (lint rule) |
| AuthN/AuthZ | Sections 1 to 3; deny by default; 403 problems never reveal whether a resource exists for unauthorized callers (404 for foreign ids) |
| Rate limiting | Better Auth limiter for auth; app-level token bucket in `proxy.ts` (in-memory is acceptable with one app instance). Built in M1 phase 9 for `/api/v1` and the global search (`src/platform/http/rate-limit.ts`; the per-session class keys on the user, `searchRegisterAction` has its own 30 req/min bucket; `uploadImportAction` 10 uploads/min per user since phase 10; `/e/*` 30 scans/min per IP since phase 11); the client address comes only from the header named by `CLIENT_IP_HEADER` (`x-forwarded-for` behind Caddy, `x-real-ip` on Railway; `platform/http/client-ip.ts`), so a client-sent header can't choose its bucket; every server action spends one token of `actionLimiter` (120 a minute per user, 429 `rate_limited`) since M2 phase 12 (ADR-056); `proxy.ts` limits are still to come. Classes: `session` 120 req/min per session; `anonymous` 20 req/min per IP; `qr` 30 req/min per IP for `/e/*` (higher than anonymous because a technician may scan several stickers in a row before logging in); `webhook` 60 req/s. Each route's class is listed in [API.md](API.md) |
| Secrets | `.env` never committed; only `.env.example` is in Git. Production secrets as Docker secrets files (`/run/secrets/*`, mode 0400) or the deployment platform's secret store, loaded by `platform/env.ts` with Zod validation at startup. Repository secret scanning (gitleaks in CI). Secrets are never pasted into issues, PRs or AI sessions. Deploy credentials are least-privilege ([DEPLOYMENT.md](DEPLOYMENT.md#8-build-deploy-and-rollback)) |
| Integration credentials | e-Factura API user password, Salt Edge/aggregator credentials, ElevenLabs and Anthropic keys stored in `platform.integration_credential`, encrypted with AES-256-GCM using a master key from a Docker secret (`key_version` enables rotation). Admin rotates them in the UI without redeploy (SFS has already force-rotated API accounts once) |
| e-Factura (M2 phase 10) | API username and sealed password saved by `admin.integrations.manage` holders (context `integration:efactura`); the form never shows the password again and the audit row records only `passwordChanged`. The endpoint must be `https` on `fisc.md` or `sfs.md` (or a subdomain), without user info or port, checked in the form and again in the adapter before every call (SSRF). The SOAP client follows no redirects, times out after 30 s, reads at most 5 MB, and puts the password only in the WS-Security header of a TLS request. Control characters are stripped from every text value before the XML is built. The fake gateway is refused in production unless `EFACTURA_ALLOW_FAKE=1`. Duplicate drafts are prevented by search-before-retry and claim fencing (ADR-054) |
| Money limits (M2 phase 12) | One priced line (manual line, spare part) is at most 10,000,000 lei, checked in the schema and again when a part is approved with a price; the database keeps paid totals, live versions, numbering, closed months and VAT rules consistent (migration 0029, ADR-056); `pnpm billing:reproduce` proves stored statements still match their inputs |
| Payments (M2 phase 11) | Recording and allocating are idempotent actions (one key per attempt, a double submit records one payment); a payment is never edited or removed, only voided with a reason or its allocations reversed, enforced by triggers as well as services; allocations can't cross clients (composite FKs) or exceed the payment (deferred trigger under a payment lock); every record, allocation, reversal and void is audited. Servicing sees receivables through `billing.receivables.read` only (no payments, no statement lines). The nightly drift check runs as worker actor `worker:billing.check` with `billing.read` and `admin.jobs.read` ([ADR-055](DECISIONS.md#adr-055)) |
| TPP / client certificates | If a direct Berlin Group connection is ever used, the QSealC/TPP private key and certificate are mounted as Docker secrets into the worker only, never stored in the database or object storage, never readable by the app container. Same for MSign client certificates (M8) |
| File uploads | Limits by type (web): XLSX/CSV 10 MB (M1); bank statement XML 5 MB (M3 phase 4: the bytes must start with an XML declaration, the parser refuses DTDs and entities, at most 5,000 lines; the stored file is read again at commit; upload, parse, failure, commit request and commit are audited; any `bank.import` holder may commit any import, by design for this internal tool; known gap: the import `preview` keeps counterparty names, IBANs and IDNOs, readable only with `bank.read`, with no retention sweep yet); images JPEG, PNG, WebP, HEIC 20 MB, PDF 20 MB, video MP4/MOV 200 MB ([ADR-018](DECISIONS.md#adr-018)) (M2); Telegram media up to 2 GB only via the local bot-api server (M5). MIME sniffed with magic bytes (`file-type`), extension allowlist, filenames never used as object keys. `upload_status` becomes `verified` after size, SHA-256 and magic-byte checks; before M5 `scan_status` is then `skipped` and the file is downloadable; from M5 ClamAV must report `clean` ([ADR-023](DECISIONS.md#adr-023)). XLSX parsed in the worker with row and column caps. Built M1 phase 10: before any XLSX is stored or parsed, `platform/spreadsheet/checkZipArchive` reads the zip directory and inflates each entry with a hard output cap (at most 500 entries, 80 MB per entry, 150 MB in all, compression ratio 300), refusing zip bombs with `file_archive_unsafe`; then at most 5 000 rows a sheet and 60 columns. `exceljs` pulls `unzipper`, pinned to 0.12.5 by a pnpm override (Zip Slip advisory; we never extract to disk). Committed import rows keep no cell values (`raw` is emptied). Known gaps (phase 12 / Phase 5): the Next.js server-action body limit is raised globally to 11 MB for the upload; any `register.import` holder can read any batch and its file; uncommitted batches and original files have no retention sweep yet; S3 must use https in production (`S3_ENDPOINT`) **Built M2 phase 3 (direct uploads, [ADR-022](DECISIONS.md#adr-022)):** the type comes from an extension allowlist per purpose and the size limit per type is checked before anything is signed; the presigned PUT (15 minutes) signs the content type and the exact length, so the storage refuses other bodies (checked on RustFS); the browser writes only under `incoming/`; the worker copies to the final key and checks that copy (size, the SHA-256 the browser declared, magic bytes against the type), so the checked bytes are the served bytes; a rejected file's objects are deleted. Only the uploader can complete, poll or attach a file; a file belongs to one service log entry. Downloads: `GET /api/v1/files/{id}` checks the owning module's read permission (any holder of `servicing.read` reads every servicing file; downloads are not audited) and redirects to a 10-minute presigned GET with the stored type and an RFC 6266 disposition (images and video inline, PDF attachment; no SVG or HTML is accepted). Limits: the check is queued once per file; at most 30 pending files per user (`429 upload_too_many_pending`); the worker rejects pending files older than an hour and deletes their bytes. The upload JSON routes require the app's `Origin`. Known gaps: the storage's responses carry no `nosniff` header (the type is forced and the allowlist has no active content); the browser hashes the whole file in memory (Web Crypto, https or localhost only) |
| QR stickers | Token is an unguessable identifier, never a credential: every scan needs a session and passes `can()`. Revoked tokens show no elevator data. `/e/*` uses the `qr` rate-limit class. Opening the page needs `register.read`; the history needs `servicing.read`. Scans are logged in `servicing.qr_scan`; location is not collected ([ADR-018](DECISIONS.md#adr-018)). Built M1 phase 11: tokens are 80 bits from `crypto.randomBytes`; `/e/*` is skipped by `proxy.ts` and limits 30 scans/min per client IP before any session lookup; a logged-out scan sees only the login page with the sticker hint and `SERVICE_PHONE`; replaced, unknown and forbidden scans show a fixed page with no elevator data; the encoded URL is shown only to `register.qr.manage`. Label HTML escapes all register text and loads nothing external; Gotenberg is internal only (no published port in production; locally bound to 127.0.0.1). The sheet is a form POST with an Origin check, since it marks tags printed. Rate-limit keys use the first `X-Forwarded-For` entry, so the Phase 5 reverse proxy must overwrite that header, not append to it (DEPLOYMENT.md) |
| Object storage | Buckets private; downloads via `/api/v1/files/{id}` which authorizes (per owning module, `fileAccess` in the composition root: statement PDFs need `billing.read`; project and task files need `projects.read`, so any holder reads every project's files, by design for this internal tool) then redirects to a 5-minute presigned URL; `Content-Disposition: attachment` for non-image types. storage console not exposed publicly |
| Encryption at rest | VPS disk encryption where the provider supports it, otherwise LUKS on the data volume; backups encrypted client-side by pgBackRest (`repo1-cipher-type=aes-256-cbc`) and `restic` for object storage before leaving the host |
| Database roles | Four least-privilege roles, defined in [DATABASE.md](DATABASE.md) section 10. The app role cannot run DDL or change audit rows. Postgres listens only on the internal Docker network |
| Audit | Section 8 |
| Logging hygiene | pino redaction (`src/platform/logger`, removed at any depth up to four levels, errors included) of `password`, `newPassword`, `currentPassword`, `token`, `accessToken`, `refreshToken`, `secret`, `apiKey`, `authorization`, `cookie`, `set-cookie`, `ciphertext`, `credentials`; IBAN masked to country code and last four (`maskIban`); Sentry `beforeSend` scrubs request bodies and PII; no transcripts or voice content in logs |
| Dependencies | Renovate weekly, `pnpm audit` in CI, pinned base images with digest, `docker scout`/Trivy image scan in CI |
| LLM and STT (M5) | Only transcript text and candidate elevator labels/addresses sent to the LLM; no client IDNO/IBAN/contacts. Output validated by Zod and never auto-applied (human confirmation). Prompt-injection risk from message content is contained because the LLM has no tools and its output is a suggestion. Providers' data-processing terms (no training on API data, retention) to be reviewed |
| Data protection | Moldova's Law No. 195/2024 on personal data protection, aligned with the GDPR, is assumed to apply (**to be verified with a lawyer**, including its entry-into-force dates and registration duties with the national data protection authority). Measures: records of processing (staff, client contacts, Telegram media of staff), data minimization, role-based access, retention schedule, data subject request procedure (export + anonymize), DPAs with processors (hosting, Sentry, ElevenLabs, Anthropic, email), and a cross-border transfer assessment for non-Moldovan processors |
| Data residency | **Not chosen yet.** The hosting location is decided in Phase 5 after a lawyer confirms what Law 195/2024 requires for storage in and transfers out of Moldova (OQ-10): a Moldovan data centre if local storage is required, otherwise an EU one. Backups go to a second provider under the same rule. The Docker deployment is portable either way ([ADR-028](DECISIONS.md#adr-028), [DEPLOYMENT.md](DEPLOYMENT.md#10-hosting-selection-phase-5)) |
| Backup and restore | Encrypted off-site backups with RPO 5 minutes and RTO 4 hours, and a monthly restore drill; details in [DEPLOYMENT.md](DEPLOYMENT.md#7-backups-and-restore) |
| Dev-only surfaces | `/ui-preview` and its mock data are excluded from production builds and checked in CI ([ADR-030](DECISIONS.md#adr-030)) |

---

## 8. Audit logging

- **What is written:** every mutating service call writes one `audit.audit_log` row in the same transaction: actor (user, system job or Telegram), `on_behalf_of` for jobs a user triggered, action (permission-style verb), entity type and id, before/after diff, reason, request id, IP and user agent. Logins, failed logins, 2FA changes, permission changes and every export are audited too.
- **Integrity:** the app role has `INSERT` and `SELECT` only on the audit table; nobody updates or deletes audit rows through the application.
- **Who reads it:** `audit.read` (admin, management, accounting by default). Each entity page shows its own history (built M1 phase 12 for client, elevator, contract and user: action, who, when and reason; names through `identity.userNames`, also `audit.read`; before and after values stay off the card); `/admin/audit` searches across entities (later).
- **Not audited:** a user's own interface preferences and saved views (`identity.user_preference`); they are settings, not business records. The user's language (`user.locale`) is audited (`identity.user.locale`), because it also decides the language of their emails.
- **What is never in it:** passwords, tokens, full IBANs in diffs (tail-masked), voice or transcript content.
- **Retention:** indefinite for financial entities; 3 years for login events *(to verify with the accountant and lawyer, OQ-10)*.
- **Schema:** [DATABASE.md](DATABASE.md) section 6.

## 9. Security checklist for every change

- [ ] New mutation: permission added to `modules/<m>/permissions.ts`, `authorize` called first, audit row written, permission coverage test passes.
- [ ] New endpoint: Zod input schema, problem+json errors, `Idempotency-Key` on POST, rate limit class chosen ([API.md](API.md)).
- [ ] New file input: size limit, magic-byte check, private bucket, download through `/api/v1/files/{id}`.
- [ ] New integration: credentials in `platform.integration_credential` or Docker secrets, never in env files committed to Git; adapter has a fake.
- [ ] New personal data field: purpose noted in the records of processing, redacted in logs, included in data subject export and anonymization.
- [ ] Run the `ecc:security-review` skill or the `ecc:security-reviewer` agent before merging anything that touches auth, money, files or integrations.
