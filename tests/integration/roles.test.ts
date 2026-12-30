import { Client } from "pg";

import { randomUUID } from "node:crypto";

import { runMigrations } from "../../scripts/migrate";
import { poolConfig } from "../../src/platform/db";
import {
  adminQuery,
  createTempDatabase,
  describeWithDb,
  type TempDatabase,
  uniqueName,
} from "./db";

/**
 * docs/DATABASE.md section 10: the app role has DML but no DDL, DELETE only
 * where granted per table, append-only audit; the readonly role sees no
 * module tables directly. Roles are cluster-wide, so each run makes its own
 * login roles as members of the group roles the migration creates.
 *
 * The database is migrated from empty here, not copied from the template:
 * database-level privileges (CONNECT, TEMP) live in pg_database and are not
 * copied by CREATE DATABASE ... TEMPLATE.
 */
const PASSWORD = randomUUID();

function loginUrl(databaseUrl: string, role: string): string {
  const parsed = new URL(databaseUrl);
  parsed.username = role;
  parsed.password = PASSWORD;
  return parsed.toString();
}

async function as<T>(url: string, run: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

async function sqlState(client: Client, sql: string): Promise<string | undefined> {
  try {
    await client.query(sql);
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
}

const DENIED = "42501";

describeWithDb("database roles", () => {
  let db: TempDatabase;
  const appLogin = uniqueName("it_app");
  const readonlyLogin = uniqueName("it_ro");

  beforeAll(async () => {
    db = await createTempDatabase();
    await runMigrations(db.url);
    await adminQuery(`CREATE ROLE ${appLogin} LOGIN PASSWORD '${PASSWORD}' IN ROLE lift_app`);
    await adminQuery(
      `CREATE ROLE ${readonlyLogin} LOGIN PASSWORD '${PASSWORD}' IN ROLE lift_readonly`,
    );
    // Tables created by the migrating role pick up the default privileges.
    await as(db.url, async (owner) => {
      await owner.query("CREATE TABLE identity.probe (id int PRIMARY KEY, label text)");
      await owner.query("CREATE TABLE audit.probe (id int PRIMARY KEY, label text)");
    });
  });

  afterAll(async () => {
    await db?.drop();
    await adminQuery(`DROP ROLE IF EXISTS ${appLogin}`);
    await adminQuery(`DROP ROLE IF EXISTS ${readonlyLogin}`);
  });

  it("lets the app role read and write module tables, but not delete by default", async () => {
    await as(loginUrl(db.url, appLogin), async (app) => {
      await app.query("INSERT INTO identity.probe VALUES (1, 'a')");
      await app.query("UPDATE identity.probe SET label = 'b' WHERE id = 1");
      const { rows } = await app.query<{ label: string }>("SELECT label FROM identity.probe");
      expect(rows).toEqual([{ label: "b" }]);
      expect(await sqlState(app, "DELETE FROM identity.probe")).toBe(DENIED);
      expect(await sqlState(app, "TRUNCATE identity.probe")).toBe(DENIED);
    });
  });

  it("grants DELETE only on the tables where rows are not kept (docs/DATABASE.md section 10)", async () => {
    await as(db.url, async (owner) => {
      const { rows } = await owner.query<{ t: string }>(`
        SELECT table_schema || '.' || table_name AS t FROM information_schema.tables
         WHERE table_schema NOT IN ('pg_catalog', 'information_schema', 'pgboss')
           AND has_table_privilege('lift_app', quote_ident(table_schema) || '.' || quote_ident(table_name), 'DELETE')
         ORDER BY 1`);
      expect(rows.map((r) => r.t)).toEqual([
        // Assistant (0112, ADR-105): recordings live an hour or a day, questions 90 days,
        // and a changed budget clears its notices.
        "assistant.audio",
        "assistant.budget_notice",
        "assistant.question",
        // Draft lines only, by trigger (migration 0023): regeneration replaces them.
        "billing.invoice_line",
        "billing.invoice_statement",
        "billing.statement_line",
        // Activity lists and lookup sheets, replaced per file (ADR-046, 0053).
        "companydir.activity_code",
        "companydir.company_activity",
        // Files (0067, ADR-070): removed rights, and the bin purge after 30 days.
        "files.entry",
        "files.folder",
        "files.folder_access",
        "files.link",
        "files.link_attempt",
        "files.link_event",
        "identity.role",
        "identity.role_permission",
        "identity.session",
        "identity.user_permission_override",
        // A removed profile photo is really gone (0130, ADR-120).
        "identity.user_photo",
        "identity.user_preference",
        "identity.verification",
        // Mail (0062, ADR-065): retention and erase delete whole threads; Gmail
        // deletions, used OAuth codes, disconnected tokens and edited lists go too.
        "mail.address_signature",
        "mail.inbox_member",
        "mail.label",
        "mail.mailbox_secret",
        "mail.message",
        // Where a Zoho message lies on the server (0127, ADR-112): it goes when the message moves.
        "mail.message_location",
        "mail.oauth_code",
        "mail.public_domain",
        "mail.thread",
        "mail.thread_client",
        "mail.thread_link",
        // Computed lines of a draft month and its credits only, by trigger (0051).
        // Pushes (0131, ADR-119): a device goes with its session, a settled notice after 30 days.
        "notifications.push_notice",
        "notifications.push_subscription",
        "payroll.installation_credit",
        "payroll.payroll_line",
        "platform.idempotency_key",
        "platform.outbox",
        // What a web search for a part found, kept 30 days (0116, ADR-108).
        "procurement.sourcing_candidate",
        "register.import_row",
        // Client elevator specification blocks (0078, ADR-079): the audit keeps a removed one.
        "sales.elevator_spec",
        // The voice secretary (0133, ADR-123): calls and unanswered questions live 90 days,
        // and a person goes back to the usual format.
        "secretary.call",
        "secretary.person",
        "secretary.unanswered",
        // A person taking back their support of an improvement request (0102, ADR-100).
        "suggestions.vote",
        // Used Mini App launches, forgotten after an hour (0068, ADR-066).
        "telegram.launch_use",
        // Notices to a person's chat, deleted after 30 days (0099, ADR-097).
        "telegram.notice",
      ]);
      // Salaries are history (0051): only a range's end may be set, by trigger rules.
      const { rows: cols } = await owner.query<{ amount: boolean; effective: boolean }>(`
        SELECT has_column_privilege('lift_app', 'payroll.base_salary', 'amount_bani', 'UPDATE') AS amount,
               has_column_privilege('lift_app', 'payroll.base_salary', 'effective', 'UPDATE') AS effective`);
      expect(cols).toEqual([{ amount: false, effective: true }]);
    });
  });

  it("lets the app role edit roles and their permissions (ADR-045), but never the permission list", async () => {
    await as(loginUrl(db.url, appLogin), async (app) => {
      const { rowCount } = await app.query("SELECT 1 FROM identity.role_permission LIMIT 1");
      expect(rowCount).toBe(1);
      await app.query("INSERT INTO identity.role_permission VALUES ('sales', 'billing.read')");
      await app.query(
        "DELETE FROM identity.role_permission WHERE role_code = 'sales' AND permission_code = 'billing.read'",
      );
      expect(
        await sqlState(app, "UPDATE identity.role_permission SET permission_code = 'billing.read'"),
      ).toBe(DENIED);
      expect(
        await sqlState(app, "INSERT INTO identity.permission VALUES ('x.y', 'x', false)"),
      ).toBe(DENIED);
      expect(await sqlState(app, "DELETE FROM identity.permission")).toBe(DENIED);
      // The Global Admin role and built-in roles are guarded by a trigger.
      expect(
        await sqlState(
          app,
          "DELETE FROM identity.role_permission WHERE role_code = 'global_admin' AND permission_code = 'billing.read'",
        ),
      ).toBe(DENIED);
      expect(
        await sqlState(
          app,
          "UPDATE identity.role SET session_class = 'field' WHERE code = 'global_admin'",
        ),
      ).toBe(DENIED);
      expect(await sqlState(app, "DELETE FROM identity.role WHERE code = 'sales'")).toBe(DENIED);
      expect(await sqlState(app, "INSERT INTO identity.role (code) VALUES ('fake_builtin')")).toBe(
        DENIED,
      );
      expect(await sqlState(app, "UPDATE identity.role SET is_builtin = false")).toBe(DENIED);
      await app.query("UPDATE identity.role SET session_class = 'office' WHERE code = 'sales'");
    });
  });

  it("keeps the audit schema append-only for the app role", async () => {
    await as(loginUrl(db.url, appLogin), async (app) => {
      await app.query("INSERT INTO audit.probe VALUES (1, 'a')");
      const { rowCount } = await app.query("SELECT 1 FROM audit.probe");
      expect(rowCount).toBe(1);
      expect(await sqlState(app, "UPDATE audit.probe SET label = 'x'")).toBe(DENIED);
      expect(await sqlState(app, "DELETE FROM audit.probe")).toBe(DENIED);
    });
  });

  it("lets the app role read and write the company directory, deleting only activity rows and never editing change history (ADR-046)", async () => {
    await as(db.url, async (owner) => {
      const { rows } = await owner.query<{ t: string; ins: boolean; upd: boolean }>(`
        SELECT table_name AS t,
               has_table_privilege('lift_app', 'companydir.' || table_name, 'INSERT') AS ins,
               has_table_privilege('lift_app', 'companydir.' || table_name, 'UPDATE') AS upd
          FROM information_schema.tables WHERE table_schema = 'companydir' ORDER BY 1`);
      expect(rows).toEqual(
        [
          "activity_code",
          "company",
          "company_activity",
          "company_change",
          "company_role",
          "snapshot",
          "sync_run",
        ].map((t) => ({ t, ins: true, upd: t !== "company_change" })),
      );
    });
    await as(loginUrl(db.url, appLogin), async (app) => {
      // The change log is append-only (0054).
      expect(await sqlState(app, "UPDATE companydir.company_change SET kind = 'new'")).toBe(DENIED);
      expect(await sqlState(app, "DELETE FROM companydir.company")).toBe(DENIED);
      expect(await sqlState(app, "DELETE FROM companydir.company_role")).toBe(DENIED);
      expect(await sqlState(app, "TRUNCATE companydir.company_activity")).toBe(DENIED);
      // Import runs are kept as history (0055).
      expect(await sqlState(app, "DELETE FROM companydir.sync_run")).toBe(DENIED);
    });
  });

  it("refuses DDL to the app role", async () => {
    await as(loginUrl(db.url, appLogin), async (app) => {
      expect(await sqlState(app, "CREATE TABLE identity.evil (id int)")).toBe(DENIED);
      expect(await sqlState(app, "CREATE TABLE public.evil (id int)")).toBe(DENIED);
      expect(await sqlState(app, "CREATE SCHEMA evil")).toBe(DENIED);
      expect(await sqlState(app, "ALTER TABLE identity.probe ADD COLUMN x int")).toBe(DENIED);
      expect(await sqlState(app, "DROP TABLE identity.probe")).toBe(DENIED);
    });
  });

  it("connects the app in the business time zone", async () => {
    const client = new Client(poolConfig(loginUrl(db.url, appLogin)));
    await client.connect();
    try {
      const { rows } = await client.query<{ TimeZone: string }>("SHOW TimeZone");
      expect(rows[0]?.TimeZone).toBe("Europe/Chisinau");
    } finally {
      await client.end();
    }
  });

  it("refuses temporary tables to both roles", async () => {
    for (const login of [appLogin, readonlyLogin]) {
      await as(loginUrl(db.url, login), async (client) => {
        expect(await sqlState(client, "CREATE TEMP TABLE scratch (id int)")).toBe(DENIED);
      });
    }
  });

  it("lets only our roles connect", async () => {
    const outsider = uniqueName("it_out");
    await adminQuery(`CREATE ROLE ${outsider} LOGIN PASSWORD '${PASSWORD}'`);
    try {
      await expect(as(loginUrl(db.url, outsider), async () => undefined)).rejects.toMatchObject({
        code: DENIED,
      });
    } finally {
      await adminQuery(`DROP ROLE IF EXISTS ${outsider}`);
    }
  });

  it("gives the readonly role no direct access to module tables", async () => {
    await as(loginUrl(db.url, readonlyLogin), async (readonly) => {
      expect(await sqlState(readonly, "SELECT * FROM identity.probe")).toBe(DENIED);
      expect(await sqlState(readonly, "INSERT INTO identity.probe VALUES (2, 'x')")).toBe(DENIED);
      expect(await sqlState(readonly, "CREATE TABLE public.evil (id int)")).toBe(DENIED);
      const { rows } = await readonly.query<{ schema: string }>(
        `SELECT nspname AS schema FROM pg_namespace
          WHERE nspname = ANY($1) AND has_schema_privilege(nspname, 'USAGE')`,
        [
          [
            "audit",
            "companydir",
            "documents",
            "files",
            "identity",
            "mail",
            "notifications",
            "platform",
            "payroll",
          ],
        ],
      );
      expect(rows).toEqual([]);
      // Salaries (ADR-061): no schema access and no published view at all.
      expect(await sqlState(readonly, "SELECT * FROM payroll.payroll_line")).toBe(DENIED);
      // Modules that publish v_public_* views (ADR-060) let it into the schema,
      // but only the views can be read.
      const { rows: tables } = await readonly.query<{ name: string }>(
        `SELECT table_schema || '.' || table_name AS name FROM information_schema.tables
          WHERE table_schema = ANY($1)
            AND has_table_privilege(quote_ident(table_schema) || '.' || quote_ident(table_name), 'SELECT')
            AND table_name NOT LIKE 'v\\_public\\_%'`,
        [["billing", "bank", "procurement", "projects", "register", "sales", "servicing"]],
      );
      expect(tables).toEqual([]);
      expect(await sqlState(readonly, "SELECT * FROM register.client")).toBe(DENIED);
      // Only views of counts: no per-client rows without a permission model.
      expect(await sqlState(readonly, "SELECT * FROM billing.v_public_period")).toBeUndefined();
      expect(await sqlState(readonly, "SELECT * FROM billing.v_public_receivable")).toBe(DENIED);
      expect(await sqlState(readonly, "SELECT * FROM reporting.mv_billing_month")).toBeUndefined();
      expect(await sqlState(readonly, "SELECT * FROM reporting.mv_client_credit")).toBe(DENIED);
    });
  });

  it("lets the app role read published views but never write through them", async () => {
    await as(loginUrl(db.url, appLogin), async (app) => {
      expect(await sqlState(app, "SELECT * FROM billing.v_public_receivable")).toBeUndefined();
      expect(await sqlState(app, "UPDATE projects.v_public_project SET status = 'cancelled'")).toBe(
        DENIED,
      );
      // Reporting views refresh only through the SECURITY DEFINER function.
      expect(await sqlState(app, "REFRESH MATERIALIZED VIEW reporting.mv_sales_pipeline")).toBe(
        DENIED,
      );
      expect(await sqlState(app, "SELECT reporting.refresh_all()")).toBeUndefined();
      expect(await sqlState(app, "SELECT * FROM reporting.mv_sales_pipeline")).toBeUndefined();
    });
  });
});
