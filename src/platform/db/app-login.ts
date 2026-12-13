import type { ClientBase } from "pg";

/**
 * The application's login role (Phase 5, DATABASE.md section 10): a member
 * of the `lift_app` group with no other powers. The migrate step, which runs
 * as the owner, creates it on the first run and sets its password on every
 * run, so rotating the password is a variable change and a redeploy. App and
 * worker then connect as this login; only migrate holds the owner URL.
 *
 * Role names and passwords can't be bound as query parameters in DDL, so the
 * name is checked against a strict pattern and the password is quoted with
 * the server's own `quote_literal`. Neither ever appears in an error message.
 */
const LOGIN_NAME = /^[a-z][a-z0-9_]{2,62}$/;
const RESERVED = new Set(["postgres", "lift_app", "lift_readonly", "lift_owner", "lift"]);
const MIN_PASSWORD = 24;

export interface AppLogin {
  login: string;
  password: string;
}

export async function ensureAppLogin(
  owner: ClientBase,
  { login, password }: AppLogin,
): Promise<void> {
  if (!LOGIN_NAME.test(login) || RESERVED.has(login) || login.startsWith("pg_")) {
    throw new Error("app login name must be 3-63 lowercase letters, digits or _ and not reserved");
  }
  if (password.length < MIN_PASSWORD) {
    throw new Error(`app login password must be at least ${MIN_PASSWORD} characters`);
  }

  const { rows } = await owner.query<{ quoted: string; db: string }>(
    "SELECT quote_literal($1) AS quoted, quote_ident(current_database()) AS db",
    [password],
  );
  const { quoted, db } = rows[0]!;
  const attributes = "LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE INHERIT NOREPLICATION NOBYPASSRLS";

  await owner.query("BEGIN");
  try {
    const existing = await owner.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [login]);
    const verb = existing.rowCount === 0 ? "CREATE" : "ALTER";
    await owner.query(`${verb} ROLE ${login} ${attributes} PASSWORD ${quoted}`);
    await owner.query(`GRANT lift_app TO ${login}`);
    await owner.query(`GRANT CONNECT ON DATABASE ${db} TO ${login}`);
    await owner.query("COMMIT");
  } catch (error) {
    await owner.query("ROLLBACK");
    // Only the SQLSTATE: the statement text would carry the password.
    throw new Error(
      `could not set up the app login (${(error as { code?: string }).code ?? "unknown"})`,
    );
  }
}
