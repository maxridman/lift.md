# Database

*Owner of: schema, relationships, constraints, indexes and migration strategy. Module boundaries and the reasons behind these rules are in [ARCHITECTURE.md](ARCHITECTURE.md) section 4 and [DECISIONS.md](DECISIONS.md). Status: designed, not yet migrated. The SQL below is the target DDL; Drizzle schema files in `src/modules/<m>/db/schema.ts` must produce it, and constraints Drizzle can't express go in hand-written migrations.*

## 1. Conventions

- PostgreSQL 17, one schema per module, extensions: `btree_gist`, `citext`, `pg_trgm`, `pgcrypto`. M1 schemas (migration `0001`): `identity`, `register`, `servicing`, `documents`, `notifications`, `audit`, `platform`, plus `companydir` (migration `0053`, [ADR-046](DECISIONS.md#adr-046), [ADR-062](DECISIONS.md#adr-062)), `tenders` (migration `0097`, [ADR-095](DECISIONS.md#adr-095)) and the later module schemas; each is declared with `pgSchema()` in its module's `db/schema.ts` (`platform` in `src/platform/db/schema.ts`).
- Primary keys: `uuid` v7 generated in the application (time-ordered, index friendly). Better Auth is configured to generate uuid ids so `user.id` is `uuid` too.
- **Money: `bigint` bani** (1 MDL = 100 bani), column suffix `_bani`, `CHECK` constraints for sign. No floats anywhere. TypeScript reads and writes money columns as `bigint` (Drizzle `bigint({ mode: 'bigint' })`) everywhere in the domain; a value becomes a JSON `number` only at the HTTP/action edge, through `platform/money` with a `Number.isSafeInteger` guard ([ADR-021](DECISIONS.md#adr-021)). Aggregates (`sum()`) are cast to `bigint` in SQL.
- **Quantities**: `numeric(12,3)`. **Rates**: integer basis points (`rate_bp`, 2000 = 20%).
- Currency: `char(3) DEFAULT 'MDL' CHECK (currency = 'MDL')` on payment tables only, to make a future change explicit.
- Business dates are `date`; instants are `timestamptz`; the business timezone is `Europe/Chisinau`. Periods are `daterange` in canonical `[lower, upper)` form; open-ended periods have `upper = NULL` (infinity).
- **Audit columns:** every mutable table has `created_at`, `created_by`, `updated_at`, `updated_by` (FKs to `identity."user"`, which is never hard-deleted), added by a shared Drizzle helper `auditColumns()`. To keep the DDL readable some tables below omit them; the helper adds them anyway. Append-only tables (`audit_log`, `qr_scan`, `outbox`, `processed_event`) have only a creation timestamp. `updated_at` is maintained by a `BEFORE UPDATE` trigger, not only by the ORM.
- **Foreign keys:** `ON DELETE NO ACTION` everywhere. Every column pointing at a user (`*_by`, `author_id`, `user_id`, `actor_id`) or a file (`*_file_id`) has an FK to `identity."user"` or `documents.file`, even where the DDL below shortens it to `uuid`. Cross-schema FKs are written in hand-written SQL migrations, not with Drizzle `.references()`, so module schema files never import another module's tables ([ADR-002](DECISIONS.md#adr-002)). FKs to tables of later milestones (`bank_transaction_id`, `procurement_request_id`, `source_ref`) are added by that milestone's migration.
- **Ranges:** every `daterange` has a bounded lower end (`NOT lower_inf(...)`).
- **Business date:** every app and worker connection sets `TimeZone = 'Europe/Chisinau'` (`poolConfig` in `src/platform/db`), so `current_date` is the Moldovan date; services still pass the business date explicitly where it matters (overdue, period lock). A role setting would not do: `ALTER ROLE lift_app SET` doesn't reach login users that only inherit the group role, and database settings aren't copied with a template.
- **Hashes:** `text CHECK (x ~ '^[0-9a-f]{64}$')` for sha256 values (shown as `char(64)` below for brevity).
- **Soft delete policy**:
  - Register entities: `archived_at` (never hard-deleted once referenced by a contract or statement; archived rows are hidden from pickers).
  - Servicing records: `deleted_at`, allowed only while the period is unlocked.
  - Financial documents (statement versions, payments, allocations, submissions): never deleted; use status `cancelled`/`superseded` or `voided_at`/`reversed_at`.
  - Audit log and outbox: append-only.
  - Personal data erasure (data subject requests): anonymize contact fields in place; keep financial records as required by accounting law (retention period to be verified with the accountant).

## 2. Identity

Better Auth manages `identity.user`, `session`, `account`, `verification` (its core schema with uuid ids, written as Drizzle in `src/modules/identity/db/schema.ts`, migration `0005`); and the two-factor plugin's `two_factor` (migration `0059`, [ADR-068](DECISIONS.md#adr-068): one row per user created at the first code, no secret while only email codes exist, just `failed_verification_count` and `locked_until`). `user.two_factor_enabled boolean NOT NULL` is set by the trigger `user_two_factor_from_role` from the role's `requires_2fa` on every insert and update, and `role_two_factor_to_users` carries a role change to its users; nobody writes it directly. `user.two_factor_channel text NOT NULL DEFAULT 'email'` (`email` or `sms`, migration `0064`, [ADR-069](DECISIONS.md#adr-069)) may be `sms` only with a verified phone (`user_two_factor_sms_phone_ck`); the trigger `user_phone_changed` resets `phone_number_verified` and the channel when the number changes. Phone check codes live in `verification` (identifier `phone-check:<userId>`, value `<sha256>:<tries>:<phone>`). `user` also has the phone-number plugin's `phone_number text UNIQUE CHECK (~ '^\+[1-9][0-9]{6,14}$')` (E.164) and `phone_number_verified` ([ADR-037](DECISIONS.md#adr-037)), and our own fields: `role_code text NOT NULL REFERENCES identity.role(code)`, `locale text NOT NULL DEFAULT 'ro' CHECK (locale IN ('ro','ru','en'))` ([ADR-026](DECISIONS.md#adr-026)), `is_service_account boolean NOT NULL DEFAULT false`, `deactivated_at timestamptz` (a deactivated user has no actor, even with a live session). `email` is `citext UNIQUE`. `session.origin text NOT NULL DEFAULT 'password' CHECK (origin IN ('password','telegram'))` (migration `0068`, [ADR-066](DECISIONS.md#adr-066)) says how the session was opened; a `telegram` session lasts 24 hours (session policy). `session.remember boolean NOT NULL DEFAULT false` (migration `0100`, ADR-045 amendment 2026-12-19) is true when "Remember this device for 30 days" was ticked and kept, which only an `office` role's password sign-in does. `lift_app` may `DELETE` sessions, verifications and overrides (migration `0006`) and the user's own preference rows (migration `0012`; a test checks the full list of tables with DELETE). `identity.rate_limit (id uuid PK, key text UNIQUE, count int, last_request bigint)` is Better Auth's limiter table (migration `0008`); per-account sign-in keys (`acct:` + sha256 of the identifier) share it. Better Auth reads and writes `user` through `authUser` (`identity/db/auth-tables.ts`), a second Drizzle table over the same `identity."user"` with only its own columns, so it never sees `role_code`. Every column of both user tables names itself explicitly: Drizzle caches implicit column names per table name, and two tables called `user` collide.

**Built in M1 phase 3 (differs from the first design):** `role` and `permission` hold no display names or descriptions; those are user-facing strings and come from next-intl (`roles.<code>`, `permissions.<code>`), per CLAUDE.md. `user_permission_override.reason` is nullable since migration `0013` (optional reason, ADR-042) with `CHECK (reason IS NULL OR length(trim(reason)) >= 1)`. Cross-schema FKs to `identity."user"` (audit actor and on-behalf-of, outbox actor, idempotency actor, integration credential rotated_by) are in migration `0006`.

```sql
CREATE TABLE identity.role (
  code          text PRIMARY KEY CHECK (code ~ '^[a-z_]+$'),   -- 'accounting','servicing','admin',...
  requires_2fa  boolean NOT NULL DEFAULT false                 -- from REQUIRES_2FA in catalog.ts (ADR-068)
);

CREATE TABLE identity.permission (
  code          text PRIMARY KEY CHECK (code ~ '^[a-z_]+(\.[a-z_]+)+$'),
  module        text NOT NULL,
  sensitive     boolean NOT NULL DEFAULT false,  -- marked in the audit row (the granter passed 2FA at sign-in, ADR-068)
  explicit_only boolean NOT NULL DEFAULT false   -- 0050 (ADR-061): held only through a grant; trigger
                                                 -- role_permission_explicit_only refuses it in any role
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

-- Profile photos (ADR-120, migration 0130; DELETE granted): engine/photo.ts checks the picture, user.image holds its address.
CREATE TABLE identity.user_photo (
  user_id     uuid PRIMARY KEY REFERENCES identity."user"(id),
  jpeg        bytea NOT NULL CHECK (octet_length(jpeg) BETWEEN 1 AND 150000),
  updated_by  uuid NOT NULL REFERENCES identity."user"(id),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- M1: per-user interface preferences and saved table views (docs/FRONTEND-ARCHITECTURE.md section 7).
-- M0 keeps the same values in the browser behind the same PrefsStore interface.
CREATE TABLE identity.user_preference (   -- built M1 phase 7 (migration 0009; 0012 grants DELETE and drops 0009's ON DELETE CASCADE)
  user_id     uuid NOT NULL REFERENCES identity."user"(id),
  scope       text NOT NULL CHECK (scope IN ('ui','table','view')),
  key         text NOT NULL CHECK (length(key) BETWEEN 1 AND 120),  -- 'theme'; DataTable id; '<table id>:<view name>'
  value       jsonb NOT NULL CHECK (pg_column_size(value) <= 16384), -- validated by a Zod schema per scope; never secrets or business data
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope, key)
);
```

Preferences are the user's own settings, not business records: writes go through `modules/identity/service/preferences.ts` (the actor changes only their own rows; the user id comes from the session) and are not audited ([SECURITY.md](SECURITY.md#8-audit-logging)). Keys: `ui`/`home` (start page arrangement, ADR-117), `ui`/`shell` (sidebar, density), `ui`/`theme`, `table`/`<DataTable id>`, `view`/`<DataTable id>:<view name>`. DataTable ids match `^[a-z][a-z0-9.-]{0,63}$`, so `:` and LIKE wildcards can't appear in them. Writes to one user's table and view rows take a per-user advisory lock (`pg_advisory_xact_lock(hashtext('identity.user_preference'), hashtext(user_id))`) so the limits (20 views per table, 200 table and view rows) hold under concurrent saves. Reads return at most 500 rows and re-validate every value; a corrupt row is ignored.

The permission catalog and role defaults are written from code (`src/modules/identity/catalog.ts`, codes in `src/platform/actor`) by `syncCatalog`, which `scripts/migrate.ts` runs in one transaction after every migration. Since migration `0014` ([ADR-045](DECISIONS.md#adr-045)) code is the source of truth for which permissions and built-in roles exist and for a built-in role's *starting* permissions only: a built-in role gets its code defaults when first written, later runs only add permissions that are new in code, `global_admin` always holds every permission but the explicit-only ones (payroll, [ADR-061](DECISIONS.md#adr-061); `syncCatalog` removes any role row naming one before seeding), and custom roles are never touched (except that unknown codes are removed). The database is the source of truth for role permissions (edited by the Global Admin) and for who has more or less (`user_permission_override`). `identity.role` also has `is_builtin`, `session_class` (`office_idle`, `office`, `field`; checked), `name_ro/ru/en` (required for custom roles, 1 to 80 characters) and `created_at`; custom role codes are `custom_` plus ten letters. `lift_app` may insert, update and delete roles and insert and delete role permissions; `identity.permission` stays code-owned.

## 3. Register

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
  lat numeric(9,6), lon numeric(9,6),                     -- the building's map pin (ADR-071); both or neither
  location_source text,             -- 'geocoded','manual','field','import' (migration 0069)
  location_precision text,          -- 'exact','house','street','locality'
  location_accuracy_m integer,      -- GPS accuracy from a phone, 0..100000
  location_set_at timestamptz, location_set_by uuid,          -- NULL by for the worker's lookup
  location_checked_at timestamptz, location_checked_by uuid,  -- NULL = "not checked" (grey pin)
  external_ref  text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL, updated_by uuid NOT NULL,
  archived_at   timestamptz
);
CREATE INDEX building_client_idx  ON register.building (client_id);
CREATE INDEX building_address_trgm ON register.building USING gin (address_line gin_trgm_ops);
CREATE INDEX building_pinned_idx ON register.building (id) WHERE lat IS NOT NULL AND archived_at IS NULL;
-- Checks: lat/lon both or neither, source+set_at with a pin, known source and precision,
-- checked only with a pin. One pin per building; its lifts share it. Setting a pin in the
-- office or from a phone applies at once and counts as checked (no approval step, Max
-- 2026-12-14); a changed address puts it back to not checked. Changes audit as
-- register.location.set / .check / .clear with the old and new position.

CREATE TYPE register.equipment_kind AS ENUM
  ('passenger_elevator','freight_elevator','escalator','lifting_platform','other',
   'travelator');  -- travelator added in 0074 (CRM revision 1, ADR-074)

CREATE TABLE register.elevator (
  id               uuid PRIMARY KEY,
  building_id      uuid NOT NULL REFERENCES register.building(id),
  kind             register.equipment_kind NOT NULL DEFAULT 'passenger_elevator',
  internal_code    text NOT NULL UNIQUE,                  -- 'L10001' (ADR-102), printed on stickers and statements
  code_sort        bigint GENERATED ALWAYS AS (building no * 1000 + number in building) STORED,
  entrance         text,                                  -- 'scara 2' / 'подъезд 2'
  registration_no  text,                                  -- state technical supervision number, if any
  manufacturer text, model text, serial_no text,
  capacity_kg int CHECK (capacity_kg > 0),
  stops smallint CHECK (stops > 0),
  commissioned_on  date,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','decommissioned')),
  photo_file_id    uuid REFERENCES documents.file(id),    -- optional profile photo (migration 0072, Max 2026-12-14); FK by hand, partial index elevator_photo_file_idx
  dispatcher_link  boolean,                               -- null = not known (0129, ADR-118)
  dispatcher_link_type text CHECK (dispatcher_link_type IN ('gsm','phone_cable')),  -- only with a link
  ups              boolean,                               -- null = not known
  ups_since        date,                                  -- the day the UPS was marked; set exactly when ups is true
  external_ref     text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL, updated_by uuid NOT NULL,
  archived_at      timestamptz
);
CREATE INDEX elevator_building_idx ON register.elevator (building_id);

-- QR sticker per elevator (ARCHITECTURE.md section 6). The token is an opaque identifier, not a credential:
-- opening it still requires a logged-in session. Rotating a tag (sticker damaged or copied)
-- revokes the old token; old stickers then show "sticker replaced" instead of the elevator.
CREATE TABLE register.elevator_qr_tag (
  id            uuid PRIMARY KEY,
  elevator_id   uuid NOT NULL REFERENCES register.elevator(id),
  token         text NOT NULL UNIQUE CHECK (token ~ '^[a-z2-7]{16}$'),  -- 80 random bits, base32, URL /e/{token}
  issued_at     timestamptz NOT NULL DEFAULT now(),
  issued_by     uuid NOT NULL,                       -- FK identity.user
  printed_at    timestamptz,                         -- set when included in a label PDF
  revoked_at    timestamptz,
  revoked_reason text,
  revoked_by    uuid,
  CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL) AND (revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE UNIQUE INDEX elevator_qr_tag_active_uq ON register.elevator_qr_tag (elevator_id)
  WHERE revoked_at IS NULL;                          -- one live sticker per elevator
-- Built in M1 phase 11 (migration 0018_qr_stickers.sql): plus revoked_reason 1 to 500 characters and
-- plain indexes on elevator_id, issued_by and revoked_by. A tag is issued with every new elevator.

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
  scan_file_id        uuid,                                 -- never written; superseded by register.contract_file (ADR-101), dropped in a later release (delete-zone)
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL, updated_by uuid NOT NULL,
  CHECK (
    (idle_fee_policy = 'fixed_per_idle_day'     AND idle_fee_params ? 'perDayBani') OR
    (idle_fee_policy = 'waive_if_idle_at_least' AND idle_fee_params ? 'thresholdDays') OR
    idle_fee_policy IN ('pro_rata_calendar_days','no_adjustment')
  )
);
CREATE INDEX contract_client_idx ON register.contract (client_id);

CREATE TABLE register.contract_file (                       -- signed copy and other versions of a contract (ADR-101, migration 0106)
  file_id         uuid PRIMARY KEY,                         -- documents.file, owner module 'contracts'; FK by hand; a file belongs to one contract only
  contract_id     uuid NOT NULL REFERENCES register.contract(id),
  is_signed_copy  boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL,                     -- set by the service clock
  created_by      uuid NOT NULL,                            -- identity.user, FK by hand
  removed_at      timestamptz,                              -- soft remove; the file stays stored
  removed_by      uuid,                                     -- identity.user, FK by hand
  CHECK ((removed_at IS NULL) = (removed_by IS NULL))       -- contract_file_removed_ck
);
-- contract_file_contract_idx (contract_id) WHERE removed_at IS NULL; plain indexes on created_by and removed_by (partial).
-- contract_file_one_signed_uq: UNIQUE (contract_id) WHERE is_signed_copy AND removed_at IS NULL (one signed copy per contract).
-- A servicing contract that is not terminated and has no live file shows "No contract file" (orange) on client and elevator lists;
-- a draft one shows "Not in acts" and is never billed (billing reads status <> 'draft').

CREATE TABLE register.contract_unit (                       -- an elevator covered by a contract
  id               uuid PRIMARY KEY,
  contract_id      uuid NOT NULL REFERENCES register.contract(id),
  elevator_id      uuid NOT NULL REFERENCES register.elevator(id),
  coverage         daterange NOT NULL CHECK (NOT isempty(coverage)),
  line_description_ro text NOT NULL DEFAULT 'Deservirea tehnică a ascensorului',
  line_description_ru text NOT NULL DEFAULT 'Техническое обслуживание лифта',
  cancelled_at     timestamptz,                             -- entered by mistake; never in force (M1 phase 8)
  EXCLUDE USING gist (elevator_id WITH =, coverage WITH &&) WHERE (cancelled_at IS NULL)  -- one contract per elevator at a time
);
CREATE INDEX contract_unit_contract_idx ON register.contract_unit (contract_id);

CREATE TABLE register.fee_version (
  id                uuid PRIMARY KEY,
  contract_unit_id  uuid NOT NULL REFERENCES register.contract_unit(id),
  effective         daterange NOT NULL
                    CHECK (NOT isempty(effective) AND NOT lower_inf(effective)
                           AND extract(day FROM lower(effective)) = 1
                           AND (upper_inf(effective) OR extract(day FROM upper(effective)) = 1)),
  monthly_fee_bani  bigint NOT NULL CHECK (monthly_fee_bani >= 0),   -- net of VAT
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
  EXCLUDE USING gist (contract_unit_id WITH =, effective WITH &&)
);
```

Design decisions: `register.contract` also has `UNIQUE (id, client_id)` so billing can reference both with one composite FK. Contracts are never archived; they end with `status = 'terminated'`, and terminating a contract ends its units' `coverage` on the same day, which frees the elevator for a new contract. Fee periods must lie inside unit coverage and coverage inside contract validity: the service enforces this, and month generation shows a blocking checklist item for a covered month without a fee. Fees are visible to users with `register.fee.write` or `billing.read` (`billing.read` is seeded in M1). Fee changes take effect on the first day of a month (so at most one fee applies per unit per month); fees are stored net of VAT (to be confirmed, OQ-03 in [DECISIONS.md](DECISIONS.md#open-decisions)); coverage may start or end mid-month and is pro-rated by the engine.

**Built in M1 phase 8** (migrations `0010` generated, `0011` hand-written: exclusion constraints and the `created_by`/`updated_by` FKs to `identity."user"`, which have no indexes since nothing looks rows up by author). Additions to the DDL above:
- `contract.validity` and `contract_unit.coverage` also refuse an open lower bound (`NOT lower_inf`); `contract` has `contract_kind_ck`, `contract_status_ck` and `UNIQUE (id, client_id)` (`contract_id_client_uq`).
- `elevator.internal_code` is set once at creation as the kind's letter (L elevator, P platform, E escalator, T travelator, X other) and the next value of `register.elevator_no_seq` (from 10001), never changed ([ADR-102](DECISIONS.md#adr-102), migration `0107_elevator_ids`; `elevator_code_ck`: `^[LEPTX][1-9][0-9]{4}$`; `code_sort` is the number). Migration `0107` dropped `register.code_area`, `building.code_area`, `code_no`, `next_elevator_no` and `building_code_seq` of ADR-094 (migrations `0095`, `0096`), before any real elevator existed.
- **Statement cycle (migration `0123_contract_quarterly`, [ADR-113](DECISIONS.md#adr-113)):** `register.contract_quarterly(id, contract_id, effective daterange, created_at, created_by, cancelled_at, cancelled_by)`: the quarters in which a contract gets one statement for three months; no row means monthly. Both ends lie on the first day of a calendar quarter (`contract_quarterly_effective_ck`, the end may be open), ranges of one contract don't overlap (`contract_quarterly_no_overlap`, cancelled rows left out), and a range given up is cancelled, never deleted. The quarter's statement has `period_month` = its last month.
- Indexes on every FK column (`client_bank_account_client_idx`, `client_contact_client_idx`, `contract_unit_elevator_idx`, `fee_version_unit_idx`).
- `contract.idle_fee_params` keeps `perDayBani` as a digit string (JSON can't hold a bigint).
- IBANs are unique across archived rows too: an IBAN once recorded stays with its client.
- Archiving a client's primary IBAN leaves the client without one until another is chosen.
- A unit cancelled as a mistake (`cancelled_at`) is ignored by the exclusion constraint, lists and billing; terminating a contract cancels units that would only start after its last day. Rows are never deleted (`lift_app` has no DELETE on register tables).
- Fee periods are whole months, so the last one may run past a mid-month end of coverage; the billing engine clips fees to coverage. Changing the fee of a past month is allowed in M1 (no statements exist yet); from M2 the period lock (ADR-025) refuses changes to closed months.
- Services lock in the order client, bank account, and contract, unit, elevator. List search uses `ILIKE` on name, short name, address, internal code and serial number: only `client.legal_name` and `building.address_line` have trigram indexes, which is enough for hundreds of rows; a full 13-digit IDNO is matched with `=`.

Register import (`import_batch`, `import_row`) stores each uploaded XLSX row with its parse result and target entity id, so imports are dry-runnable, re-runnable and idempotent by `external_ref`.

## 4. Servicing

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
  source        text NOT NULL DEFAULT 'web' CHECK (source IN ('web','qr','telegram','import')),
  source_ref    uuid,                                        -- telegram.suggestion id (M5)
  reported_by   uuid NOT NULL,
  confirmed_by  uuid,
  confirmed_at  timestamptz,
  rejected_by   uuid, rejected_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at    timestamptz,
  CHECK (status <> 'confirmed' OR (confirmed_by IS NOT NULL AND confirmed_at IS NOT NULL)),
  CHECK (status <> 'rejected'  OR (rejected_by  IS NOT NULL AND rejected_at  IS NOT NULL)),
  EXCLUDE USING gist (elevator_id WITH =, period WITH &&)
    WHERE (deleted_at IS NULL AND status <> 'rejected')
);
CREATE INDEX idle_period_range_idx ON servicing.idle_period USING gist (period)
  WHERE deleted_at IS NULL;
CREATE INDEX idle_period_elevator_idx ON servicing.idle_period (elevator_id, lower(period) DESC)
  WHERE deleted_at IS NULL;
CREATE INDEX idle_period_reported_idx ON servicing.idle_period (created_at) WHERE status = 'reported' AND deleted_at IS NULL;  -- 0022: the confirm queue
CREATE UNIQUE INDEX idle_period_open_idx ON servicing.idle_period (elevator_id)
  WHERE upper(period) IS NULL AND deleted_at IS NULL AND status <> 'rejected';

CREATE TABLE servicing.spare_part_charge (
  id               uuid PRIMARY KEY,
  elevator_id      uuid NOT NULL REFERENCES register.elevator(id),
  installed_on     date NOT NULL,                             -- decides the billing month
  part_name        text NOT NULL,
  part_code        text,
  quantity         numeric(12,3) NOT NULL CHECK (quantity > 0),
  unit             text NOT NULL DEFAULT 'buc',
  unit_price_bani  bigint CHECK (unit_price_bani >= 0),           -- net; NULL allowed while 'requested'
  billable         boolean NOT NULL DEFAULT true,               -- false = warranty / covered by fee
  status           text NOT NULL DEFAULT 'requested'
                   CHECK (status IN ('requested','approved','rejected')),
  approved_by uuid, approved_at timestamptz,
  bill_in_month    date CHECK (bill_in_month IS NULL OR extract(day FROM bill_in_month) = 1),
                   -- set when approved after installed_on's month was closed: bill in this later month
  procurement_request_id uuid,                                 -- M4/M5 link
  CHECK (status <> 'approved' OR (approved_by IS NOT NULL AND unit_price_bani IS NOT NULL)),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  deleted_at       timestamptz
);
CREATE INDEX spare_part_requested_idx ON servicing.spare_part_charge (created_at) WHERE status = 'requested' AND deleted_at IS NULL;  -- 0022: the approval queue
CREATE INDEX spare_part_month_idx ON servicing.spare_part_charge (installed_on, elevator_id)
  WHERE deleted_at IS NULL AND status = 'approved' AND billable;
CREATE INDEX spare_part_elevator_idx ON servicing.spare_part_charge (elevator_id, installed_on DESC)
  WHERE deleted_at IS NULL;
```

```sql
-- Field history written from the QR page or the office (ARCHITECTURE.md section 6).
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
CREATE UNIQUE INDEX service_log_file_file_idx ON servicing.service_log_file (file_id);   -- unique since 0021 (M2 phase 3): a file is on one entry

-- A visit's voice note as text (migration 0073, Max 2026-12-14). A row without text is the worker's lease on the
-- speech-to-text call; released by moving claimed_at to 'epoch' (no DELETE for lift_app). Text is personal data.
CREATE TABLE servicing.file_transcript (
  file_id        uuid PRIMARY KEY REFERENCES documents.file(id),        -- FK by hand
  entry_id       uuid NOT NULL REFERENCES servicing.service_log_entry(id),
  claimed_at     timestamptz NOT NULL,
  transcribed_at timestamptz,
  provider text, model text,
  language text CHECK (language IS NULL OR char_length(language) <= 8),
  confidence numeric(4,3) CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  text text CHECK (text IS NULL OR char_length(text) <= 20000),      -- '' = the provider refused the file
  CHECK ((transcribed_at IS NULL) = (text IS NULL) AND (text IS NULL) = (provider IS NULL) AND (provider IS NULL) = (model IS NULL))
);
CREATE INDEX file_transcript_entry_idx ON servicing.file_transcript (entry_id);

-- Who opened which elevator page by QR and when (proof-of-visit signal, not billing input).
CREATE TABLE servicing.qr_scan (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  elevator_id   uuid NOT NULL REFERENCES register.elevator(id),
  qr_tag_id     uuid NOT NULL REFERENCES register.elevator_qr_tag(id),
  user_id       uuid NOT NULL,
  scanned_at    timestamptz NOT NULL DEFAULT now(),
  geo           point,                               -- location collection is off (ADR-018); column kept for a later opt-in
  user_agent    text
);
CREATE INDEX qr_scan_elevator_idx ON servicing.qr_scan (elevator_id, scanned_at DESC);
CREATE INDEX qr_scan_tag_idx ON servicing.qr_scan (qr_tag_id);
-- elevator_id is copied from the tag by the service (denormalized for the history query).
-- Built in M1 phase 11 (0018) without the geo column (location is off, ADR-018; it returns with an
-- opt-in), plus qr_scan_user_idx; lift_app has no UPDATE on it (append-only).
```

**Built in M2 phase 2 (migration `0020`, differs from the design above):** `idle_period` adds `CHECK`s on note length (2000) and `NOT lower_inf(period)`; its open-period unique index uses `upper_inf(period)`; the exclusion constraint is named `idle_period_no_overlap`. `spare_part_charge` adds `rejected_by`, `rejected_at` (a rejection is a status change with a reason in the audit row) and `CHECK`s on name length and rejection fields; `approved` also requires `approved_at`. Cross-schema FKs (elevator, authors, `documents.file`) are in the hand-written part. Services: `recordIdlePeriod`, `endIdlePeriod`, `confirmIdlePeriod`, `rejectIdlePeriod`, `replaceIdlePeriod`, `recordSparePart`, `approveSparePart`, `rejectSparePart`, `addServiceLogEntry`, `getElevatorHistory`, `getBillingInputs`. Every idle change and every part approval goes through the period lock (section 5); a billable part from a closed month is approved into the current month (`bill_in_month`); non-billable parts take no lock. Status fields are two-way `CHECK`s (confirmed ⇔ confirmed_by/at, rejected ⇔ rejected_by/at). `spare_part_month_idx` is `(elevator_id, installed_on)`, plus `spare_part_bill_month_idx` for late parts. The history read model gives no author ids and no prices; its cursor keeps microseconds and day-only records sit at midnight Europe/Chisinau. `getBillingInputs` needs `billing.statement.generate` (it returns prices). Since the same phase, the register's coverage changes (`attachElevatorToContract`, `endCoverage`, `cancelContractUnitEntry`, `terminateContract`) check the lock too.

The elevator history shown after a scan is a read model, not a table: `servicing.getElevatorHistory` merges service log entries, idle periods, spare-part charges and (with `billing.read`) the statement lines for that elevator, ordered by date, with keyset paging.

**CRM revision 1, PR B (migration `0075_part_purchase_request`, [ADR-074](DECISIONS.md#adr-074)):** `spare_part_approved_ck` no longer needs a price: an approved part may wait for the accountant (`priceSparePart`, once, `billing.statement.generate`). `selectBillableParts` leaves unpriced parts out, and `countMonthOpenItems` returns `unpricedParts` (approved, billable, unpriced, installed before the month's end), which blocks month approval like requested parts. Forward-only: once unpriced approved rows exist, the old check can't come back without a data fix. New `servicing.spare_part_file (spare_part_id, file_id UNIQUE, position)`, FK to `documents.file` (hand-written): the Telegram report's photos and the approver's own uploads for a part; links are app-controlled (no guard trigger). `idle_period.affects_fee` is now also the Head of Servicing's per-stop "Exclude from billing" switch (`setIdleBillingExclusion`, audited `servicing.idle.billing`, refused in a closed month).

Milestones: `qr_scan` ships in M1 (the scan entry point lives in `register`, the log in `servicing`); `idle_period`, `spare_part_charge`, `service_log_entry` and `service_log_file` ship in M2, matching the PRD (service visits are part of M2).

Overlap rule: a `reported` idle period blocks a second, overlapping one for the same elevator. A wrong report is rejected (or deleted while unlocked) before the right one is entered; the UI offers "replace this report" to do both in one step.

**Stop kind ([ADR-077](DECISIONS.md#adr-077)):** `reason` breakdown or awaiting_parts is a broken elevator (red), every other reason is "no power or another problem" (orange); the kind is computed in code (`idleReasonKind`), not stored. When a caller leaves `affectsFee` out, the service stores true for a broken elevator and false otherwise; the column default `true` only serves raw inserts.

Only `confirmed` idle periods with `affects_fee = true` and `approved` billable parts feed billing. A part counts in the month of `bill_in_month` if set, otherwise of `installed_on`. Month generation holds an advisory lock per period, and a part is billed at most once (checked through `statement_line.source_id` of live versions). Edits to records dated in a locked period are refused by the service (via `PeriodLockPolicy`) and require a period reopen.

## 5. Billing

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
  CHECK ((treatment IN ('zero','exempt')) = (rate_bp = 0)),
  CHECK (NOT lower_inf(effective)),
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
  reopen_count int NOT NULL DEFAULT 0,
  CHECK ((status = 'closed') = (closed_at IS NOT NULL AND closed_by IS NOT NULL))
);
-- Every close and reopen (who, when, reason) is an audit_log row with entity_type 'billing_period'.
```

**Built in M2 phase 1 (migration `0019`, differs from the design above):** `vat_rule.efactura_vat_code` is nullable until the e-Factura spike settles the codes (OQ-04, `CHECK` length 1..20 when set); `vat_rule.created_by` is nullable for seeded rows only (fixed ids, `ON CONFLICT DO NOTHING`); `legal_basis` has `CHECK length 3..300`; `billing_period.reopen_count >= 0`. Author FKs (`created_by`, `closed_by`) to `identity."user"` are unindexed, as in the register. Seeded service-fee rules: commercial `standard 2000` "Cota standard TVA 20% conform art.96 lit.a) CF RM"; residential `exempt 0` "Fără TVA (conform p.16 art.103 din CF RM)", both from 2020-01-01. Seeded spare-part rules (migration `0132`, [ADR-122](DECISIONS.md#adr-122)): `standard 2000` for both building types from 2020-01-01. Residential `project_work`: `exempt` until 2026-12-29, `standard 2000` from 2026-12-30 (migration `0134`). `doc_sequence(name, year, next_value >= 1)` is created for statement numbers (ADR-049). **Period lock:** a change effective from day D is refused (`409 period_locked`) when the month of D or any later month is closed, because fees, coverage and VAT rules run forward. The check (`billing.isLockedFrom`, the register's `PeriodLock` port) runs inside the change's transaction after `pg_advisory_xact_lock_shared` on one billing-period key; closing, reopening and generating a month take that key exclusively first (phases 6 and 9). It needs READ COMMITTED and refuses other isolation levels.

**Built in M2 phase 6 (migration `0023`, differs from the design above):**
- Version status is `text` with a `CHECK` (not an enum); the machine is the function `billing.version_transition_ok`, shared by statements and invoices, and adds `approved -> exported -> signed | delivered | superseded` for the manual e-Factura route.
- `statement` adds `needs_regeneration` (a servicing or register change touched a draft's inputs; the next generation replaces it). `payment_status` and `statement_receivable_idx` came with payments (phase 11, migration `0028`).
- `statement_line.vat_rule_id` and `vat_treatment` are nullable together, only for a draft whose rule is missing (`NO_VAT_RULE` blocks approval); `kind = 'spare_part'` needs `source_type = 'spare_part_charge'`. `statement_version.warnings jsonb` keeps the engine's warnings; `snapshot` is the canonical engine input.
- Guards (BEFORE triggers): `guard_statement` (identity frozen, `number` set once, `live_version_id` must be a live version), `guard_statement_version` (only drafts delete; after draft only `status`, `pdf_file_id` once and `updated_*` change; approval needs at least one line and totals equal to the line sums), `forbid_non_draft_line_change`, `new_version_is_draft` (versions and invoices start as drafts), `guard_invoice`, `forbid_non_draft_invoice_line_change`, `guard_invoice_statement` (links change only on a draft invoice and only to live versions of its client and month).
- **Grants:** `lift_app` may `DELETE` `statement_line`, `invoice_line` and `invoice_statement` rows, because regeneration replaces a draft's lines; the triggers limit it to drafts. No `DELETE` on statements, versions or invoices; no `UPDATE` on `invoice_statement`.
- Invoices (ADR-049): `invoice(client_id, period_month, version_no, status, supersedes_id, supplier_reference, totals)` with one draft and one live invoice per client and month; `invoice_statement(invoice_id, statement_version_id)`; `invoice_line` (net > 0: zero lines are left off). Filled from phase 8.
- **Lock order** for every writer: the period advisory key, then `statement` (`FOR NO KEY UPDATE`), version, lines, invoice. Generation and the input refresh take the period key exclusively.
- Indexes added: `statement_line_building_idx`, partial indexes on `corrects_version_id`, `pdf_file_id`, `invoice.supersedes_id`, `live_version_id`.

**Built in M2 phase 10 (migration `0027`, [ADR-054](DECISIONS.md#adr-054), differs from the design below):** `billing.efactura_submission` is one row per **invoice version** (`invoice_id` unique, FK `billing.invoice`), not per statement version, and has no idempotency key (our invoice id is the e-Factura reference): `gateway` (`soap`/`fake`), `state` (`queued`, `in_flight`, `unknown`, `draft_created`, `signed`, `rejected`, `failed`), `attempts >= 0`, `claimed_at` (fencing token), `last_post_at`, `posted_unconfirmed`, `next_attempt_at`, `seria` and `number` (set together, once; required from `draft_created`), `efactura_status`, `last_error` (1 to 500), `requested_by` (FK `identity."user"`), `created_*`/`updated_at`. Partial index `efactura_submission_due_idx (next_attempt_at)` on the open states. Trigger `guard_efactura_submission`: id, invoice, gateway, requester and `created_at` frozen; `attempts` never decreases except `failed -> queued`; `signed` and `rejected` are final; `failed` only goes back to `queued`. `lift_app` has no `DELETE`. Writers take the period key shared (`lockPeriodsShared`), then the submission, then the invoice; versions are locked in id order.

**Built in M2 phase 9 (migration `0026`, [ADR-053](DECISIONS.md#adr-053)):** `billing.manual_charge(id, contract_id, period_month, elevator_id, description, quantity numeric(12,3), unit, unit_price_bani, reason, created_by, created_at, removed_at, removed_by, remove_reason)` with FKs to `register.contract`, `register.elevator`, `identity."user"`; checks on month day 1, text lengths (reason 5 to 500), `quantity > 0`, `unit_price_bani >= 0`, removal columns set together; trigger `guard_manual_charge` (only the removal columns change, once); partial index `(contract_id, period_month) WHERE removed_at IS NULL`. `statement_line` gains `source_type = 'manual_charge'` and `statement_line_manual_ck` (a manual line has an elevator and a manual-charge source).

**Amounts set by hand (migration `0109`, [ADR-104](DECISIONS.md#adr-104)):** `billing.fee_override(id, contract_id, contract_unit_id, period_month, amount_bani, reason, created_by, created_at, removed_at, removed_by, remove_reason)` with FKs to `register.contract`, `register.contract_unit`, `identity."user"`; checks on month day 1, `amount_bani >= 0`, reason 5 to 500, removal columns set together; one active row per unit and month (`fee_override_active_uq`, partial); trigger `guard_fee_override` (only the removal columns change, once); partial index `(contract_id, period_month) WHERE removed_at IS NULL`. The fee line keeps `source_type = 'contract_unit'`; its `calculation.override` holds the row's id and the computed amount.

**Edits waiting for approval (migration `0125`, [ADR-114](DECISIONS.md#adr-114)):** `billing.act_edit_set(id, statement_id, status draft|sent|applied|returned|withdrawn, edits jsonb, comment, before_net_bani, before_total_bani, net_bani, total_bani, version, created_by, editors uuid[], created_at, updated_at, sent_by, sent_at, decided_by, decided_at, decision_note)`. `edits` is a list of 1 to 500 `{edit, old, label, address}` (Zod `storedEditSchema`); a partial unique index allows one `draft` or `sent` set per statement; a returned set needs a note of 3 to 500 characters. The trigger `guard_act_edit_set` keeps the statement and author, raises the version by one on every change and refuses any change to a decided set. `billing.act_check(statement_id, inputs_hash, checked_by, checked_at)` is accounting's "checked" tick; it counts only while the draft has the same `inputs_hash`.

**Built in M2 phase 8 (migration `0024`, [ADR-052](DECISIONS.md#adr-052)):** `billing.company_profile` is a single row (`id smallint = 1`): `legal_name`, `idno char(13)` (`^[0-9]{13}$`), `vat_code`, `office_address`, `legal_address`, `phone`, `email`, `website`, `iban`, `bank_name`, `signer_name`, `updated_at`, `updated_by` (FK `identity."user"`); `lift_app` has `SELECT, INSERT, UPDATE`, no `DELETE`. Approval reserves statement numbers in batches from `doc_sequence` (`next_value = next_value + n RETURNING next_value - n`), sets the version `approved` with its snapshot, supersedes the old live version, and sets `statement.number` (once), dates, `live_version_id` and `total_bani`. `pdf_file_id` is set once by the worker (`WHERE pdf_file_id IS NULL`).

```sql

CREATE TABLE billing.statement (                           -- the receivable: one per contract, address and month (ADR-115)
  id                 uuid PRIMARY KEY,
  contract_id        uuid NOT NULL REFERENCES register.contract(id),
  client_id          uuid NOT NULL REFERENCES register.client(id),
  period_month       date NOT NULL REFERENCES billing.billing_period(month),
  number             text UNIQUE CHECK (number ~ '^SW-[0-9]{4}-[0-9]{5,}$'),  -- assigned at first approval (format OQ-22)
  issue_date         date,                                   -- copy of the live version's dates, for the receivables index
  due_date           date,
  live_version_id    uuid,                                   -- latest non-draft, non-superseded version (deferred FK below)
  total_bani         bigint NOT NULL DEFAULT 0 CHECK (total_bani >= 0),   -- of live version
  paid_bani          bigint NOT NULL DEFAULT 0 CHECK (paid_bani >= 0),    -- sum of active allocations
  payment_status     text GENERATED ALWAYS AS (
                       CASE WHEN live_version_id IS NULL THEN 'unpaid'
                            WHEN paid_bani >= total_bani THEN 'paid'
                            WHEN paid_bani > 0 THEN 'partial'
                            ELSE 'unpaid' END) STORED,
  inputs_stale       boolean NOT NULL DEFAULT false,         -- inputs changed after approval
  source             text NOT NULL DEFAULT 'period' CHECK (source IN ('period','milestone')),  -- M8, 0047
  milestone_id       uuid UNIQUE REFERENCES sales.contract_milestone(id),  -- M8: set iff source = 'milestone' (0048 FK)
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid NOT NULL,
  building_id        uuid REFERENCES register.building(id),  -- ADR-115, 0126: the address; NULL = whole contract (older acts), milestone; frozen
  split_at           timestamptz,                            -- ADR-115, 0137: a whole-contract act replaced by one per address; set once, final
  -- CHECK (split_at IS NULL OR (source = 'period' AND building_id IS NULL AND number IS NOT NULL AND live_version_id IS NULL AND paid_bani = 0));
  -- live_version_id goes back to NULL only together with split_at (trigger statement_live_kept).
  -- v_public_statement_state leaves split acts out: the acts that replaced them are counted.
  -- UNIQUE (contract_id, period_month, coalesce(building_id, zero uuid)) WHERE source = 'period' (0126):
  -- a milestone statement (ADR-061) sits beside the contract's monthly statement.
  UNIQUE (id, client_id),
  FOREIGN KEY (contract_id, client_id) REFERENCES register.contract (id, client_id),
  CHECK ((number IS NULL) = (issue_date IS NULL) AND (issue_date IS NULL) = (due_date IS NULL)),
  CHECK (due_date IS NULL OR due_date >= issue_date)
);
-- paid_bani may exceed total_bani after a downward correction; the excess is shown as client credit.
-- M8 (0047, ADR-061): `source` and `milestone_id` never change (trigger `statement_source_kept`); month
-- generation, approval, the review table, the month list and reproduction read `source = 'period'` only;
-- the close checklist counts every statement of the month. `billing.invoice` gets the same pair: its
-- client-month uniques (version, one draft, one live) become partial on `source = 'period'`, and a
-- milestone invoice is unique per (milestone_id, version_no) with one draft and one live per milestone.
-- Line kinds of `statement_line` and `invoice_line` gain `project_work` (source type `contract_milestone`).
-- `invoice.milestone_id` references `sales.contract_milestone` (0048); `invoice_statement` links a monthly
-- invoice only to monthly statements and a milestone invoice only to its milestone's statement.
-- `reporting.mv_billing_month` counts milestone statements in their month's billed and collected totals.
CREATE INDEX statement_receivable_idx ON billing.statement (client_id, due_date)
  WHERE payment_status <> 'paid' AND live_version_id IS NOT NULL;   -- verify (generated column in predicate) in the first migration test
CREATE INDEX statement_period_idx ON billing.statement (period_month);
CREATE INDEX statement_client_idx ON billing.statement (client_id, period_month DESC);

CREATE TYPE billing.version_status AS ENUM
  ('draft','approved','uploaded','exported','signed','delivered','rejected','superseded','cancelled');
  -- 'exported' = sent to e-Factura by hand through the XLSX/XML fallback (no API draft id)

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
  engine_version       text NOT NULL,                         -- e.g. 'billing-engine@1'
  issue_date           date,                                  -- frozen at approval
  due_date             date,
  snapshot             jsonb NOT NULL,                        -- frozen client/contract/buildings/VAT rules used
  pdf_file_id          uuid,
  approved_by uuid, approved_at timestamptz,
  created_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (statement_id, version_no),
  UNIQUE (id, statement_id),
  FOREIGN KEY (corrects_version_id, statement_id) REFERENCES billing.statement_version (id, statement_id),
  CHECK (net_bani >= 0 AND vat_bani >= 0),
  CHECK (status IN ('draft','cancelled') OR (issue_date IS NOT NULL AND due_date >= issue_date)),
  CHECK (corrects_version_id IS NULL OR correction_reason IS NOT NULL),
  CHECK (status IN ('draft','cancelled') OR (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
ALTER TABLE billing.statement ADD FOREIGN KEY (live_version_id, id)
  REFERENCES billing.statement_version (id, statement_id) DEFERRABLE INITIALLY DEFERRED;
CREATE INDEX statement_live_version_idx ON billing.statement (live_version_id);
CREATE UNIQUE INDEX one_draft_per_statement ON billing.statement_version (statement_id)
  WHERE status = 'draft';
CREATE UNIQUE INDEX one_live_per_statement ON billing.statement_version (statement_id)
  WHERE status IN ('approved','uploaded','exported','signed','delivered');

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
  UNIQUE (statement_version_id, line_no),
  CHECK (line_no >= 1 AND quantity > 0 AND unit_price_bani >= 0),
  CHECK ((source_type IS NULL) = (source_id IS NULL)),
  CHECK (kind <> 'service_fee' OR (elevator_id IS NOT NULL AND source_type = 'contract_unit')),
  CHECK (vat_treatment IN ('standard','reduced','zero','exempt') AND vat_rate_bp BETWEEN 0 AND 10000)
);
CREATE INDEX statement_line_source_idx ON billing.statement_line (source_type, source_id);
CREATE INDEX statement_line_elevator_idx ON billing.statement_line (elevator_id) WHERE elevator_id IS NOT NULL;

-- Immutability: lines of non-draft versions cannot be inserted, changed, moved or deleted.
CREATE FUNCTION billing.forbid_non_draft_line_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') AND (SELECT status FROM billing.statement_version
      WHERE id = OLD.statement_version_id) <> 'draft' THEN
    RAISE EXCEPTION 'statement_line of a non-draft version is immutable';
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') AND (SELECT status FROM billing.statement_version
      WHERE id = NEW.statement_version_id) <> 'draft' THEN
    RAISE EXCEPTION 'cannot add lines to a non-draft version';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER statement_line_immutable BEFORE INSERT OR UPDATE OR DELETE ON billing.statement_line
  FOR EACH ROW EXECUTE FUNCTION billing.forbid_non_draft_line_change();
-- billing.guard_statement_version (BEFORE UPDATE OR DELETE on statement_version):
--   * DELETE allowed only for status 'draft';
--   * once OLD.status <> 'draft': money columns, snapshot, inputs_hash, engine_version,
--     issue_date and due_date are frozen;
--   * status changes must follow the state machine below (transition table in the function).
-- lift_app has no DELETE or TRUNCATE on statement_version, statement_line, payment,
-- payment_allocation, efactura_submission (section 10).

CREATE TABLE billing.doc_sequence (                         -- gapless numbering per year
  name        text NOT NULL,                                -- 'statement'
  year        int  NOT NULL,
  next_value  int  NOT NULL DEFAULT 1 CHECK (next_value >= 1),
  PRIMARY KEY (name, year)                                   -- year of the issue_date, not of now()
);
-- Inside the approval transaction:
--   INSERT INTO billing.doc_sequence (name, year, next_value) VALUES ('statement', $year, 2)
--   ON CONFLICT (name, year) DO UPDATE SET next_value = billing.doc_sequence.next_value + 1
--   RETURNING next_value - 1;
-- The row lock serializes approvals, acceptable at ~214 per month. Format and start number: OQ-22.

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
  WHERE state IN ('pending','in_flight','unknown','draft_created');
CREATE INDEX efactura_version_idx ON billing.efactura_submission (statement_version_id);
-- One submission per version (the idempotency key embeds the version id). A rejected version is never
-- resubmitted: the fix is a correction, i.e. a new version with its own submission.

-- Built in M2 phase 11 (migration 0028, ADR-055); see the note after this block for differences.
CREATE TABLE billing.payment (
  id                    uuid PRIMARY KEY,
  client_id             uuid REFERENCES register.client(id),   -- null = unidentified (M3)
  received_on           date NOT NULL,
  amount_bani           bigint NOT NULL CHECK (amount_bani > 0),
  currency              char(3) NOT NULL DEFAULT 'MDL' CHECK (currency = 'MDL'),
  method                text NOT NULL CHECK (method IN ('bank_transfer','cash','offset','other')),
  reference             text,                                  -- payment order no. / purpose text
  source                text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','bank_feed')),
  bank_transaction_id   uuid,                                  -- bank.bank_transaction (M3); one live payment per line (0032)
  recorded_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  voided_at timestamptz, voided_by uuid, void_reason text,
  UNIQUE (id, client_id),
  CHECK ((voided_at IS NULL) = (void_reason IS NULL) AND (voided_at IS NULL) = (voided_by IS NULL)),
  CHECK (source <> 'bank_feed' OR bank_transaction_id IS NOT NULL)
);
CREATE INDEX payment_client_idx ON billing.payment (client_id, received_on DESC);
CREATE INDEX payment_unidentified_idx ON billing.payment (received_on)
  WHERE client_id IS NULL AND voided_at IS NULL;

CREATE TABLE billing.payment_allocation (
  id             uuid PRIMARY KEY,
  payment_id     uuid NOT NULL,
  statement_id   uuid NOT NULL,
  client_id      uuid NOT NULL,                    -- same client on both sides, enforced by the composite FKs
  amount_bani    bigint NOT NULL CHECK (amount_bani > 0),
  allocated_by uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  reversed_at timestamptz, reversed_by uuid,
  FOREIGN KEY (payment_id, client_id)   REFERENCES billing.payment (id, client_id),
  FOREIGN KEY (statement_id, client_id) REFERENCES billing.statement (id, client_id),
  CHECK ((reversed_at IS NULL) = (reversed_by IS NULL))
);
CREATE INDEX allocation_statement_idx ON billing.payment_allocation (statement_id)
  WHERE reversed_at IS NULL;
CREATE INDEX allocation_payment_idx ON billing.payment_allocation (payment_id)
  INCLUDE (amount_bani) WHERE reversed_at IS NULL;
-- AFTER INSERT OR UPDATE trigger billing.refresh_paid_bani:
--   UPDATE billing.statement SET paid_bani = (SELECT coalesce(sum(amount_bani),0)::bigint
--     FROM billing.payment_allocation WHERE statement_id = NEW.statement_id AND reversed_at IS NULL)
--   WHERE id = NEW.statement_id;     -- the row lock serializes concurrent allocations
-- DEFERRABLE constraint trigger billing.check_payment_not_overallocated:
--   sum(active allocations of the payment) <= payment.amount_bani
```

**Built in M2 phase 11 (migration `0028`, [ADR-055](DECISIONS.md#adr-055)):** `payment` has `client_id` nullable (an unrecognised bank line, M3), `source` (`manual`/`bank_feed`, a bank line needs `bank_transaction_id`, unique), `method` in `bank_transfer`/`cash`/`offset`/`other`, `reference` 1 to 300, and `voided_at`/`voided_by`/`void_reason` (5 to 500, all or none). `payment_allocation` carries `client_id` with composite FKs to `payment (id, client_id)` and `statement (id, client_id)`, so an allocation can't cross clients; `reversed_at`/`reversed_by` together. `allocation_payment_idx` is a full index (the payment page lists reversed rows too); `allocation_statement_idx` is partial on active rows. Triggers: `guard_payment` (only the void columns, once, and `client_id` once when it was null), `guard_payment_allocation` (no insert on a voided payment or an unapproved statement, only the reversal as update, once), `refresh_paid_bani` (locks the statement, then sets `paid_bani` to the active sum), deferred constraint triggers `payment_allocation_within_payment` and `payment_void_clears_allocations` (lock the payment, refuse allocations beyond its amount or on a voided payment), and `forbid_payment_delete` on row removal and table emptying for both tables. Writers lock the payment, then its statements in id order (bank matching locks the bank line before both). `0032` (M3 phase 6) replaced the `bank_transaction_id` unique constraint with the partial unique index `payment_bank_tx_active_uq` (`WHERE voided_at IS NULL`): a voided wrong match frees its bank line. `statement.payment_status` is generated (`unpaid` without a live version) and `statement_receivable_idx` is as above.

**Built in M2 phase 12 (migration `0029`, [ADR-056](DECISIONS.md#adr-056)):** deferred constraint trigger `statement_money_consistent` (on a change of `paid_bani`, `total_bani` or `live_version_id`: `paid_bani` equals the active allocations, `total_bani` the live version's total); `statement_live_kept` (a live version is never set back to null); `doc_sequence_forward` (`next_value` never decreases, name and year fixed); `billing_period_guard` (month and `reopen_count` fixed or growing; closed to another status only with `reopen_count + 1`, as `reopenPeriodRow` does); `vat_rule_guard` (only the end of `effective`, `legal_basis` and `efactura_vat_code` change). Generation locks a month's statements in id order, like payments. Known and accepted at this size: user-reference columns (`created_by`, `approved_by`, `recorded_by` and the like) and `manual_charge.elevator_id` have no index, because users and elevators are never deleted or re-keyed; the review lists and receivables read a whole month or all clients without paging.


Allocations reference the logical `statement`, not a version, so a correction does not orphan payments; outstanding is `statement.total_bani - statement.paid_bani`. Allocation rules, enforced in the service and backed by the constraints above: lock the `statement` row, then the `payment` row (`FOR UPDATE`, always in that order); allocate only to statements with a live version and only up to the outstanding amount; payments without a client (unidentified, M3) can't be allocated; voiding a payment reverses its active allocations in the same transaction. Unallocated payment amounts are client credit. Overdue is derived at query time from the business date the service passes: `payment_status <> 'paid' AND due_date < :today`. A nightly job compares `paid_bani` with allocation sums and alerts on any difference.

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

**Built in CRM revision 1, PR C (migration `0076_receivables`, [ADR-074](DECISIONS.md#adr-074)):** `billing.receivable_type` (`code` unique, set only on the five seeded rows `maintenance`, `installation`, `project_contract`, `office`, `other`; `name` 1 to 80, unique case-insensitive; `archived_at`; `created_by`/`updated_by` nullable for the seed). `billing.manual_receivable` (client, `type_id`, description, `amount_bani > 0`, `paid_bani` default 0, `issue_date`, `due_date >= issue_date`, `voided_at`/`voided_by`/`void_reason` 5 to 500 all or none; unique `(id, client_id)`). `payment.receivable_type_id` (the "Against" type, nullable). `payment_allocation.statement_id` is nullable and `receivable_id` is added: check `payment_allocation_target_ck` (exactly one), composite FK `(receivable_id, client_id)` so an allocation can't cross clients, partial index `allocation_receivable_idx` on active rows. Triggers: `guard_payment_allocation` also refuses a voided receivable; `refresh_paid_bani` updates the statement or the receivable; `guard_manual_receivable` (no delete or truncate; client, type, amount, issue date and creator fixed; voided once, with its reason and author then fixed); deferred `check_receivable_money` on insert and update (`paid_bani` equals the active allocations and never exceeds `amount_bani`; a voided receivable has none). Lock order: payment, statements by id, receivables by id. `selectPaidMismatches` and the receivables totals cover both.

**Built in CRM revision 2, PR H (migration `0084_billing_deferrals`, [ADR-085](DECISIONS.md#adr-085)):** `billing.due_deferral` (client, exactly one of `statement_id` / `receivable_id` with composite FKs `(statement_id, client_id)` and `(receivable_id, client_id)`, `from_due`, `to_due > from_due`, `reason` 1 to 1000, `file_id` (documents file, no cross-schema FK), `status` `requested` | `approved` | `rejected`, `requested_by/at`, `decided_by/at` set exactly when decided, `decision_note` up to 1000, `version`). Partial unique indexes `due_deferral_statement_open_uq` / `due_deferral_receivable_open_uq`: one waiting request per item. Trigger `guard_due_deferral`: decided once; client, item, dates, reason, file and requester fixed; no delete. View `billing.v_item` (only `lift_app` SELECT): every statement with a live version and every receivable not voided, with `kind`, label, `original_due`, `due_date` (the newest approved deferral's `to_due`, else the item's own), money, payment status, type id and code, and `department` (`maintenance` > `servicing`, `project_contract` > `projects`, `installation` > `installation`, else `other`). Open Items, the receivables totals and `v_public_receivable` read it; `reporting.mv_receivable_by_client_due` gains `department` (unique on client, due date, department).

Payment status (`unpaid`, `partial`, `paid`, derived `overdue`) is orthogonal to the fiscal lifecycle and lives on `statement`, not on the version.

## 6. Platform, documents and audit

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
  entity_id    text NOT NULL,                       -- uuid as text, or a natural key ('2027-03-01', a role code)
  before       jsonb,
  after        jsonb,
  reason       text,
  request_id   uuid,
  ip           inet,
  user_agent   text
);
CREATE INDEX audit_entity_idx ON audit.audit_log (entity_type, entity_id, occurred_at DESC);
CREATE INDEX audit_actor_idx  ON audit.audit_log (actor_id, occurred_at DESC);
CREATE INDEX audit_time_idx   ON audit.audit_log (occurred_at DESC);
-- Administration > Audit (searchAudit) pages by id DESC (sorted by another column: the matching
-- rows are sorted and paged by OFFSET) and filters row by row: module
-- (action LIKE 'x.%') and text (ILIKE '%q%') have no index, and the person list reads
-- DISTINCT actor_id over audit_actor_idx. Accepted for a log of tens of thousands of rows;
-- add (action text_pattern_ops) or a pg_trgm index if the page gets slow.
-- lift_app: INSERT + SELECT only (default privileges of the audit schema, migration 0002), and
-- triggers audit_log_no_update_delete / audit_log_no_truncate (migration 0004, function
-- audit.refuse_change) refuse UPDATE, DELETE and TRUNCATE for every role, the owner included. before/after never hold personal data from client_contact or staff tables: for those the
-- diff stores changed field names only, so erasing personal data never touches the audit log.
-- Not partitioned (about 20k rows per month).

-- Built in M1 phase 10 (migration 0015_documents_files.sql); owner_module is
-- CHECKed as ^[a-z]{2,32}$ and original_name as 1 to 255 characters.
CREATE TABLE documents.file (
  id               uuid PRIMARY KEY,
  bucket           text NOT NULL,
  object_key       text NOT NULL UNIQUE,            -- '{module}/{yyyy}/{mm}/{uuid}'
  original_name    text NOT NULL,
  mime_type        text NOT NULL,                   -- sniffed, not trusted from client
  size_bytes       bigint NOT NULL CHECK (size_bytes > 0),
  sha256           char(64) NOT NULL,
  owner_module     text NOT NULL,                   -- M5: documents.transferFiles may hand a file to
                                                    -- another module (telegram -> servicing/projects), audited
  upload_status    text NOT NULL DEFAULT 'pending'
                   CHECK (upload_status IN ('pending','verified','rejected')),  -- size, sha256, magic bytes
  scan_status      text NOT NULL DEFAULT 'not_scanned'
                   CHECK (scan_status IN ('not_scanned','clean','infected','skipped')),
                   -- M5 (ADR-063): 'not_scanned' once verified or stored, until documents.scan-file sets
                   -- clean/infected ('skipped' when no scanner is configured, for files stored before M5,
                   -- and for PDFs the platform renders itself); the rescan scans every 'skipped' file once,
                   -- rendered PDFs included (harmless); infected bytes are deleted with the verdict
  uploaded_by      uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
-- Downloadable only when upload_status = 'verified' AND scan_status IN ('clean','skipped').
-- The platform's own readers (imports, email attachments) also accept 'not_scanned', never 'infected'.
CREATE INDEX file_pending_idx ON documents.file (created_at) WHERE upload_status = 'pending';
CREATE INDEX file_uploaded_by_idx ON documents.file (uploaded_by);   -- 0017
-- Built in M2 phase 3 (0021_direct_uploads.sql, ADR-022): direct uploads.
--   verify_requested_at timestamptz   -- the uploader asked for the check; set once, so it is queued once
--   file_pending_uploader_idx ON (uploaded_by) WHERE upload_status = 'pending'   -- the 30-per-user cap
--     (count, then insert: approximate under concurrent begins; an abuse guard, not an invariant)
-- A direct upload's object_key is 'incoming/{module}/{yyyy}/{mm}/{uuid}' while pending and
-- '{module}/{yyyy}/{mm}/{uuid}' once verified (the worker checks a copy no presigned URL can write);
-- sha256 and size_bytes are what the browser declared until the check confirms them.
-- The same migration makes servicing.service_log_file_file_idx UNIQUE: a file is on one entry only.

CREATE TABLE documents.file_link (                 -- generic owner link for files without a module-specific link table
  file_id      uuid NOT NULL REFERENCES documents.file(id),
  entity_type  text NOT NULL,                       -- 'contract', 'statement_version', 'import_batch', ...
  entity_id    uuid NOT NULL,
  role         text NOT NULL DEFAULT 'attachment',  -- 'attachment','scan','pdf','xml_request','xml_response'
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
  PRIMARY KEY (file_id, entity_type, entity_id)
);
CREATE INDEX file_link_entity_idx ON documents.file_link (entity_type, entity_id);
CREATE INDEX file_link_created_by_idx ON documents.file_link (created_by);   -- 0017

CREATE TABLE documents.document_template (         -- HTML templates rendered by Gotenberg
  code         text NOT NULL,                       -- 'qr_label_sheet' (M1), 'statement_of_works' (M2)
  locale       text NOT NULL CHECK (locale IN ('ro','ru')),
  version      int  NOT NULL CHECK (version >= 1),
  body_html    text NOT NULL,
  active       boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
  PRIMARY KEY (code, locale, version)
);
CREATE UNIQUE INDEX document_template_active_uq ON documents.document_template (code, locale) WHERE active;

-- Outbox (the relay is described in ARCHITECTURE.md section 3.6)
CREATE TABLE platform.outbox (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_id       uuid        NOT NULL UNIQUE,
  event_type     text        NOT NULL,          -- 'billing.statement.approved.v1'
  aggregate_type text        NOT NULL,          -- 'statement_version'
  aggregate_id   text        NOT NULL,
  payload        jsonb       NOT NULL,          -- ids and minimal facts, never full PII snapshots
  actor_id       uuid,
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  published_at   timestamptz,
  attempts       int         NOT NULL DEFAULT 0,
  last_error     text
);
CREATE INDEX outbox_unpublished_idx ON platform.outbox (id) WHERE published_at IS NULL;
-- outbox_event_type_ck: event_type ~ '^[a-z_]+(\.[a-z_]+)+\.v[0-9]+$'. lift_app may DELETE published rows (0004).

CREATE TABLE platform.processed_event (
  subscriber   text NOT NULL,
  event_id     uuid NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subscriber, event_id)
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
CREATE INDEX idempotency_key_created_idx ON platform.idempotency_key (created_at);   -- 48 h cleanup
-- request_hash is text CHECK (~ '^[0-9a-f]{64}$'); lift_app may DELETE (cleanup, released claims; 0004).

CREATE TABLE platform.integration_credential (
  provider      text PRIMARY KEY,                   -- 'efactura','saltedge','elevenlabs',...
  ciphertext    bytea NOT NULL,                     -- AES-256-GCM
  nonce         bytea NOT NULL,
  key_version   int   NOT NULL,
  meta          jsonb NOT NULL DEFAULT '{}'::jsonb, -- non-secret: username, endpoint, expiry
  rotated_at    timestamptz NOT NULL DEFAULT now(),
  rotated_by    uuid NOT NULL                       -- FK to identity."user" added with that table (M1 phase 3)
);
-- Built in M1 phase 2 (migrations 0003, 0004): audit_log, outbox, processed_event, idempotency_key,
-- integration_credential.
```

### Notifications (M1: auth emails; in-app notifications from M2)

**Built for Telegram notices (migration `0099_telegram_bell_notices`, [ADR-097](DECISIONS.md#adr-097)):** `notifications.preference` (PK `user_id, category`; `category` one of `tasks`, `procurement`, `tenders`, `sales`, `billing`, `field`, `technical`; `bell` and `telegram` booleans; no row means both on) and `notifications.delivery_setting` (PK `user_id`; `quiet_enabled` default true, `quiet_from` 1200 and `quiet_to` 480 minutes of the Chisinau day in 30-minute steps, `quiet_from <> quiet_to`; `burst_limit` 3, 5 or 10, NULL = no limit; `quiet_mode` `silent` (default) or `hold`, migration `0101`; no row means the defaults). `telegram.outbound.silent` (migration `0101`) sends a message without sound. `telegram.notice` keeps each Telegram copy of a notice (`state` `held` | `sent` | `folded` | `summarized` | `dropped`; `send_after` is set exactly when held; `text` 1 to 4,096 characters; `keyboard` jsonb; the template's `permission` and `category`, re-checked when a held notice is released); partial indexes for held rows, folded rows per person and settled rows; `lift_app` may DELETE it (settled rows older than 30 days, in batches). All three reference `identity.user`. A person's own settings write no audit row (CLAUDE.md exception).

**Built for push notifications (migration `0131_web_push`, [ADR-119](DECISIONS.md#adr-119)):** `notifications.preference.push` (default true). `notifications.push_subscription`, one row per browser or phone with pushes on: `user_id`, `session_id` (no foreign key: an expired session keeps its device), `endpoint` (unique, https, at most 1,024 characters), `p256dh`, `auth`, `locale`, `user_agent`, `created_at`, `last_seen_at`, `last_ok_at`, `last_test_at`; the endpoint and both keys are secrets. At most 10 per person. `notifications.push_notice`, a notice on its way: `id` is the event's id, `notification_id`, `category`, `template`, `data`, `state` (`held` | `sent` | `folded` | `summarized` | `dropped`), `send_after` set exactly when held. Partial indexes for held, folded and settled rows. `lift_app` may DELETE both: devices when they are turned off or unseen for 60 days, settled notices after 30 days.

**Built in CRM revision 2, PR H part 2 (migration `0085_notifications_client_messages`, [ADR-086](DECISIONS.md#adr-086)):** `notifications.client_template` (name 1 to 80, `purpose` `debtor_reminder` | `payment_notice` | `stage_notice`, `channel` `sms` | `email` | `both`, `stage` only on a stage notice, `subject_ro/ru` up to 200, `body_ro/ru` 1 to 1000, `archived_at`, `version` for optimistic locking, created and updated by/at). `notifications.client_message` (client, purpose, `template_id` FK, channel, subject, body up to 2000, `recipients` jsonb array of `{channel, to}`, `status` `sent` | `postponed` (`client_message_sent_ck`: sent exactly when channel, body and at least one recipient are set), `related_type` / `related_id` / `related_key` (what it is about: `register.client`, `sales.milestone`, `projects.project` with the stage), `task_id` of a "Not now" task, created by/at); indexes `client_message_client_idx (client_id, created_at DESC)` and `client_message_related_idx`. The log is append-only: `lift_app` has SELECT and INSERT only (UPDATE, DELETE and TRUNCATE revoked in the migration). Each message also queues one `delivery` per recipient with template `client.message` (the text in `data`).

**Built in CRM revision 2, T1 (migration `0086_telegram_answers_question`, [ADR-087](DECISIONS.md#adr-087)):** `telegram.message.answers_question` boolean, default false: a typed answer to "which elevator?" (an address, or a code alone). Such a message only picks the elevator; the structurer, the stop reason and the visit's words skip it.

**Built for the bot's private-chat fixes (migration `0105_telegram_forwarded`, [ADR-091](DECISIONS.md#adr-091) amendment 2026-12-20):** `telegram.message.forwarded` boolean, default false: the message was forwarded from someone else (Telegram's `forward_origin`), so the bot answers in the sender's own language, not the forwarded words'.

**Built in CRM revision 2, T1 part 2 (migration `0087_servicing_log_false_call_rescue`, [ADR-087](DECISIONS.md#adr-087)):** `servicing.service_log_entry.kind` also takes `false_call` and `rescue` (`service_log_kind_ck`); both count as a visit on site for the roster.

**Built for the dispatcher link and UPS (migration `0129_register_link_ups`, [ADR-118](DECISIONS.md#adr-118)):** the four `register.elevator` columns above; `servicing.service_log_entry.kind` also takes `ups_discharge`; `servicing.ups_reminder(elevator_id PK, due_on, sent_on)`, FK by hand to `register.elevator`: the last reminder sent for a lift's due day, so it repeats after 7 days and a new due day starts afresh.

**Built in CRM revision 2, T2 (migration `0088_telegram_visit_close_reasons`, [ADR-088](DECISIONS.md#adr-088)):** `telegram.visit.close_reason` also takes `done`, `needs_parts`, `will_return`, `other` and `rescue` (`visit_close_reason_ck`; `visit_closed_ck`: `closed_by` is set for every reason but `day_end`); new `reminded_at` (the last "visit still open" reminder).

**Built in CRM revision 2, T3b (migration `0089_telegram_query_actions`, [ADR-090](DECISIONS.md#adr-090)):** `telegram.suggestion.status` also takes `archived` (counted as decided by `suggestion_decided_ck`); new `blocks_launch` (null = not asked, true or false = the installer's answer), `blocker_solved_at` and `blocker_solved_by` (FK `identity."user"`; `suggestion_blocker_solved_ck`: both or neither); partial index `suggestion_blocker_idx` on open blockers. New `telegram.query_question` (`message_id` FK message, `visit_id` FK visit, `asked_by` and `to_user_id` FK `identity."user"`, `text` 1 to 1000, `outbound_id` unique FK outbound (the bot message the reply must answer), `answer`, `answered_at`, `created_at`) and `telegram.query_task` (`task_id` PK FK `tasks.task`, `message_id`, `visit_id`, `created_at`): the card's questions and tasks. `tasks.task.source` also takes `query` (no `source_ref`).

**Built in Telegram bot v2, PR B (migration `0090_telegram_bot_v2_visits`, [ADR-091](DECISIONS.md#adr-091)):** `telegram.message.target_via` also takes `visit` (the sender's open visit took the message); `telegram.visit.close_reason` also takes `in_service`, `out_of_service` and `auto` (`visit_closed_ck`: `closed_by` is set for every reason but `day_end` and `auto`).

**Built in Telegram bot v2, PR D (migration `0091_telegram_bot_v2_cleanup`, [ADR-091](DECISIONS.md#adr-091)):** `telegram.chat.bot_member` also takes `admin` (the bot is an administrator that may delete messages, from Telegram's `my_chat_member`); `telegram.visit.chat_cleaned_at` marks a closed visit whose group messages were handled by the cleanup sweep (backfilled to `closed_at` for visits closed before, so old visits are never deleted; reopening clears it). The bell template `telegram.visit.auto_closed` needs no migration (the template check is a pattern). Migration `0094_telegram_visit_sweep_idx` adds the partial indexes `visit_open_day_idx` (`day` where open) and `visit_to_clean_idx` (`closed_at` where closed and not cleaned) for the one-minute sweeps.

**Built in Telegram bot v2, PR E (migration `0092_telegram_bot_v2_installation`, [ADR-092](DECISIONS.md#adr-092)):** `message_target_ck` and `suggestion_target_ck` let a `project` target also carry `elevator_id` (the project's lift the installer named); an `elevator` target still has no `project_id`.

**Built in M2 phase 9 (migration `0025`, [ADR-053](DECISIONS.md#adr-053)):** `notification` as below plus `notification_template_ck` (same pattern as `delivery`), FK `notification_user_fk` to `identity."user"`, and `notification_user_idx (user_id, created_at DESC)` for the inbox page next to the unread partial index. `notification_preference` is not built yet. Templates are validated in code (`notifications/service/inbox.ts`); M4 phase 2 added `projects.task.assigned` and `projects.task.department`, and phase 5 `procurement.request.created`, `procurement.goods.partial` and `procurement.goods.received` (ADR-095 later `tenders.suggestions.new`, `tenders.deadline.soon` and `tenders.tender.changed`), without a migration (the check is a pattern). `lift_app` has `SELECT, INSERT, UPDATE` (no `DELETE`; a retention job comes with Phase 5). Closing a month sets `billing_period.status = 'closed'` with `closed_at`, `closed_by`; reopening sets `review`, clears both and increments `reopen_count` (both updates guarded by the current status).

```sql
CREATE TABLE notifications.notification (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL,                        -- FK identity.user
  template    text NOT NULL,                        -- 'billing.statement.overdue'
  data        jsonb NOT NULL DEFAULT '{}'::jsonb,   -- ids and display values, never secrets
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz
);
CREATE INDEX notification_user_unread_idx ON notifications.notification (user_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE TABLE notifications.notification_preference (
  user_id     uuid NOT NULL,
  template    text NOT NULL,
  channel     text NOT NULL CHECK (channel IN ('in_app','email','telegram')),
  enabled     boolean NOT NULL,
  PRIMARY KEY (user_id, template, channel)
);

-- Built in M1 phase 4 (migration 0007); notification_id joins in M2 with notifications.notification.
CREATE TABLE notifications.delivery (
  id              uuid PRIMARY KEY,
  template        text NOT NULL,                    -- 'identity.set_password', 'identity.reset_password'
  channel         text NOT NULL CHECK (channel IN ('email','telegram','sms')),
  recipient       text NOT NULL CHECK (length(recipient) BETWEEN 3 AND 320),  -- email address or chat id
  locale          text NOT NULL CHECK (locale IN ('ro','ru','en')),
  secret_ciphertext bytea,                          -- the auth link, AES-256-GCM, context 'delivery:<id>'
  secret_nonce      bytea,
  secret_key_version int,                           -- all three NULL or all set; NULL unless status = 'queued'
  status          text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed')),
  attempts        int  NOT NULL DEFAULT 0,
  last_error      text,
  created_at      timestamptz NOT NULL,                     -- set by the service clock
  sent_at         timestamptz
);
CREATE INDEX delivery_queued_idx ON notifications.delivery (created_at) WHERE status = 'queued';
```

Channel `sms` (migration `0064`, [ADR-069](DECISIONS.md#adr-069)) carries a sealed sign-in or phone check code the same way; `recipient` holds the E.164 number. The secret is wiped when the email or SMS is sent, on the last failed attempt, and by the worker's sweep for a delivery still queued after 6 hours (a job that expired or was dead-lettered).

**Document emails (M8 phase 3, migration `0049`, [ADR-061](DECISIONS.md#adr-061)):** `data jsonb` (the values the text shows, validated per template in `notifications/service/documents.ts`; no secrets), `attachments jsonb` (`[{fileId}]`, 1 to 10, files of the template's owner module; `delivery_attachments_ck` also forbids a sealed secret beside them), `related_type` and `related_id` (both or neither, e.g. `billing.statement`; partial index `delivery_related_idx` for the sent-mail log), `requested_by` (the user who asked). `last_error` never keeps an email address (replaced by `<address>`). Document deliveries are not swept after 6 hours: they fail after their last retry and ring `billing.email.failed`.

### Register import (M1)

Built in M1 phase 10 (migrations `0016_register_import.sql`, `0017_import_indexes_checks.sql`). `kind` is only `register_full` for now: one workbook with every sheet. Every batch is a dry run first; the commit is a separate step on the same batch, so there is no `dry_run` column. `import_row` is the only register table the app may delete from, because a batch that is validated again replaces its rows.

```sql
CREATE TABLE register.import_batch (
  id            uuid PRIMARY KEY,
  file_id       uuid NOT NULL,                      -- FK documents.file
  kind          text NOT NULL DEFAULT 'register_full' CHECK (kind IN ('register_full')),
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','parsing','validated','committing','committed','failed')),
  row_count     int, ok_count int, error_count int,  -- CHECK all >= 0 when set
  summary       jsonb NOT NULL DEFAULT '{}',         -- counts per sheet and outcome
  failure_code  text,                                -- why a batch failed or a commit was refused (file_unreadable, validate_failed, changed_since_validation, ...)
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid NOT NULL,
  finished_at   timestamptz,
  committed_at  timestamptz, committed_by uuid,      -- FK identity."user"; committed_by is set when the commit is asked for
  CHECK (status <> 'committed' OR (committed_at IS NOT NULL AND committed_by IS NOT NULL))
);
CREATE INDEX import_batch_created_idx ON register.import_batch (created_at);
-- Plus plain indexes on file_id, created_by and committed_by (FK columns).

CREATE TABLE register.import_row (
  batch_id      uuid NOT NULL REFERENCES register.import_batch(id),
  sheet         text NOT NULL,
  row_no        int  NOT NULL CHECK (row_no >= 1),
  raw           jsonb NOT NULL,                      -- cell values; emptied to '{}' when the batch commits
  external_ref  text,
  outcome       text NOT NULL CHECK (outcome IN ('create','update','unchanged','error','warning')),
  errors        jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{field, code}]
  entity_type   text,
  entity_id     uuid,
  PRIMARY KEY (batch_id, sheet, row_no)
);
CREATE INDEX import_row_errors_idx ON register.import_row (batch_id) WHERE outcome = 'error';
```

Retention: a committed batch keeps only outcomes and entity ids. Rows of batches that are never committed, and the original file, are kept for now; a retention sweep is listed as tech debt in [PROGRESS.md](PROGRESS.md).

### Company directory (migrations `0053` to `0055`, ADR-046, ADR-062)

Schema `companydir`, migration `0053_companydir_core.sql` (built as `0021` on the parked branch, renumbered when it was brought onto the platform). A read-only copy of the ASP state register, replaced by each weekly file. Written only by the import job; nothing is hard-deleted except activity rows and the lookup sheets, which are replaced. `0054_companydir_grants.sql` (custom, security review 2026-12-13) revokes UPDATE on `company_change` from `lift_app`: the change log is insert-only. `0055_companydir_sync_run.sql` (generated, plus a hand-written FK, grant and backfill; Max 2026-12-13, progress display and manual upload) adds `sync_run`; `0056_companydir_sync_run_guards.sql` adds its review guards.

| Table | Key columns and rules |
|---|---|
| `snapshot` | one row per imported file: `snapshot_date` (from the title row), `file_sha256` (unique, so a file already seen ends as `unchanged`), `source` jsonb (URL, ETag, Last-Modified and length of the download, so an unchanged file isn't downloaded again; null for an upload), `file_id` (the uploaded original in `documents` for an "Upload Register File" run; null for a download), `outcome` (`running`, `applied`, `unchanged`, `rejected`, `failed`), row counts, `warnings` jsonb counts, `reject_reason`, `started_by` (FK `identity."user"`, null for the scheduled run). A `failed` row, or one still `running` after 15 minutes whose `sync_run` has not written in 15 minutes either, is taken over by the next import of the same file (one conditional UPDATE) and imported again in place |
| `sync_run` | one row per import run, from the request to its outcome, also when no snapshot row is made (same file, download failure): `trigger` CHECK (`schedule`, `manual`, `upload`), `phase` CHECK (`queued`, `checking`, `downloading`, `reading`, `applying`, then `done`, `unchanged`, `failed`, `rejected`), `requested_by` (FK `identity."user"`, null for the schedule), `requested_at`, `started_at`, `updated_at` (every progress write and a 30 s heartbeat), `finished_at`, `file_id` (set exactly when `trigger = 'upload'`, CHECK), `snapshot_id` (FK `snapshot`), counters `bytes_done`, `bytes_total`, `rows_read`, `rows_applied`, `rows_expected` (the last applied snapshot's row count, the estimate on screen), `error` (short code and detail, never register data, e.g. `download_failed: fetch failed`, `row_count: 30 rows, last file 42`, `stale`). Partial unique index `sync_run_one_active_uq` on `(true)` where the phase is queued or working: at most one run waits or works, so a second request fails (`sync_running`). The worker writes phase and counters in short UPDATEs on the pool, outside the import transaction (never awaited by it, so no lock or connection wait). A working run with no write for 15 minutes, or a queued one for 20, is shown failed (`stale`) and marked so by the next request or worker job. CHECK `sync_run_finished_ck`: the phase is active exactly while `finished_at` is null. Progress writes only touch an active run (`finished_at IS NULL`), so a stalled worker's late write can't revive a run marked stale; its final write may replace `stale` with the real outcome, never revive it (`0056`, database and security review 2026-12-13). Counters CHECK non-negative; indexes on `(requested_at DESC, id DESC)` and `snapshot_id`; fillfactor 70 (hot row). SELECT, INSERT, UPDATE for `lift_app`, no DELETE. `0055` backfills one run per existing snapshot (upload snapshots as `upload` with their file; a snapshot still running at deploy as `failed`/`stale`). Rollback: forward-only; dropping `sync_run` and its two migration rows loses only run history |
| `company` | `source_key` unique (the IDNO, else `legacy:<code>`, else `hash:<sha256>`; duplicates get a suffix and `duplicate_code`), `idno` text with a 13-digit CHECK and `idno_check_ok`, `legacy_code`, `name`, `name_norm` (Latin search form from `companydir/engine/normalize.ts`), `legal_form`, `address`, `cuatm`, `registered_on`, `liquidated_on`, `status` enum (`active`, `in_liquidation`, `insolvent`, `liquidated`, `removed`), raw leader and founder text, `warnings text[]`, `row_hash`, `first_seen_snapshot`, `last_seen_snapshot`; `fillfactor = 85` so the weekly `last_seen_snapshot` update stays HOT |
| `company_role` | leaders and founders: `kind` enum, `person_name`, `role_text` as written, `share_bp` (0 to 10000), `valid_from_snapshot`, `valid_to_snapshot` (closed, never deleted); partial unique index on open rows `(company_id, kind, person_name, coalesce(role_text,''))` |
| `company_activity` | `(company_id, licensed, code)` primary key; replaced per company (DELETE granted) |
| `activity_code` | lookup sheets, `(licensed, version, code)` primary key, `name`; replaced per file (DELETE granted) |
| `company_change` | per snapshot and company: `kind` enum (`new`, `name`, `address`, `status`, `leaders`, `founders`, `removed`), `old_value` and `new_value` jsonb; indexed by snapshot and by company; insert-only (no UPDATE or DELETE for `lift_app`, `0054`) |

Indexes for search ([ADR-062](DECISIONS.md#adr-062)): GiST trigram on `name_norm` (`gist_trgm_ops(siglen = 1024)`), so `ORDER BY q <<-> name_norm LIMIT n` is a KNN scan (the larger signature keeps its bounds useful on 305k names); btree `text_pattern_ops` on `name_norm`, `idno` and `legacy_code` for prefixes read in index order (`ORDER BY ... USING ~<~`), in any collation; btree on `cuatm`. The KNN filter `word <% name_norm` uses `pg_trgm.word_similarity_threshold` (default 0.6, not changed).

### Bank (M3, built phase 1, migration `0030`, ADR-057)

Schema `bank`, written only by `src/modules/bank/db/`. Privileges as the other module schemas (SELECT, INSERT, UPDATE for `lift_app`); every table also refuses row removal and TRUNCATE by trigger.

| Table | Columns | Rules |
|---|---|---|
| `bank_account` | `id`, `iban` UNIQUE (MD format), `currency` (`MDL`), `label`, `bank_bic`, `created_by`, `created_at`, `archived_at`, `archived_by` | lift.md's own accounts; IBAN and currency never change; archived accounts keep their lines |
| `bank_import` | `id`, `file_id` (documents.file), `file_sha256`, `format` (`fincombank_xml`, `1c_exchange`, `mt940`), `bank_account_id`, `statement_from/to`, `opening_bani`, `closing_bani` (null when the format has none), credit/debit totals and counts, `new_count`, `duplicate_count`, `status` (`queued → parsing → parsed → committing → committed`, or `failed` with `error_code`), `preview` jsonb, `error_detail`, `created_*`, `committed_*` | status only moves forward; committed and failed are final |
| `bank_transaction` | `id`, `bank_account_id`, `import_id`, `source` (`file`/`api`), `external_id` (the bank's line id), `document_number`, `booking_date`, `booked_at`, `value_date`, `direction`, `amount_bani` > 0, `currency`, `counterparty_name/iban/bic/idno`, `purpose` (≤ 1000), `raw` jsonb, `dedup_hash` UNIQUE, `status` (`unmatched`, `suggested`, `matched`, `categorized`) | only `status` changes (trigger); `UNIQUE (bank_account_id, external_id)`; dedup key in ADR-057 |
| `expense_category` | `id`, `code` UNIQUE, `name_ro/ru/en`, `applies_to` (`debit`, `credit`, `both`), `archived_at` | 11 seeded with fixed ids `01940000-0000-7000-8000-0000000000NN`; code never changes |
| `expense_rule` | `id`, `category_id`, `counterparty_iban`, `counterparty_idno`, `purpose_contains` (3 to 100 chars, plain text), `created_*`, `archived_*` | at least one matcher; only archived, once (trigger): a changed rule is a new rule |
| `match_suggestion` | `id`, `bank_transaction_id`, `rank`, `rule`, `client_id` or `expense_category_id` (exactly one), `plan` jsonb (statement ids and bani), `engine_version`, `status` (`open`, `accepted`, `rejected`, `superseded`), `decided_*` | decided once; what it proposed never changes |
| `transaction_match` | `id`, `bank_transaction_id`, `kind` (`client_payment` with `client_id` + `payment_id`, or `category` with `expense_category_id`), `rule`, `auto`, `decided_*`, `reversed_at/by`, `reverse_reason` (5 to 500) | one active decision per line (partial unique index); only reversed, once, with a reason |

Matching (M3 phase 6) locks the bank line `FOR UPDATE`, then billing locks the payment and statements; `0032` keeps one live billing payment per line. `0031` (M3 phase 4): partial unique index `bank_import_sha_live_uq` on `bank_import.file_sha256 WHERE status <> 'failed'` (the same bytes are imported once; a failed import may be uploaded again). Also in `0030`: FK `billing.payment.bank_transaction_id → bank.bank_transaction(id)`. FK columns pointing at `identity.user` are not indexed (lookups by user are rare), as in the other modules.

### Projects (M4, built phase 1, migration `0033`, ADR-058)

Schema `projects`, written only by `src/modules/projects/db/`. Privileges as the other module schemas (SELECT, INSERT, UPDATE for `lift_app`; no removal grant).

| Table | Columns | Rules |
|---|---|---|
| `project` | `id`, `number` UNIQUE (`PRJ-NNNN` from `project_number_seq`), `title` (1 to 200), `client_id` → register.client, `building_id` → register.building, `manager_id`, `current_stage` (`configuration`, `ordering`, `procurement`, `installation`), `status` (`active`, `on_hold`, `completed`, `cancelled`), `planned_start/end`, `description` (≤ 5000), `status_reason` (≤ 500), `sales_contract_id` → sales.sales_contract (FK and partial UNIQUE in `0037`, set once on insert, on that contract's site while it is not cancelled; trigger), `version`, `created_*`, `updated_*` | `completed` only at installation; number, client, building and author never change and a cancelled project stays cancelled (trigger); the service checks the building belongs to the client |
| `project_stage` | `id`, `project_id`, `kind`, `started_at`, `completed_at`, `completed_by`; UNIQUE (`project_id`, `kind`) | four rows made with the project; a stage started again keeps its first start |
| `task` | `id`, `project_id`, `stage` (its board column), `position` (≥ 0, dense per column), `title` (1 to 200), `description` (≤ 5000), `assignee_id`, `department_role` → identity.role(code), `due_on`, `status` (`open`, `done`, `cancelled`), `done_by/at` (set exactly when done), `version`, `created_*`, `updated_*` | stays on its project (trigger); open-task indexes by assignee and department |
| `task_comment` | `id`, `task_id`, `author_id`, `body` (1 to 5000), `created_at`, `deleted_at` | never edited; hiding is one-way (trigger) |
| `project_file` | `file_id` PK → documents.file, `project_id`, `task_id`, `permit_id` (`0079`; FK (`permit_id`, `project_id`) → permit), `created_*` | one owner per file; a task or a permit, not both; never changed (trigger) |
| `project_step` (`0079`, ADR-080) | `id`, `project_id`, `kind` (`shaft_construction`, `installation_design`), `status` (`not_started`, `in_progress`, `done`), `version`, `updated_by/at` (set together); UNIQUE (`project_id`, `kind`) | Configuration's steps, made with the project; project and kind fixed, every update adds 1 to `version` (trigger `project_step_guard`); no removal |
| `permit` (`0079`, ADR-080) | `id`, `project_id`, `authority` (`ctsic`, `inst`, `other`), `authority_name` (1 to 100, exactly when other), `status` (`to_prepare`, `submitted`, `approved`, `rejected`, `cancelled`), `responsible_id`, `submitted_on`, `received_on` (not before submitted), `document_number` (≤ 100), `notes` (≤ 2000), `cancel_reason` (3 to 500, exactly when cancelled), `version`, `created_*`, `updated_*`; UNIQUE (`id`, `project_id`); index (`project_id`, `created_at`); partial UNIQUE `permit_authority_live_uq` (`project_id`, `authority`) where not other and not cancelled | the Permits board; project, authority and author fixed, version counts updates, cancelled is final (trigger `permit_guard`); no removal. `0079` backfills CTSiC and INST (approved for projects past Configuration) and the steps, idempotently |
| `project_event` | `id` identity, `project_id`, `task_id`, `type`, `data` jsonb (ids and short display values), `actor_id`, `actor_label`, `at` | the project history, readable with `projects.read`: UPDATE, removal and TRUNCATE refused (trigger) |

Every change locks the project row `FOR UPDATE`. `0033` also gives `projects.read` once to the built-in office roles that lacked it (admin, accounting, servicing, installation, sales, legal, procurement); `syncCatalog` only adds permissions that are new in code.

### Sales (M6, built phases 1-6, migrations `0035`, `0036` and `0037`, ADR-059)

Schema `sales`, written only by `src/modules/sales/db/`. Privileges as the other module schemas (SELECT, INSERT, UPDATE for `lift_app`; no removal grant except `elevator_spec`, `0078`). Offers, contracts and milestones are added by `0036` (phase 4).

| Table | Columns | Rules |
|---|---|---|
| `opportunity` | `id`, `number` UNIQUE (`OP-NNNN` from `opportunity_number_seq`), `title` (1 to 200), `stage` (`lead`, `qualified`, `specification`, `offer`, `won`, `lost`), `position` (≥ 0, dense per column), `prospect_name/phone/email`, `source` (`phone`, `website`, `referral`, `existing_client`, `tender`, `other`), `client_id` → register.client, `building_id` → register.building, `owner_id`, `estimated_bani`, `notes` (≤ 5000), `lost_reason` (3 to 500), `closed_at`, `project_stage` (`idea`, `design_in_progress`, `design_approved`, `permit_issued`, `no_design_needed`, nullable) and `building_stage` (`planned`, `under_construction`, `shaft_built`, `finished`, `existing`, nullable) (`0078`, ADR-079), `version`, `created_*`, `updated_*` | a prospect name or a client; client and building together, required in Qualified, Specification and Won (not for Lead, Offer or Lost; an offer may go to a prospect since `0081`, ADR-082); the building belongs to the client (trigger on insert and on change of either); `lost_reason` exactly when lost; `closed_at` exactly when won or lost; number and author never change and won stays won (trigger) |
| `vendor_spec_request` | `id`, `opportunity_id`, `vendor_name` (1 to 200), `requirements` (1 to 5000), `needed_by`, `status` (`requested`, `received`, `cancelled`), `requested_*`, `received_*`, `cancelled_*`, `cancel_reason` (3 to 500); UNIQUE (`id`, `opportunity_id`) | received and cancelled are final; stays on its opportunity (trigger). Read only since `0078` (ADR-079): no service writes it, old rows are listed as history |
| `elevator_spec` (`0078`, ADR-079) | `id`, `opportunity_id`, `quantity` (1 to 50), `kind` (`passenger`, `freight`, `bed`, `panoramic`, `other`), `load_kg`, `speed_mps` numeric(4,2), `stops` (2 to 200), `travel_height_mm`, `shaft_width_mm`, `shaft_depth_mm`, `pit_depth_mm`, `headroom_mm`, `door_width_mm` (each > 0 and ≤ 200000, nullable), `machine_room` (`with`, `without`, nullable), `door_type` (≤ 100), `cabin_finish` (≤ 200), `notes` (≤ 2000), `version`, `created_*`, `updated_*`; index (`opportunity_id`, `created_at`) | the client's specification, one row per elevator type; `lift_app` may DELETE it (the only sales table); trigger `elevator_spec_guard`: id, opportunity, author and `created_at` fixed, every update adds 1 to `version` |
| `sales_file` | `file_id` PK → documents.file, `opportunity_id`, `spec_request_id`, `purpose` (`spec`, `contract_scan`, `other`), `created_*` | one owner per file; `spec` exactly when it answers a request; FK (`spec_request_id`, `opportunity_id`) keeps the request on the same opportunity; never changed (trigger) |
| `opportunity_event` | as `projects.project_event`, keyed by `opportunity_id` | the opportunity history, readable with `sales.read`: UPDATE, removal and TRUNCATE refused (trigger) |
| `offer` | `id`, `opportunity_id`, `number` (`OF-NNNN` from `offer_number_seq`, shared by its versions), `version`, `status` (`draft`, `submitted`, `approved`, `returned`, `superseded`), `building_type`, `document_locale` (`ro`, `ru`), `valid_until`, `notes` (≤ 5000), `draft_lines` jsonb, `vat_rule_id` → billing.vat_rule, `net/vat/gross_bani`, `submitted_*`, `decided_*`, `decision_note` (3 to 1000), `pdf_file_id` → documents.file, `revision`, `created_*`, `updated_*`; UNIQUE (`opportunity_id`, `version`) and (`number`, `version`) | one live (draft or submitted) per opportunity (partial UNIQUE); starts as an unpriced draft (trigger); totals and `vat_rule_id` exactly when submitted, gross = net + VAT; on submit the totals equal its `offer_line` rows, one per draft line (trigger); a submitted version is frozen: only submitted → approved or returned, returned → superseded, and the PDF set once (trigger); no removal (trigger) |
| `offer_line` | PK (`offer_id`, `position`), `description` (1 to 500), `quantity` numeric(12,3) > 0, `unit`, `unit_price_bani`, `net_bani`, `vat_treatment`, `vat_rate_bp`, `vat_bani` | written once, only while its offer is a draft (in the submitting transaction, `FOR SHARE` on the offer); never changed (trigger) |
| `sales_contract` | `id`, `offer_id` UNIQUE (null for a contract made by hand), `opportunity_id` (null for one made by hand without a lead), `origin` (`offer`, `manual`; `0081`, ADR-082), `title` (a manual contract's subject, 1 to 200), `client_id`, `building_id`, `status` (`awaiting_registration`, `registered`, `cancelled`), `total_gross_bani`, `register_contract_id` → register.contract, `project_id` → projects.project (FK and partial UNIQUE in `0037`; set once, only to the project made for this contract, trigger), `registered_*`, `created_*` | `offer`: only from its approved offer, with that offer's opportunity, site and total; `manual`: no offer, a title, and the site of its opportunity if it has one (the service wins that opportunity under its lock, so one lead gets at most one contract; the database itself does not forbid a second); both start unregistered (trigger; a manual one is registered in the same transaction); origin, title, offer and opportunity never change; terms fixed; registration and project set once (trigger); at commit its milestones add up to the total (deferred trigger); no removal |
| `contract_milestone` | `id`, `contract_id`, `position` (UNIQUE per contract), `label` (1 to 200), `amount_bani` > 0, `due_kind` (`signing`, `stage`, `date`) with `due_stage` (project stage) or `due_on`, `due_at`, `statement_id` (M8: FK `billing.statement`, unique, `0048`), `version`, `created_*`, `updated_*` | the contract's milestones add up to its total at commit (deferred constraint trigger); stays on its contract; fixed once billed (`statement_id` set once, and only when due: `due_at` set or `due_on` reached, Chisinau date by `clock_timestamp()`; the statement must bill this milestone, checked at commit); once due its amount, label and due terms are fixed, a date is never moved to today or earlier, and a new milestone is neither billed nor already due (M8, `0048`); no removal |

Every change to a column's order takes the advisory lock `sales.board` and then the opportunity row `FOR UPDATE`; offer changes lock the opportunity and then the offer. `0035` also gives `register.building.write` once to the built-in Sales role (ADR-059). `0038` (phase 7) makes `due_at` of a milestone set once, and in `register` only a servicing contract covers elevators (trigger on `contract_unit`, reading the contract `FOR SHARE`) while a contract with units keeps its kind, so installation and supply contracts are never billed monthly. `0037` links projects and sales contracts both ways (each side's trigger reads the other schema on purpose: the link is an invariant of both tables, as `register.building` is read by projects); the link job locks the contract `FOR NO KEY UPDATE`. `0036` adds VAT line kind `project_work` to `billing.vat_rule` and seeds it from 2026-01-01: residential exempt, commercial 20 % (editable data; the accountant reviews it).

### Tasks (general tasks, migration `0077`, ADR-076)

Schema `tasks`, written only by `src/modules/tasks/db/`. `lift_app` gets SELECT, INSERT and UPDATE; no removal grant; `lift_readonly` gets nothing.

| Table | Columns | Rules |
|---|---|---|
| `task` | `id`, `title` (1 to 200), `description` (up to 5000), `assignee_id`, `due_on`, `status` (`open`, `done`, `cancelled`), `elevator_id`, `project_id` (ids only, no cross-schema FK), `source` (`crm`, `telegram`, `roster` since `0080`, `purchase` since `0083`, ADR-084, `query` since `0089`, ADR-090), `priority` (`urgent`, `important`, `standard` default; `0082`, ADR-083), `source_ref` (the `telegram.message` id, or an id derived from the Telegram chat and message when the message was not kept; the `roster.entry` id for roster tasks; the `procurement.purchase_request` id for a Buyer's task), `done_by/at`, `version`, `created_by/at`, `updated_by/at` | `done_at` and `done_by` set exactly when not open; `source_ref` exactly for Telegram, roster and purchase tasks; one task per person per Telegram message (partial UNIQUE `task_source_assignee_uq`); indexes for the assignee's and the giver's lists and for a lift's or project's open tasks; never removed |
| `task_note` | `id`, `task_id` → task, `body` (1 to 2000), `created_by/at` (`0082`, ADR-083) | a running log; index by task and time; never edited or removed |
| `task_reminder` | `id`, `task_id` → task, `user_id` (who is reminded), `every_hours` (1 to 720), `next_at`, `sent_count`, `stopped_at/by`, `created_by/at` (`0082`, ADR-083) | stopped together (both or neither); one running reminder per task and person (partial UNIQUE `task_reminder_running_uq`); index of running reminders by `next_at` for the worker |
| `task` (ADR-099) | adds `due_minute` (minutes after midnight Chisinau on `due_on`, null = all day) and `remind_before` (`smallint[]`, minutes before a timed due) (`0128`) | a time needs a due day; the same reminder choices as meetings |
| `meeting` | `id`, `title` 1 to 200, `description` ≤ 5000, `location` ≤ 300, `guests` ≤ 500 (people outside the CRM, text only), `starts_at`, `ends_at`, `all_day`, `repeat_kind` none/daily/weekdays/weekly/biweekly/monthly, `repeat_until` or `repeat_count` (2 to 365, not both), `last_ends_at` (end of the last occurrence, null = no end), one of `elevator_id`, `project_id`, `client_id` (`meeting_one_target_ck`; ids only, no cross-schema FK), `organizer_id`, `status` scheduled/cancelled with `cancelled_by/at` (both or neither), `version`, `created_by/at`, `updated_by/at` (`0128`, ADR-099) | an occurrence lasts more than 0 and at most 14 days 1 hour; `meeting_range_idx` (`starts_at`, `last_ends_at`) on scheduled meetings; partial indexes per link |
| `meeting_participant` | PK (`meeting_id`, `user_id`), `answer` pending/going/not_going/maybe, `answered_at`, `reminder_minutes` (`smallint[]`, at most 3 of 0, 5, 15, 30, 60, 120, 1440; default 15 for new participants), `added_at`, `removed_at` (`0128`) | the organiser is a participant who answered Going; index (`user_id`, `meeting_id`) on present participants |
| `meeting_skip` | PK (`meeting_id`, `occurrence_on`), `created_by/at` (`0128`) | one cancelled occurrence of a repeating meeting (Chisinau day) |
| `reminder_sent` | PK (`item_id`, `occurrence_at`, `user_id`, `minutes`), `kind` meeting/task, `sent_at` (`0128`) | a reminder is sent once per occurrence, person and lead time, so a retried or late run rings nothing twice |
| `calendar_feed` | `id`, `user_id`, `token_hash` (SHA-256 hex of the link secret, never the secret), `created_at`, `revoked_at`, `last_read_at` (written at most every 15 minutes) (`0128`) | UNIQUE hash; one live link per person (partial UNIQUE `calendar_feed_live_uq` where not revoked) |

**Built in Telegram bot v2, PR F (migration `0093_tasks_in_progress`, [ADR-093](DECISIONS.md#adr-093)):** `task.started_at` and `task.started_by` (both or neither, `task_started_ck`): an open task its assignee took on ("In Progress" in lists; the status stays `open`). Reassigning clears them.

### Roster (maintenance and installation rosters, migration `0080`, ADR-081)

Schema `roster`, written only by `src/modules/roster/db/`. `lift_app` gets SELECT, INSERT and UPDATE; no removal grant; `lift_readonly` gets nothing.

| Table | Columns | Rules |
|---|---|---|
| `entry` | `id`, `team` (`maintenance`, `installation`), `person_id`, `start_on`, `end_on`, `elevator_id`, `project_id` (ids only, no cross-schema FK), `status` (`planned`, `visited`, `cancelled`), `note` (up to 1000), `visit_ref` (the servicing log entry that marked it Visited), `visited_at`, `cancel_reason` (3 to 500), `version`, `created_by/at`, `updated_by/at` | maintenance: an elevator and one day; installation: a project and `end_on` from `start_on` to 91 days later; `visited_at` exactly when Visited; a reason exactly when Cancelled; one live (not cancelled) entry per person, elevator and day (`entry_visit_live_uq`) and per person, project and start (`entry_crew_live_uq`); indexes for the week (`team, start_on, end_on`), a person and a project; trigger `entry_guard` keeps the team, person, target and author, makes every update count one version and keeps Cancelled final; never removed |

### Printing (QR printing, migration `0070`, ADR-072)

Schema `printing`, written only by `src/modules/printing/db/`. `lift_app` gets SELECT, INSERT and UPDATE; no removal grant; `lift_readonly` gets nothing (payloads hold sticker URLs).

| Table | Columns | Rules |
|---|---|---|
| `printer` | `id`, `name` (1 to 100), `kind` (`zebra`, `demo`), `serial` UNIQUE (`^[A-Za-z0-9-]{4,40}$`, stored upper case; `DEMO-` is kept for the demo printer), `secret_hash` (SHA-256 of a random 256-bit secret; the demo printer's secret is derived, not stored), `enabled`, `status` (`offline`, `online`, `error`), `status_detail`, `demo_state` (`ready`, `paper_out`, `ribbon_out`, `head_open`, `offline`), `last_seen_at`, `created_by/at`, `updated_at` | `demo_state` exactly for demo printers; disabled, never removed |
| `print_job` | `id`, `printer_id` → printer, `source_module` (for example `register.qr`), `source_ref` jsonb (the tag ids), `payload` (ZPL; cleared 30 days after the job ends), `label_count` (0 to 1000), `status` (`queued`, `sending`, `done`, `failed`, `unknown`, `cancelled`), `sending_since`, `error_code` (`paper_out`, `ribbon_out`, `head_open`, `printer_error`, `offline`, `no_answer`), `requested_by`, `created_at`, `finished_at` | `sending_since` exactly while sending; `finished_at` exactly once ended; at most one `sending` job per printer (partial UNIQUE `print_job_one_sending_uq`, so two gateways can't send two jobs to one printer); indexes for the claim (`printer_id, status, created_at`), the requester's list, the sweeps (open jobs by age) and the payload purge |

The claim is one `UPDATE ... WHERE id = (SELECT ... FOR UPDATE OF q SKIP LOCKED)` over enabled printers with no job `sending`; a claim that loses the unique index race returns nothing.

### Procurement (M4, built phase 5, migration `0034`, ADR-058)

Schema `procurement`, written only by `src/modules/procurement/db/`. Privileges as the other module schemas (SELECT, INSERT, UPDATE for `lift_app`; no removal grant). Quantities are `numeric(12,3)` with up to three decimals; the engine adds them as whole thousandths.

| Table | Columns | Rules |
|---|---|---|
| `supplier` | `id`, `name` (1 to 200), `idno` (13 digits, UNIQUE when set), `phone`, `email`, `note`, `archived_at`, `version`, `created_*`, `updated_*` | archived, never removed |
| `purchase_request` | `id`, `number` UNIQUE (`CA-NNNN` from `request_number_seq`), `origin_type` (`manual`, `project_stage`, `spare_part`), `origin_id` (a `projects.project_stage` or `servicing.spare_part_charge` row; null for manual), `project_id` → projects.project, `elevator_id` → register.elevator, `note`, `needed_by`, `status` (`new`, `ordered`, `partially_received`, `received`, `cancelled`), `supplier_id`, `order_reference`, `ordered_by/at`, `expected_on`, `received_at` (set exactly when received), `cancel_reason`, `cancelled_by/at` (set exactly when cancelled), `requested_by`, `version`, `created_at`, `updated_*` | inserted as `new` only; the origin must match its project or elevator (trigger; a removed spare part can't be an origin); number, origin and requester never change; status only forward (`new` to `ordered` or `cancelled`, `ordered` to `partially_received`, `received` or `cancelled`, `partially_received` to `received`); received and cancelled are final (trigger); one live request per spare part (partial UNIQUE where not cancelled) |
| `purchase_request_line` | `id`, `request_id`, `position` (UNIQUE per request), `name` (1 to 200), `code`, `quantity` (> 0), `unit` (1 to 20), `quantity_received` (0 to `quantity_ordered`, or `quantity` without one), `quantity_ordered` (`0113`, at least `quantity`, set by ordering from a quote), `safety_kind` (`0114`: `none`, `door_lock`, `safety_gear`, `overspeed_governor`, `buffer`, `rupture_valve`, `safety_circuit`, `uncontrolled_movement`; null = nobody has said) | added only to a new request; frozen once ordered; `quantity_received` only grows and only while ordered or partly received (trigger) |

`project_event` type `telegram.report` (M5 phase 8, no migration): a field report confirmed from Installation Queries, data `{text (at most 500 characters), reportRef}` (the suggestion id), written by `projects.recordFieldReport` as the reviewer. Servicing rows from Telegram carry `source = 'telegram'` (`idle_period.source_ref` = the suggestion id; `service_log` has no ref column).

`0075` (CRM revision 1, PR B) adds `purchase_request.assignee_id` → identity.user (who buys it, a holder of `procurement.manage` checked by the worker; partial index) and `reference_url` (`~* '^https?://[^[:space:]]+$'`, at most 500), both set at insert, plus `procurement.purchase_request_file (request_id, file_id UNIQUE, position)`, FK to `documents.file`: a spare part's photos, moved from `servicing` to `procurement` by the worker (`documents.transferFiles`).

`0034` also adds the FK `servicing.spare_part_charge.procurement_request_id → procurement.purchase_request(id)` with a partial index; the worker sets it once from the request (`servicing.link-procurement`, M4 phase 6), and `project_event` gains types `procurement.requested` / `procurement.received` (data `{requestId, number[, complete]}`). Changes lock the request row `FOR UPDATE` first, then its lines; ordering takes `FOR SHARE` on the supplier so it can't be archived meanwhile.

**Quotes and delivered cost (migration `0113_procurement_quotes`, [ADR-106](DECISIONS.md#adr-106)).** `quote.fx_typed` (`0115`) says whether the rate was typed or taken from the National Bank (ADR-107). Money in the quote's currency ends in `_minor` (hundredths), in lei in `_bani`. No `v_public_*` view shows these tables: prices are read only behind `procurement.quote.read`.

| Table | Columns | Rules |
|---|---|---|
| `quote` | `id`, `request_id`, `supplier_id` or `seller_name` (exactly one), `supply` (`import`, `domestic`), `vat_mode` (`included`, `added`, `none`), `currency` (`CNY`, `EUR`, `GBP`, `MDL`, `RON`, `TRY`, `USD`), `fx_rate` numeric(14,6) (1 for MDL), `fx_date`, `link` (http or https), the five costs `to_border_minor`, `insurance_minor`, `inland_bani`, `broker_bani`, `bank_bani` (**null = unknown, 0 = none**), `delivery_days`, `valid_until`, `note`, `vat_bp` and `procedure_fee_bp` (null until frozen), `frozen_at`, `chosen_at/by`, `withdrawn_at`, `version`, `created_*`, `updated_*` | written only while the request is `new` (trigger `guard_quote`); a withdrawn quote is final; one chosen quote per request (partial UNIQUE) |
| `quote_line` | PK (`quote_id`, `request_line_id`), `unit_price_minor` (null = not offered), `quantity` (at least the item's), `condition` (`new_original`, `new_compatible`, `refurbished`, `unknown`), `tariff_code` (4 to 9 digits), `origin` (`china`, `eu`, `turkey`, `other`; null inside Moldova), `duty_bp`, `duty_typed` (typed for this quote rather than from the rates) | the item belongs to the quote's request; frozen with the request or once the quote is withdrawn (trigger `guard_quote_line`) |
| `import_rate` | `id`, `kind` (`duty`, `procedure_fee`, `vat`), `tariff_code` (duty only; a shorter code covers the longer ones), `origin` (duty only, optional), `rate_bp` (0 to 10000), `effective_from`, `updated_by/at` | UNIQUE NULLS NOT DISTINCT (`kind`, `tariff_code`, `origin`, `effective_from`); seeded with VAT 20 % only |
| `purchase_cost` | `request_id` PK, `paid_bani` (> 0), `updated_by/at` | what was actually paid; only for an ordered request that isn't cancelled (trigger `guard_purchase_cost`) |
| `line_certificate` (`0114_procurement_safety`) | `file_id` PK → `documents.file`, `request_line_id`, `created_by/at`, `removed_by/at` | the EU declaration of conformity of a safety part; not on a cancelled request, removed only while the request is new (trigger `guard_line_certificate`). Trigger `guard_safety_order` refuses new → ordered while a line with a safety kind has no live certificate |
| `answer_reading` (`0117_supplier_answers`, [ADR-109](DECISIONS.md#adr-109)) | `id`, `request_id`, `answer` (the pasted text without contacts and bank details, up to 16,000), `status`, `failure`, `attempts`, `lease_until` (as `sourcing_search`), `draft` jsonb (what was read), `created_by/at`, `finished_at` | one open reading per person (`answer_reading_open_uq`); `answer` is there only while it waits or is read; `draft` is erased after 30 days; the app role can't delete rows |
| `sourcing_search` (`0116_part_search`, [ADR-108](DECISIONS.md#adr-108)) | `id`, `request_id`, `request_line_id`, `part_name`, `part_number`, `make`, `model`, `note` (what was sent out), `search_key` (the number without signs, or the item), `status` (`waiting`, `working`, `done`, `failed`), `failure` (`budget`, `not_configured`, `no_access`, `unavailable`), `attempts`, `lease_until`, `found` jsonb, `created_by/at`, `finished_at` | one open search per number (`sourcing_search_open_uq`); needs a number, or make and model; `found` holds the paid result only until it is sorted, so a retry doesn't pay again |
| `sourcing_candidate` (`0116`) | (`search_id`, `position`) PK, `match` (`exact`, `compatible`, `unsure`), `url` (https), `site`, `title`, `seller`, `country`, `price_text` (as written), `min_quantity`, `condition`, `quote`, `created_at` | what a page says, not a quote. The only procurement table with a DELETE grant: removed after 30 days by the worker |

Previous purchases of a part (`selectPreviousPurchases`) are read from earlier ordered requests with a chosen quote, matched by the part number without spaces and dashes; nothing is stored for them.

### Tenders (public tenders from MTender, migrations `0097` and `0098`, ADR-095)

Schema `tenders`, written only by `src/modules/tenders/db/`. `lift_app` has SELECT, INSERT, UPDATE (no removal grant: a rule is switched off, a decision is undone); `lift_readonly` gets nothing. Every user column has a hand-written FK to `identity."user"`. Amounts are bigint bani; in the jsonb snapshots they are strings of bani. Only tenders that matched the rules once are stored; a kept tender follows the source on every later change.

| Table | Columns | Rules |
|---|---|---|
| `tender` | `id`, `source` (`mtender`), `ocid` (UNIQUE with source), `stage_ids text[]`, `title` (1 to 2000), `description`, `buyer_name`, `buyer_idno`, `region`, `value_bani`, `currency`, `main_cpv`, `cpv text[]`, `matched_cpv text[]`, `matched_keywords text[]`, `procurement_method`, `tender_status`, `status_details`, `bid_deadline`, `enquiry_deadline`, `open_until` (the bid deadline while the source shows the tender open, else null), `published_at`, `source_changed_at`, `lots`/`items`/`documents`/`awards` jsonb (capped lists; document links only https on MTender hosts), `decision` (`suggested`, `participate`, `declined`), `decline_reason` (`not_our_profile`, `too_far`, `deadline_too_short`, `price`, `other`), `decision_note` (≤ 2000), `decided_by`, `decided_at`, `version`, `created_at`, `updated_at` | declined ⇔ a reason; suggested ⇔ no decider; the sync updates source fields without bumping `version` (they never conflict with a decision) |
| `participation` | `tender_id` PK → tender, `status` (`preparing`, `submitted`, `won`, `lost`, `withdrawn`), `lead_user_id`, `platform` (≤ 60), `guarantee_bani`, `guarantee_bank`, `guarantee_due_on`, `submitted_at`, `suggested_outcome` (`won`/`lost` read from the published awards), `notes` (≤ 2000), `questions` (≤ 2000, questions to the buyer, `0098`), `reminded_days` (the last deadline reminder sent: 3, 1 or 0, so each goes out once, `0098`), `version`, `created_*`, `updated_*` | created with the Participate decision; reminders only while the decision is Participate and the bid preparing or submitted; `submitted_at` required unless preparing or withdrawn; kept (not removed) when a preparing tender goes back to suggestions |
| `participation_lot` | PK (`tender_id`, `lot_id`), `price_bani`, `vat_included` | `lot_id` is one of the tender's lots or `-` (whole tender), checked by the service |
| `rule` | `id`, `kind` (`cpv`, `keyword`), `value`, `active`, `created_by`, `created_at` | UNIQUE (`kind`, `lower(value)`); a CPV is 8 digits with an optional check digit; keywords 2 to 80 characters, `*` at the end matches any ending; seeded with 5 CPV codes and 21 RO/RU keywords (ids from `gen_random_uuid()`) |
| `setting` | single row `id = 1`: `lookback_days` (1 to 365, default 90), `platforms text[]` (default `achizitii.md`, `Other`), `version`, `updated_by`, `updated_at` | |
| `sync_state` | `source` PK, `cursor` (the change feed's offset), `started_at` (the running read's token), `finished_at`, `last_ok_at`, `last_error`, `last_counts` jsonb, `requested_by`, `requested_at` | a read claims the row `FOR UPDATE`; cursor and finish writes go through only while `started_at` still matches (a read older than two hours loses its claim) |

Decisions lock the tender row, then the participation row (the sync takes them in the same order). Indexes: `tender_decision_open_idx (decision, open_until)`, `tender_changed_idx (source_changed_at)`; at a few thousand rows a year the tab queries are fine without more.

### Suggestions (improvement requests, migration `0102`, ADR-100)

Schema `suggestions`, written only by `src/modules/suggestions/db/`. `lift_app` gets SELECT, INSERT and UPDATE, and DELETE on `vote` only (taking support back); `lift_readonly` gets nothing. User columns have FKs to `identity.user`.

| Table | Columns | Rules |
|---|---|---|
| `request` | `id`, `number` (identity, unique, shown as #N), `kind` (`bug`, `feature`, `change`; `bug` since migration `0108`: an error report, whose `current_text` is required in Zod and means "what happened", `proposal_text` "what should have happened", `benefit_text` "steps to repeat it"), `page_path` and `page_label` (the window it came from, optional), `title` (3 to 200), `current_text`, `proposal_text` (up to 4000), `benefit_text`, `urgency` (`low`, `normal`, `high`), `status` (`new`, `review`, `planned`, `in_progress`, `done`, `declined`, `duplicate`), `planned_version` (up to 40), `decline_reason` (up to 500), `duplicate_of` → request, `author_id`, `author_role`, `version`, `created_at`, `updated_by/at` | `decline_reason` exactly when declined (`request_declined_ck`); `duplicate_of` exactly when duplicate and never itself; indexes by status and by author; never removed |
| `comment` | `id`, `request_id` → request, `author_id`, `body` (1 to 2000), `created_at` | only the author and managers write; never edited or removed |
| `vote` | `request_id` → request, `user_id`, `created_at`; PK (`request_id`, `user_id`) | one support per person; removed when taken back; the service refuses a vote on one's own request. User and `duplicate_of` FKs have no index of their own: users and requests are never removed |
| `attachment` | `file_id` (PK, a `documents.file` id, no cross-schema FK), `request_id` → request | a file belongs to one request |

The migration also adds category `suggestions` to `notifications.notification_preference` (`preference_category_ck`).

### News (company news and read marks, migration `0103`, ADR-100)

Schema `news`, written only by `src/modules/news/db/`. `lift_app` gets SELECT, INSERT and UPDATE (no DELETE); `lift_readonly` gets nothing. User columns have FKs to `identity.user`. CRM version notes are not stored: they are code (`src/modules/news/releases/`), one file per version.

| Table | Columns | Rules |
|---|---|---|
| `post` | `id`, `kind` (`event`, `important`), `title` and `body` (jsonb `{ro?, ru?, en?}`, at least one language; title up to 200, body up to 8000 in the schema), `image_file_id` (a `documents.file` id, no cross-schema FK), `pinned_until` (date), `status` (`draft`, `proposed`, `published`, `declined`, `archived`), `decline_reason` (up to 500), `author_id`, `published_by`, `published_at`, `version`, `created_at`, `updated_by/at` | `published_at` and `published_by` together, and set once published (`post_published_ck`); `decline_reason` exactly when declined (`post_declined_ck`, cleared on archive); `pinned_until` only on `important`; never removed (archived instead). Indexes `post_status_idx (status, published_at)`, `post_author_idx (author_id, created_at)`; the feed sorts by `coalesce(published_at, updated_at)`, unindexed on purpose (a few hundred posts a year) |
| `read` | `user_id`, `item_key` (`post:<uuid>` or `version:<name>#<changes>`, 5 to 60), `read_at`; PK (`user_id`, `item_key`) | a person's own read marks; inserted once (`ON CONFLICT DO NOTHING`). Index `read_item_idx (item_key)` for an Important post's readers. A version's key carries its number of changes, so a version that gains changes is unread again |

The migration also adds category `news` to `preference_category_ck`.

`0122_files_links` adds category `files` to `preference_category_ck` (notices about external links, ADR-111).

### Help (company notes under help articles, migration `0104`, ADR-100)

Schema `help`, written only by `src/modules/help/db/`. `lift_app` gets SELECT, INSERT and UPDATE (no DELETE); `lift_readonly` gets nothing. User columns have FKs to `identity.user`. The articles themselves are code (`src/modules/help/articles/`), so a note names its article by id.

| Table | Columns | Rules |
|---|---|---|
| `note` | `id`, `article_id` (the article id in code, `^[a-z][a-z0-9-]{1,59}$`), `body` (jsonb `{ro?, ru?, en?}`, at least one language, up to 4000 each in the schema), `image_file_id` (a `documents.file` id, owner module `help`, no cross-schema FK), `status` (`active`, `archived`), `author_id`, `version`, `created_at`, `updated_by/at` | never removed (archived instead); at most 20 active notes per article (service, under a per-article advisory lock); indexes `note_article_idx (article_id, status, created_at)` and `note_author_idx (author_id)`; `updated_by` has no index (users are never removed) |

### Currency (exchange rates, migrations `0115` and `0118`, ADR-107, ADR-110)

Schema `currency`; `lift_app` reads, inserts and updates, no DELETE; nothing for `lift_readonly`. `currency` is a code without a database check, the list is in `engine/currencies.ts` (EUR, USD, RON, CNY, GBP, TRY). Rates are lei for one unit, `numeric(14,6)`.

| Table | Columns | Rules |
|---|---|---|
| `official_rate` | `day`, `currency` (PK), `rate` (> 0), `read_at` | the National Bank's; a day is kept as first read |
| `bank_rate` | `day`, `currency` (PK), `buy`, `sell`, `updated_by` → `identity.user` (who typed it; empty when the worker read it, since `0118`), `updated_at` | our bank's, branch no. 3; `sell >= buy > 0`; a typed row is never replaced by the worker, typing replaces either; the audit log keeps every change |
| `bank_day_read` (`0118`) | `day` (PK), `read_at` | past days the rate service has answered for, also without a board; such a day isn't asked again |

### Assistant (the CRM assistant, migration `0112`, ADR-105)

Schema `assistant`, written only by `src/modules/assistant/db/`. `lift_app` gets SELECT, INSERT and UPDATE, and DELETE on `question`, `audio` and `budget_notice`; `lift_readonly` gets nothing (questions are private). User columns have FKs to `identity.user`.

| Table | Columns | Rules |
|---|---|---|
| `question` | `id`, `conversation_id`, `author_id`, `locale`, `page_article_id` (the help article of the window it was asked from), `body` (1 to 1,000), `spoken`, `status` (`waiting`, `working`, `answered`, `failed`), `attempts`, `lease_until`, `answer` (up to 2,000), `answered` (false: the help doesn't cover it), `guide_id`, `article_ids`, `company_rule`, `failure` (`budget`, `not_configured`, `no_access`, `not_heard`, `unavailable`), `speak`, `speech` (`none`, `waiting`, `working`, `ready`, `failed`), `speech_at`, `created_at`, `finished_at` | one open question per person (`question_open_uq`); `body` is null only for a spoken question that has no answer; deleted after 90 days |
| `audio` | `question_id` → question (cascade), `kind` (`question`, `answer`), `mime_type`, `bytes` (at most 1.5 MB), `created_at`; PK (`question_id`, `kind`) | a question's recording goes in the transaction that stores its words, and after an hour at the latest; a spoken answer after a day. Its data is left out of the nightly dump (`platform/backup/pg-dump.ts`) |
| `paid_call` | `id`, `question_id` (null once the question is deleted), `user_id`, `provider`, `purpose` (`pick`, `answer`, `hear`, `speak`; `find` and `sort` for part searches since `0116`, `read` for suppliers' answers since `0117`, `voice` and `talk` for the secretary's calls since `0133`), `model`, `reserved_micro_usd`, `cost_micro_usd`, token counts, `created_at`, `settled_at` | reserved at its highest cost before the call, settled after; an unknown outcome keeps the reservation; never deleted |
| `settings` | a row per budget: 1 the assistant, 2 the part search (`0116`, ADR-108, $30), 3 the voice secretary (`0133`, ADR-123, $50): `monthly_budget_cents` (0 to 100,000), `version`, `updated_by/at` | locked while a call is reserved, so parallel calls can't pass the budget |
| `budget_notice` | `month`, `line` (`assistant`, `search`, `secretary`; `0116`, `0133`), `level` (`warning`, `reached`); PK all three | each notice once a month; cleared when the budget changes |

### Secretary (the voice secretary, migrations `0133`, `0135` and `0136`, ADR-123)

Schema `secretary`, written only by `src/modules/secretary/db/`. `lift_app` gets SELECT, INSERT and UPDATE, and DELETE on `call` (its lookups go with it), `unanswered` and `person`; `lift_readonly` gets nothing (calls are private). User columns have FKs to `identity.user`. Its money is in `assistant.paid_call` and `assistant.settings` (row 3).

| Table | Columns | Rules |
|---|---|---|
| `call` | `id`, `user_id`, `session_id` (the sign-in it was started from), `locale`, `status` (`requested`, `ready`, `live`, `ended`, `failed`), `failure` (`budget`, `not_configured`, `no_access`, `unavailable`), `conversation_id`, `engine_id`, `token` (one-time, erased when the browser takes it), `greeting`, `paid_call_id`, `questions`, `created_at`, `started_at`, `ended_at`, `seconds` | one open call per person (`call_open_uq`); a conversation belongs to one call; deleted after 90 days |
| `lookup` | (`call_id`, `seq`) PK → call (cascade), `tool`, `outcome` (`ok`, `no_access`, `error`), `links` (jsonb: kind, id and name of each record opened; no amounts) | shown to the caller only, by their rights at that moment |
| `engine` | `locale` PK, `engine_id`, `issuer`, `keys` (the provider's public keys), `config_hash`, `synced_at` | one engine per language at ElevenLabs; brought up to date when the settings changed |
| `settings` | one row: the names, `tone`, `answer_length`, `jokes`, `instructions` (1,000), `voice_model` (`v4`, `flash`), `voice_id_ro/ru/en` (null: the default voice; `voice_id`, the one voice before `0135`, is no longer read and is to be dropped), `speed` (70 to 120 %), `stability`, `model` (`fast`, `thorough`), `version`, `updated_by/at` | only `secretary.manage` |
| `person` | `user_id` PK, `language`, `address_ro/ru/en` (60 each), `tone`, `answer_length`, `jokes`, `instructions` (1,000, on top of those in `settings`), `version`, `updated_by/at` | any active member of staff, also before they may call; null means as for everyone; the row is removed when nothing differs |
| `unanswered` | `id`, `locale`, `question` (300, the caller's own words, identifiers cut out), `created_at` | without the caller; 90 days |

## 7. ER diagram (MVP)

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

## 8. Later modules (outline)

| Schema | Tables (key columns) | Notes |
|---|---|---|
| `bank` (M3) | built: see "Bank" at the end of section 6 (migration `0030`) | `bank_consent` (API feed) only if the optional Berlin Group adapter is built |
| `projects` (M4) | built: see "Projects" at the end of section 6 (migration `0033`) | no `board_column` (the stages are the columns) and one assignee plus a department per task instead of `task_assignee` (ADR-058) |
| `servicing` additions (M4/M5) | `fault(id, elevator_id, reported_at, description, status, resolved_at)` (not built); **built M5 phase 3 (`0057`):** `elevator_assignment(id, elevator_id FK register.elevator, user_id FK identity.user, assigned_by, assigned_at, unassigned_by, unassigned_at)`, one live row per elevator and person (partial unique index), `unassigned_at >= assigned_at`, FK columns indexed | the plan's `daterange` with an exclusion constraint became assigned/unassigned timestamps with a partial unique index: same rule, simpler queries |
| `procurement` (M4) | built: see "Procurement" at the end of section 6 (migration `0034`) | no `purchase_order` until M8 (ordering is a status step on the request); a Telegram origin comes with M5; quotes and delivered cost since `0113`, safety parts since `0114` (ADR-106), web searches of parts since `0116` (ADR-108) |
| `sales` (M6) | built phases 1-4: see "Sales" in section 6 (`0035`, `0036`): opportunities, specifications, files, `offer`, `offer_line`, `sales_contract`, `contract_milestone` | no `lead` table (a lead is the first column) and no `offer_approval` (the decision lives on the frozen offer version); milestones are a table, not jsonb (ADR-059) |
| `telegram` (M5) | **built phases 2-3 (migration `0057`, [ADR-063](DECISIONS.md#adr-063)):** `chat(id, tg_chat_id UNIQUE, kind private/group/supergroup, title, status pending/approved/blocked, context maintenance/installation, decided_by/at, bot_member)` (an approved group always has a context; a private chat is approved without one); `chat_member(chat_id, tg_user_id, last_seen_at)` (who wrote in which group, for Telegram Users); `inbound_update(update_id PK, payload jsonb, received_at, processed_at, outcome)` (payload cleared 30 days after processing; the row stays as the dedup key); `user_link(id, user_id, tg_user_id, tg_username, tg_name, language_code, linked_at, unlinked_at/by, last_seen_at)` with one live link per user and per account (partial unique indexes); `link_code(code_hash PK sha256 hex, user_id, expires_at, used_at)`; `outbound(id uuid derived from its cause, tg_chat_id, reply_to, text 1-4096, keyboard jsonb, sent_at, tg_message_id, failed_at)`. FKs to `identity.user` by hand, each with an index; `outbound` is never both sent and failed (`outbound_state_ck`); `inbound_update_payload_idx` serves the 30-day sweep. **Built phase 4 (migration `0058`):** `message(id, chat_id, tg_message_id, tg_user_id, user_id, media_group_id, kind text/photo/video/voice/audio/document, text, sent_at, target_kind elevator/project/none, elevator_id, project_id, target_via code/qr/picked/burst/reviewer, burst_root_id, status awaiting_target/ready)` (unique per chat and Telegram message; `ready` exactly when a target is set, and a target always has its source; `message_target_ck` keeps kind and ids consistent); `media(id, message_id, tg_file_id, tg_file_unique_id, kind, size_bytes, file_id, status pending/stored/too_large/infected/failed)` (unique per message and file; the same file in another message is its own row, download dedup is phase 5's); `conversation(chat_id, tg_user_id PK, step pick/search, root_message_id, options jsonb, prompt_outbound_id, expires_at, closed_at)` (the bot's one open question per sender and chat; `prompt_outbound_id` is the cause-derived id of the question's outbound row, written in the same transaction, without an FK). `outbound` gained `callback_id` (the button press it answers), `clear_message_id` (the question whose buttons go away) and `toast` (only a toast on the press, no chat message; `outbound_toast_ck`, `outbound_sent_ck` allows a toast without a Telegram message id). FKs to `identity.user`, `register.elevator`, `projects.project`, `documents.file` by hand. **Built phase 6 (migration `0060`):** `message.structured_at` (set once, when the report was sorted, also for a photo with no words) and `message.structure_claimed_at`, `media.transcribe_claimed_at` (leases: one paid provider call at a time; a stale lease is taken over), partial index `message_unstructured_idx` (ready, unsorted reports, for the 2-hour sweep); `transcript(message_id PK FK, provider, model, language ≤ 8, confidence 0-1, text ≤ 20000)` (personal data: shown to reviewers, never logged or audited as text); `suggestion(id, message_id FK, position 0-9, kind idle_start/idle_end/part/visit/progress/media/other, origin structurer/button, target_kind elevator/project/none with elevator_id or project_id, proposal jsonb, status pending/confirmed/rejected/superseded, decided_by/at, reject_reason 1-500, applied_ref, version ≥ 1)` (unique per message, origin and position; `suggestion_target_ck` as on `message`; decided exactly when confirmed or rejected, a reason exactly when rejected; partial index on pending suggestions by target kind for the two review queues; FKs to `register.elevator`, `projects.project`, `identity.user` by hand). The proposal shapes per kind are checked by Zod in `telegram/engine/structure.ts`. **Built phase 7 (migration `0061`):** `conversation.step` also takes `detail` (a quick action waits for its reason, part or progress text; `options` holds `{action, at}`, the press time). Button suggestions (origin `button`) use positions 0-9 in press order and carry `proposal.button` and `proposal.at`. **Built phase 9 (migration `0063`):** `reminder(id, idle_period_id, day, elevator_id, user_id, sent_at)` (unique per stop and day; FKs to `servicing.idle_period`, `register.elevator`, `identity.user` by hand, each indexed); `message.target_via` also takes `reminder` (the answer to a reminder's button: the reminder's own Telegram message, already sorted, `structured_at` set). **Built phase 10 (migration `0065`):** `user_link.bot_locale` (null, `ro` or `ru`; the person's `/language` choice, which wins over Telegram's `language_code`); migration `0066`: `paid_call(tg_user_id, day, kind stt/llm, calls ≥ 1)` PK all but `calls` (paid provider calls per sender and Chisinau day; `tg_user_id` 0 is everyone's total; spent with a guarded upsert before each call). **Mobile app (migration `0068`, [ADR-066](DECISIONS.md#adr-066)):** `launch_use(hash text PK, 64 hex, tg_user_id bigint, used_at, index on used_at)`, the Mini App launches already used for a sign-in; rows older than an hour are deleted at the next sign-in (`lift_app` has `DELETE` and no `UPDATE` here). **Visits and live cards (migration `0071`, ADR-063 amendment 2026-12-14):** `visit(id, chat_id FK, elevator_id, day date (Chisinau), opened_by, opened_at, last_report_at, closed_at, closed_by, close_reason button/day_end, card_tg_message_id, card_version, card_sent_version)` (one open visit per chat and lift, partial unique `visit_open_uq`; closed exactly with a reason, `closed_by` exactly for `button`; `card_sent_version` never above `card_version`; FKs to `register.elevator` and `identity.user` by hand); `message.visit_id` FK (only on a lift report, `message_visit_ck`; partial index with `sent_at`); `message.kind` also takes `location` (a shared location, stored without its coordinates); `outbound.visit_id` FK + `card_version` (a card refresh: text drawn at send time; both or neither, never a toast, `outbound_card_ck`; `outbound_sent_ck` lets a skipped older refresh be marked sent without a message id); `outbound_toast_ck` now also allows a silent row that only removes an answered question (`clear_message_id`, no callback) | `update_id` PK gives webhook idempotency; outbound ids from the cause make a repeated job write no second reply |
| `reporting` (M7) | built phases 1-2: see "Reporting" below (`0039` to `0046`) | refreshed after a month is closed or reopened, nightly and on request (ADR-060) |
| `payroll` (M8) | built phases 5-6: see "Payroll" below (`0051`, `0052`) | replaces the old `salary_period`/`salary_line` outline (ADR-061) |
| `mail` (M9) | built phase 1: see "Mail" below (`0062`) | Gmail inboxes, personal and shared (ADR-065) |
| `files` (M9) | planned phase 7: `folder`, `folder_access`, `entry` | My Files and Shared Files on the documents bucket (ADR-065) |

### Payroll (M8, ADR-061)

Migration `0051`. Salaries are personal data: only `lift_app` has the schema (`lift_readonly` gets nothing; no `v_public_*` view), and every service needs an explicit-only `payroll.*` grant (`0050`). All `*_by` columns reference `identity.user`.

| Table | Key columns | Rules |
|---|---|---|
| `employee` | id, user_id (unique, optional staff login), name, position, iban (Moldovan format), employed_from, employed_to (inclusive), archived_at, version | archived, never deleted |
| `base_salary` | employee_id, amount_bani (> 0), effective `daterange` `[from, to)` | `EXCLUDE` no overlap per employee; a change is a new row: `lift_app` may update only `effective`, and trigger `base_salary_range_guard` lets it only end earlier, never inside an approved or paid month |
| `bonus_rate` | amount_bani (>= 0) per credited installation, effective | company-wide, `EXCLUDE` no overlap; same range rule (`bonus_rate_range_guard`) |
| `payroll_month` | month (first day, PK), status `draft`/`approved`/`paid`, inputs_hash, generated_*, approved_*, paid_*, payees (jsonb: employee id, name, IBAN as approved; `0052`), reopen_count, version | trigger `payroll_month_guard`: inserted as a fresh draft; draft → approved → paid; approved → draft only with reopen_count + 1; each step changes only its own columns and the version (approval sets payees, a reopen clears them; check: payees set exactly when not a draft); approved needs a generation; an approved month is frozen; paid is final |
| `installation_credit` | month, project_id (FK `projects.project`), employee_id | unique (project, employee); trigger: added or removed only while the month is a draft, never changed |
| `payroll_line` | month, employee_id, kind (`base`, `bonus`, `leave`, `addition`, `deduction`, `withholding`), subkind (withholdings: `income_tax`, `health_insurance`, `social_insurance`, `other`), amount_bani (> 0), days (leave, for the record), quantity (bonus), note, computed (exactly base and bonus), voided_by/at/reason | trigger `payroll_line_guard`: lines change only in a draft month (`month_is_draft` takes the month row `FOR SHARE`, so an approval and a line change can't race); a new line is not voided; a manual line is only voided, once, at the database's time; a computed line is deleted on regeneration, never voided. No payroll table can be truncated. `lift_app` has DELETE on this table and `installation_credit` only |

Net = gross (base + bonus + leave + additions − deductions) − withholdings, computed by the engine (phase 6); no tax rates are stored.


### Mail (M9, ADR-065)

Migration `0062_mail_core` (built M9 phase 1). Mail is personal data: only `lift_app` has the schema (`lift_readonly` gets nothing; no `v_public_*` view). A personal mailbox is read only by its owner and a shared one only by its members; services enforce that. All `*_by`, `owner_id`, `user_id` and `assignee_id` columns reference `identity.user`; `thread_client.client_id` references `register.client`; `attachment.file_id` references `documents.file`.

| Table | Key columns | Rules |
|---|---|---|
| `mailbox` | id, kind (`personal`, `shared`), provider (`gmail`, `zoho`; migration `0127_mail_zoho`), address (citext), owner_id (personal only), display_name, status (`connecting`, `active`, `paused`, `error`, `disconnected`), history_id, last_sync_at, error_code, connected_by/at, disconnected_at, version | never deleted; partial unique: one live (not disconnected) row per address and one live personal mailbox per owner; `lift_app` may update only status, cursor, sync and display columns |
| `mailbox_secret` | mailbox_id (PK), ciphertext, nonce, key_version, scope | Google's refresh token or Zoho's app password, sealed with `CREDENTIALS_MASTER_KEY` (context `mail:mailbox:<id>`); deleted on disconnect |
| `oauth_code` | id, mailbox_id, user_id, sealed code, expires_at | deleted once the worker exchanged it or it expired |
| `inbox_member` | (mailbox_id, user_id), added_by/at | shared mailboxes; removed by delete |
| `label` | (mailbox_id, gmail_id), name, system | Gmail labels, replaced on sync |
| `thread` | id, mailbox_id, gmail_thread_id (unique per mailbox), subject, last_message_at, status (`open`, `assigned`, `done`; shared only), assignee_id, version | unique `(id, mailbox_id)` so children prove their mailbox; indexes for the inbox list `(mailbox_id, last_message_at desc)`, the retention purge `(last_message_at)` and the shared queue `(mailbox_id, status)` where status is set |
| `thread_client` | (thread_id, client_id), match (`exact`, `domain`, `manual`, `removed`) | migration `0111_mail_queue`: `manual` = linked by hand; `removed` = unlinked by hand, kept so the sync does not guess it again and never shown; an exact address match can't be unlinked. No updates; re-matching deletes and inserts; index `(client_id, thread_id)` for the client page |
| `message` | id, (thread_id, mailbox_id) FK to the thread, gmail_id (unique per mailbox), rfc_message_id, direction, sent_at, from_name, subject, snippet, body_text and sanitized body_html (1 MB each), size_bytes, label_ids, unread, trashed | header values are bounded (rfc_message_id 3-998, subject and snippet 1000, from_name 500 characters) so a crafted message can't break an index; the importer truncates before insert. A copy of Gmail: `lift_app` may update only label_ids, unread and trashed |
| `message_location` | (mailbox_id, folder, uid_validity, uid) PK, message_key, seen, internal_date, missing | migration `0127_mail_zoho`, Zoho only: where the copies of a message are on the IMAP server. `message_key` is the fixed key kept in `message.gmail_id` (no FK: a skipped message has a place and no row). `missing` = not seen in the last run; the message goes when a second run misses all its places. Cascades with the mailbox. `lift_app` may update every column except the place itself, and delete; index `(mailbox_id, message_key)` |
| `participant` | (message_id, role, position), address (citext, 3-320 characters, indexed), name (500) | role `from`, `to`, `cc`, `bcc`, `reply_to`; never updated |
| `attachment` | id, message_id, gmail_attachment_id, content_id, filename, mime_type, size_bytes, file_id, state (`remote`, `stored`, `too_large`, `blocked`, `pending_scan`) | `stored` exactly when file_id is set; only file_id and state change |
| `thread_link` | (thread_id, entity_type, entity_id), created_by/at | entity type `idle_period`, `purchase_request`, `project_task` (no FK: three schemas) |
| `outgoing` | id (chosen by the browser), kind (`new`, `reply`, `reply_all`, `forward`), (thread_id, mailbox_id) FK to the thread (thread_id null exactly for `new`), source_message_id (the message answered or forwarded; `ON DELETE SET NULL`), requested_by, from_name (200), to/cc/bcc arrays (1-50, 0-50, 0-50), subject (1000), body (256 KB), with_signature, signature_html (as it was when written, 64 KB), attachment_file_ids and forward_attachment_ids (up to 20 each), status, gmail_id, error_code, refused_addresses (`0127`: who the server refused while the others got it), requested_at, queued_at, attempted_at, sent_at | migration `0110_mail_compose`. Trigger `outgoing_guard`: inserted as queued; queued → sent or failed, failed → queued or discarded; sent and discarded are final (only a deleted source may still be cleared); only the status, `queued_at` and `attempted_at` columns change. Partial indexes for the open ones `(mailbox_id, requested_at)` and the sent ones `(mailbox_id, sent_at)` |
| `signature_template` | id = 1, html (32 KB), updated_by/at | the company template |
| `address_signature` | address (citext PK), body (32 KB, as typed), updated_by/at | migration `0110`: one address's own signature, a person's or a shared inbox's; deleting it goes back to the company one; written only with `mail.signature.manage` |
| `signature` | user_id (PK), html (32 KB), updated_by/at | never used, replaced by `address_signature` (Max 2026-12-13: one signature per address); dropped in a later release (PROGRESS delete-zone) |
| `public_domain` | domain (citext PK), added_by/at | public mail providers never used for domain matching; seeded with common providers |

Exception to "`ON DELETE NO ACTION` everywhere" (section 1): a thread's messages, participants, attachments, client matches, links and replies, and a mailbox's secret, codes, members, labels and message places, cascade. Retention and erase delete whole threads; mailboxes are never deleted. `lift_app` may `DELETE` on `thread`, `message`, `message_location`, `oauth_code`, `mailbox_secret`, `inbox_member`, `label`, `thread_client`, `thread_link`, `public_domain` and `address_signature`. The sync keeps an emptied thread while an answer in it is queued or failed, so an unsent text is not lost. A deleted thread's stored attachment files (`attachment.file_id`, `outgoing.attachment_file_ids`) are not removed by the cascade: the purge and erase jobs (phase 8) collect them first and delete them in `documents` unless a Files entry keeps them. `message`, `attachment`, `mailbox` and `outgoing` use column-level UPDATE grants, so a column added later needs its own `GRANT UPDATE (column)`.

Read indexes (M9 phase 4, part of `0062_mail_core`): `thread_mailbox_last_idx` is `(mailbox_id, last_message_at DESC, id DESC)` for keyset paging, and `message_unread_idx` on `(mailbox_id) WHERE unread AND NOT trashed` serves unread counts. `mailbox.history_id` holds `backfill:<history id>` while the 90-day backfill runs (the start it will follow history from), then the plain Gmail history id. For a Zoho mailbox it is `imap` once the first copy is complete, and empty before.

### Files (M9, ADR-070)

Migration `0067_files_core`. My Files and Shared Files keep their bytes in `documents.file` (owner module `files`); these tables hold the folders, the places of files and the rights. Only `lift_app` has the schema (`lift_readonly` gets nothing). All `*_by`, `owner_id` and `user_id` columns reference `identity.user`; `entry.file_id` references `documents.file`.

| Table | Key columns | Rules |
|---|---|---|
| `folder` | id, space (`private`, `shared`), owner_id (private only), parent_id, root_id (shared only; a top folder is its own root, `folder_top_root_ck`), name (1-200), created_by/at, deleted_at/by | moved only by a restore from the bin (`0121_files_bin` grants `UPDATE` on `parent_id` and `root_id`; a binned folder goes only under a living one, so no cycles); owner and space never change; unique live name per place, case-insensitive (`folder_live_name_uq`); shared top folders are unique per creator, so a taken name reveals nothing; `lift_app` may update only name, parent, root and the bin columns; `folder_bin_idx` (partial, on `deleted_at`) serves the bin and the purge |
| `folder_access` | (folder_id, user_id), level (`read`, `write`, `delete`, `manage`; `delete` since `0119_files_delete_level`; `0120_files_split_delete_right` turned every `write` into `delete` when `write` stopped deleting, ADR-111), granted_by/at | rights live on shared top folders only and cover everything inside; removed by delete |
| `entry` | id, space, owner_id, folder_id (null only at the top of My Files), file_id, created_by/at, deleted_at/by | a document is in one live place (`entry_file_live_uq`); `entry_private_top_idx` serves the top of My Files; only folder_id and the bin columns are UPDATE-granted; `entry_bin_idx` like `folder_bin_idx` |
| `link` | id, token_hash (SHA-256, `link_token_uq`), password_hash (scrypt), entry_id or folder_id (exactly one, `link_target_ck`; no foreign key, the bin may purge the target), recipient (1-200), created_by/at, expires_at, closed_at/by (`closed_by` null: closed itself after too many wrong passwords), failed_attempts | external links (`0122_files_links`, ADR-111); `lift_app` may update only the closing columns and `failed_attempts`; deleted 365 days after they ended |
| `link_event` | id, link_id (cascade), kind (`opened`, `downloaded`), entry_id, at | nothing about the visitor; insert only; deleted after 365 days |
| `link_attempt` | (link_id, address_hash), window_start, count | wrong passwords per visitor; the address is an HMAC with the link's own key, so it can't be matched between links; deleted after a day |

Delete moves a folder, its subfolders and their entries to the bin with one timestamp (`binFolder`); the bin locks the tree first and a create locks its parent `FOR SHARE`, so nothing lands live under a binned folder. Folders nest at most 20 deep. An item stands on its own in the bin when its folder is not there with the same timestamp; a restore brings back everything with that timestamp (`db/bin.ts`). `lift_app` may `DELETE` on all three tables (removed rights, and the nightly `files.purge-bin` 30 days after binning, ADR-111); a folder's rights, subfolders and entries cascade, so the purge deletes files first and keeps a folder over anything that has not expired. The purge leaves the `documents.file` row as a tombstone: `deleted_at` set, `original_name` = `deleted`, its object removed by `documents.erase-file`.

### Reporting (M7, ADR-060)

**Published views (`0039` to `0045`).** Each module publishes read-only views in its own schema; they are a column contract (pinned by `tests/integration/public-views.test.ts`; changes follow expand/contract) and carry no IDNO, IBAN, contacts, bank counterparties or purposes. Day ranges are `from_day` inclusive, `until_day` exclusive (null = open).

| View | Columns | Rows |
|---|---|---|
| `billing.v_public_receivable` | statement_id, client_id, contract_id, period_month, due_date (effective, after approved deferrals), total_bani, paid_bani, outstanding_bani, overpaid_bani, payment_status, receivable_id, department (`0084`, ADR-085) | statements with a live version and receivables added by hand not voided (since `0084`); built on `billing.v_item` |
| `billing.v_public_client_credit` | client_id, unallocated_bani | per client, non-voided payments minus active allocations |
| `billing.v_public_period` | month, status, closed_at, reopen_count | billing months |
| `billing.v_public_statement_state` | statement_id, period_month, version_status, inputs_stale, needs_regeneration | every statement with its latest version's status, `cancelled` versions skipped (`0109`) |
| `billing.v_public_efactura_problem` | state, n | submissions failed, rejected or unknown |
| `billing.v_public_vat_rule` | building_type, line_kind, treatment, rate_bp, valid_from, valid_until | VAT rules |
| `servicing.v_public_idle_period` | id, elevator_id, from_day, until_day, status, affects_fee | not deleted |
| `servicing.v_public_open_item` | kind (`idle_reported`, `part_requested`), n | counts waiting for the office |
| `register.v_public_client` | id, name (short or legal), archived | clients |
| `register.v_public_fee` | fee_version_id, contract_id, client_id, building_type, from_day, until_day, monthly_fee_bani | fees of units on active servicing contracts, for the days fee, coverage and contract all hold |
| `register.v_public_quarterly` | contract_id, from_day, until_day | ranges in which a contract is billed by quarter, not cancelled (`0124`, ADR-113) |
| `bank.v_public_transaction` | id, booking_date, direction, amount_bani, status, category_code | bank lines with their live category |
| `projects.v_public_project` | id, current_stage, status, created_at | projects |
| `projects.v_public_open_task` | project_id, stage, due_on | open tasks of active or on-hold projects |
| `procurement.v_public_request` | id, status, supplier_id, supplier_name, expected_on, ordered_at, origin_type | purchase requests |
| `sales.v_public_opportunity` | id, stage, source, estimated_bani, created_at, closed_at | opportunities |
| `sales.v_public_offer_pending` | n | offers waiting for approval |
| `sales.v_public_milestone` | id, contract_id, contract_status, amount_bani, due_kind, due_stage, due_on, due_at, statement_id | payment milestones |

**Schema `reporting` (`0046`).** `refresh_run(id, trigger IN nightly|period_closed|period_reopened|manual, status IN ok|failed, started_at, finished_at, duration_ms, error_code)`: append-only log (`lift_app` SELECT, INSERT); error code set exactly when failed. Materialized views, each with the UNIQUE index `REFRESH ... CONCURRENTLY` needs, built only over `v_public_*` views (`pnpm sql:check`): `mv_receivable_by_client_due` (client, due date, department since `0084`, outstanding, overpaid), `mv_client_credit` (overpaid plus unallocated per client), `mv_billing_month` (24 months: statements by latest version status, buckets draft, approved, uploaded, signed and other adding up to the total; stale; billed and collected from live versions), `mv_idle_by_month` (12 months: confirmed stop days up to today, and elevators), `mv_project_stage`, `mv_open_supplier_order`, `mv_bank_month_category` (24 months; key = category code, `~client_payment` for a line matched to a payment, `~none`), `mv_sales_leads_by_day` (120 days), `mv_sales_pipeline` (open stages), `mv_milestone` (not invoiced, contract not cancelled), `mv_fee_version`. The migration fills them once. `register.v_public_fee` holds active servicing contracts only (enough for the forecast; past months come from statements). `reporting.refresh_all()` (`SECURITY DEFINER`, empty `search_path`, lock timeout 5 s, `EXECUTE` only for `lift_app`; the caller runs it in its own transaction with `statement_timeout` 120 s, since a timeout set inside the function would not apply) is the only way to refresh: a transaction advisory lock makes a concurrent call return `{skipped: true}`, the first fill is plain and later ones concurrent so readers never wait. The worker writes the `refresh_run` row.

---

## 9. Migration strategy

- Drizzle schema files per module generate SQL migrations (`drizzle-kit generate`); exclusion constraints, triggers, generated columns, extensions and grants are hand-written SQL migrations in the same ordered folder. All migrations are reviewed in PRs.
- Forward-only. Expand/contract for breaking changes: add nullable column, backfill in a job, switch code, enforce constraint in a later release, drop in a third.
- The `migrate` container runs with `lift_owner` and a `lock_timeout` of 5 s so a migration never blocks production for long.
- Seed migrations are idempotent: natural keys (`role.code`, `permission.code`) use `ON CONFLICT DO UPDATE`; rows with uuid keys use **fixed literal uuids** in the seed file; `vat_rule` seeds use `ON CONFLICT DO NOTHING` (an exclusion constraint can't arbitrate `DO UPDATE`).
- Before each production migration, pgBackRest takes an incremental backup.
- Each migration file is prefixed with a sequence number and the owning module, for example `0007_billing_statement_immutability.sql` (`drizzle-kit generate --custom --name`). Generate per module with `schemaFilter` so a migration touches one module's schema, except seed, grant and cross-schema FK migrations. Parallel branches conflict on `meta/_journal.json`: rebase and regenerate, never hand-merge it.
- Creation order in M1: extensions and schemas, `identity`, `documents`, `register`, `servicing` (`qr_scan`), `notifications`, `audit`, `platform`, then cross-schema FKs, triggers and grants. M2 adds the rest of `servicing` and `billing`.
- pg-boss owns the `pgboss` schema. Its migration runs in the `migrate` container as `lift_owner`; app and worker start pg-boss with `migrate: false`. `installJobs` (`src/platform/jobs`, called by `scripts/migrate.ts` after the Drizzle migrations) installs or upgrades pg-boss, creates every queue from `src/worker/queues.ts` and grants `lift_app` DML on the job tables, only `SELECT, UPDATE` on `pgboss.version` and `pgboss.queue`, and `EXECUTE` except `create_queue` and `delete_queue`; tables a later pg-boss version adds get their grants on the next `migrate`. This is the one schema no module owns.
- The Drizzle migrator wraps each migration in a transaction, so `CREATE INDEX CONCURRENTLY` needs a separate manual step (not needed at current volume).
- Never `drizzle-kit push` or introspect: both are blind to exclusion constraints and triggers.

### Drizzle mapping notes

- `customType` for `daterange` (with a tested parse/serialize helper in `platform/dates`), `citext`, `bytea`, `point`.
- `date` columns use `mode: 'string'`; `numeric(12,3)` stays a string until `platform/money` parses it exactly; `bigint` uses `mode: 'bigint'`.
- Better Auth's CLI output is hand-edited: `pgSchema('identity')`, uuid column types, a uuid v7 `generateId`, the `role_code` FK. `identity.role` is seeded before the first user. Better Auth's own admin-plugin role, ban and impersonation features are not used.
- Every table, constraint and trigger added to the database is added to this document in the same pull request.

## 10. Database roles and seed data

| Role | Used by | Rights |
|---|---|---|
| `lift_owner` | `migrate` container only (the plan's "migrator") | owns all schemas, DDL |
| `lift_app` | `app` and `worker` | `SELECT, INSERT, UPDATE` on module schemas; `DELETE` only where soft delete isn't the rule (drafts, sessions, idempotency keys, published outbox rows, company-directory activity rows and lookup sheets, Files rights, folders and entries for the bin purge, ADR-070, and old external links with their tries and events, ADR-111; used Mini App launches, `telegram.launch_use`; settled Telegram notices after 30 days, `telegram.notice`, ADR-097; the secretary's calls, unanswered questions and formats per person, ADR-123; push devices and settled pushes, `notifications.push_subscription` and `push_notice`, ADR-119; the assistant's questions after 90 days, its recordings and a changed budget's notices, ADR-105; removed profile photos, `identity.user_photo`, ADR-120); no `DELETE` or `TRUNCATE` on `statement`, `statement_version`, `invoice`, `payment`, and `DELETE` on `statement_line`, `invoice_line`, `invoice_statement` only for drafts (triggers, migration 0023), `payment_allocation`, `efactura_submission`; `INSERT, SELECT` only on `audit.audit_log`; DML on the `pgboss` job tables (no queue or version changes, section 10 note); no DDL; business time zone set per connection (section 1) |
| `lift_readonly` | reporting, ad-hoc analysis | `SELECT` on `v_public_*` views and `reporting` |
| `lift_backup` | pgBackRest | replication and backup |

How it is built (migration `0002_platform_roles_grants.sql`):

- `lift_app` and `lift_readonly` are `NOLOGIN` group roles, created by the migration only when missing (so a deployment may pre-create them and run migrations without `CREATEROLE`). Login users join them. The app's login is created by the `migrate` step, not by a migration file: with `DATABASE_APP_PASSWORD` set, `scripts/migrate.ts` calls `ensureAppLogin` (`src/platform/db/app-login.ts`, Phase 5), which creates `DATABASE_APP_LOGIN` (default `lift_app_login`) as `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`, a member of `lift_app` with `CONNECT`, or sets its password on every run, so rotation is a variable change and a redeploy. The password lives only in the deployment's secret store; `migrate` connects with the owner's `DATABASE_MIGRATE_URL`, app and worker with the login's `DATABASE_URL`. `tests/integration/app-login.test.ts` proves the attributes, no DDL, rotation and the name checks; CI's auth e2e runs app and worker as this login.
- `REVOKE CREATE ON SCHEMA public FROM PUBLIC` and `REVOKE ALL ON DATABASE … FROM PUBLIC`: only `lift_app` and `lift_readonly` get `CONNECT`, nobody gets `TEMP`. `lift_app` has `USAGE` on the module schemas and no `CREATE` anywhere. Functions are not executable by `PUBLIC` by default; `lift_app` gets `EXECUTE` in the module schemas.
- Every migration runs as `lift_owner`: default privileges only cover objects created by the role that set them.
- Default privileges for tables the owner creates: `SELECT, INSERT, UPDATE` in the module schemas, `SELECT, INSERT` in `audit`, `USAGE, SELECT` on sequences. `DELETE` is granted table by table in the migration that creates a table where hard delete is allowed. Immutable tables (`statement_version`, `statement_line`, `payment`, `payment_allocation`, `efactura_submission`, M2) also lose `UPDATE` or get an immutability trigger in their creating migration. The `pgboss` schema and its grants arrive with the worker (M1 phase 4).
- `lift_readonly` reads no module table and no per-client row: it has `USAGE` on `billing`, `sales`, `servicing` and `reporting`, and `SELECT` only on the views that hold counts (`v_public_period`, `v_public_efactura_problem`, `v_public_vat_rule`, `v_public_open_item`, `v_public_offer_pending`) and the aggregate reporting views (`mv_billing_month`, `mv_idle_by_month`, `mv_project_stage`, `mv_bank_month_category`, `mv_sales_leads_by_day`, `mv_sales_pipeline`). `lift_app` reads every published and reporting view, SELECT only (each view revokes the default `INSERT`/`UPDATE`); the views run with their owner's rights, so in code only `src/modules/reporting/db/` reads them, behind the reporting permission checks (`pnpm sql:check`).
- The time zone travels as a startup parameter (`options=-c TimeZone=…`). A connection pooler in transaction mode (PgBouncer) rejects it unless configured with `ignore_startup_parameters`; if one is added, set the zone there.
- `tests/integration/roles.test.ts` proves it: no DDL, no `TEMP`, no `CONNECT` for other roles, no `DELETE` or `TRUNCATE` by default, append-only `audit`, only published views for `lift_readonly`, no direct `REFRESH` of reporting views by `lift_app`, and the business time zone on app connections.

Seeds (idempotent `INSERT ... ON CONFLICT`): roles, permission catalog (from `modules/*/permissions.ts`), VAT rules (servicing and spare parts; ADR-037, ADR-122). Local development data comes from `pnpm db:seed` with fake clients, never from production.
