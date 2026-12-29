import { type Page, expect } from "@playwright/test";
import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { createAuth, createFirstAdmin } from "../../../src/modules/identity";
import { createSecretBox, parseMasterKeys } from "../../../src/platform/crypto";

/**
 * Database helpers for the auth e2e specs (E2E_AUTH=1): they stand in for the
 * worker and the mailbox by opening the sealed link of a queued email.
 */
export const PASSWORD = "Long enough e2e password 1";

async function withDb<T>(work: (db: NodePgDatabase) => Promise<T>): Promise<T> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  try {
    return await work(drizzle(pool));
  } finally {
    await pool.end();
  }
}

function box() {
  return createSecretBox(parseMasterKeys(process.env.CREDENTIALS_MASTER_KEY!));
}

/**
 * The link of the newest email to `email` as it arrived in Mailpit. When a
 * worker runs (CI), it may send the email and clear the sealed secret before
 * the spec reads it; the mailbox still has it.
 */
async function linkFromMailpit(email: string): Promise<string> {
  const mailpit = process.env.MAILPIT_URL;
  if (!mailpit)
    throw new Error(`the email to ${email} was already sent and MAILPIT_URL is not set`);
  for (let attempt = 0; attempt < 20; attempt++) {
    const search = await fetch(
      `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    );
    const found = (await search.json()) as { messages: { ID: string }[] };
    const id = found.messages[0]?.ID;
    if (id) {
      const message = (await (await fetch(`${mailpit}/api/v1/message/${id}`)).json()) as {
        Text: string;
      };
      const link = /https?:\/\/\S+/.exec(message.Text)?.[0];
      if (link) return link;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`no email to ${email} in Mailpit`);
}

/**
 * The sign-in code (ADR-068) from the first code email to `email` queued at
 * or after `since`: from the sealed delivery, or from Mailpit once a worker
 * has sent it and cleared the secret.
 */
async function codeFor(email: string, since: Date): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const found = await withDb(async (db) => {
      const { rows } = await db.execute<{
        id: string;
        secret_ciphertext: Buffer | null;
        secret_nonce: Buffer | null;
        secret_key_version: number | null;
      }>(sql`SELECT id, secret_ciphertext, secret_nonce, secret_key_version
               FROM notifications.delivery
              WHERE recipient = ${email} AND template = 'identity.two_factor_code'
                AND created_at >= ${since.toISOString()}
              ORDER BY created_at DESC, id DESC LIMIT 1`);
      const row = rows[0];
      if (!row) return undefined;
      if (row.secret_key_version === null || !row.secret_ciphertext || !row.secret_nonce) {
        return null;
      }
      return (
        JSON.parse(
          box().open(
            {
              ciphertext: row.secret_ciphertext,
              nonce: row.secret_nonce,
              keyVersion: row.secret_key_version,
            },
            `delivery:${row.id}`,
          ),
        ) as { code: string }
      ).code;
    });
    if (found) return found;
    if (found === null) return codeFromMailpit(email, since);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no sign-in code queued for ${email}`);
}

async function codeFromMailpit(email: string, since: Date): Promise<string> {
  const mailpit = process.env.MAILPIT_URL;
  if (!mailpit) throw new Error(`the code to ${email} was already sent and MAILPIT_URL is not set`);
  for (let attempt = 0; attempt < 20; attempt++) {
    const search = await fetch(
      `${mailpit}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`,
    );
    const found = (await search.json()) as { messages: { ID: string; Created: string }[] };
    for (const message of found.messages) {
      // A second of slack: Mailpit stamps on arrival, the database on queueing.
      if (new Date(message.Created).getTime() < since.getTime() - 1000) break;
      const full = (await (await fetch(`${mailpit}/api/v1/message/${message.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b[0-9]{6}\b/.exec(full.Text)?.[0];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`no sign-in code to ${email} in Mailpit`);
}

/**
 * After the password: when the role requires 2FA (ADR-068) the code step
 * appears; enter the emailed code. Does nothing for roles without 2FA.
 */
export async function passCodeIfAsked(page: Page, email: string, since: Date): Promise<void> {
  const codeInput = page.locator('input[autocomplete="one-time-code"]');
  // Whichever comes first: the code step, or leaving the login page.
  const asked = await Promise.race([
    codeInput.waitFor({ state: "visible", timeout: 15_000 }).then(() => true),
    page
      .waitForURL((url) => !url.pathname.endsWith("/login"), { timeout: 15_000 })
      .then(() => false),
  ]).catch(() => false);
  if (!asked) return;
  await codeInput.fill(await codeFor(email, since));
  await page.locator('form button[type="submit"]').click();
}

/** The path of the newest set-password or reset link emailed to `email`. */
export async function linkFor(email: string): Promise<string> {
  const sealed = await withDb(async (db) => {
    const { rows } = await db.execute<{
      id: string;
      secret_ciphertext: Buffer | null;
      secret_nonce: Buffer | null;
      secret_key_version: number | null;
    }>(sql`SELECT id, secret_ciphertext, secret_nonce, secret_key_version
             FROM notifications.delivery WHERE recipient = ${email}
            ORDER BY created_at DESC, id DESC LIMIT 1`);
    const row = rows[0];
    if (!row) throw new Error(`no email queued for ${email}`);
    if (row.secret_key_version === null || !row.secret_ciphertext || !row.secret_nonce) return null;
    return JSON.parse(
      box().open(
        {
          ciphertext: row.secret_ciphertext,
          nonce: row.secret_nonce,
          keyVersion: row.secret_key_version,
        },
        `delivery:${row.id}`,
      ),
    ) as { link: string };
  });
  const url = new URL(sealed?.link ?? (await linkFromMailpit(email)));
  return url.pathname + url.search;
}

/**
 * Forgets sign-in attempts (per IP and per account), so a spec that signs in
 * many times from one machine doesn't hit the 5-per-15-minutes limit.
 */
export async function forgetLoginAttempts(): Promise<void> {
  await withDb((db) => db.execute(sql`DELETE FROM identity.rate_limit`));
}

/**
 * A fresh first admin, re-runnable on one database: earlier admins are
 * retired and login attempts forgotten. Returns the set-password link path.
 */
export async function freshFirstAdmin(email: string, name = "E2E Admin"): Promise<string> {
  await withDb(async (db) => {
    const env = process.env;
    await db.execute(
      sql`UPDATE identity."user" SET deactivated_at = now() WHERE role_code IN ('admin', 'global_admin')`,
    );
    await db.execute(sql`DELETE FROM identity.rate_limit`);
    const appUrl = env.APP_URL!;
    const auth = createAuth({ db, secret: env.BETTER_AUTH_SECRET!, appUrl, box: box() });
    await createFirstAdmin(db, auth, { name, email, locale: "ro" }, { box: box(), appUrl });
  });
  return linkFor(email);
}

/** Opens a set-password link and saves the password (Romanian page, the default locale). */
export async function setPasswordFromLink(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await page.getByLabel("Parolă nouă").fill(PASSWORD);
  await page.getByLabel("Repetați parola").fill(PASSWORD);
  await page.getByRole("button", { name: "Salvează parola" }).click();
  await expect(page.getByText("Parola este salvată")).toBeVisible();
}

/**
 * Signs in a user whose saved language is `locale`. Sign-in opens the app in
 * the user's own language (phase 7), so the helper sets it first; the
 * preferences spec signs in without it to test exactly that.
 */
export async function signIn(
  page: Page,
  email: string,
  locale: "ro" | "ru" | "en" = "en",
  labels = { identifier: "Email or phone number", password: "Password", submit: "Sign in" },
): Promise<void> {
  await withDb((db) =>
    db.execute(sql`UPDATE identity."user" SET locale = ${locale} WHERE email = ${email}`),
  );
  await page.goto(`/${locale}/login`);
  await page.getByLabel(labels.identifier).fill(email);
  await page.getByRole("textbox", { name: labels.password, exact: true }).fill(PASSWORD);
  const since = await dbNow();
  await page.getByRole("button", { name: labels.submit }).click();
  await passCodeIfAsked(page, email, since);
  // Home, or the overview for those who hold its permission (M7).
  await expect(page).toHaveURL(new RegExp(`/${locale}(/overview)?$`));
}

/** Fills and submits the English login form, without touching the user's language. */
export async function submitLogin(page: Page, email: string): Promise<void> {
  await page.goto("/en/login");
  await page.getByLabel("Email or phone number").fill(email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(PASSWORD);
  const since = await dbNow();
  await page.getByRole("button", { name: "Sign in" }).click();
  await passCodeIfAsked(page, email, since);
}

/** The database clock, so "emails queued after this" doesn't depend on the test machine's clock. */
export function dbNow(): Promise<Date> {
  return withDb(async (db) => {
    const { rows } = await db.execute<{ now: Date }>(sql`SELECT now() AS now`);
    return new Date(rows[0]!.now);
  });
}

/** Signs out through the user menu in the top bar. */
export async function signOut(page: Page, menuName: RegExp, label: string): Promise<void> {
  await page.getByRole("button", { name: menuName }).click();
  await page.getByRole("menuitem", { name: label }).click();
}

/** Gives a signed-up admin another role, so a spec can act as accounting or servicing. */
export async function setRole(email: string, role: string): Promise<void> {
  await withDb((db) =>
    db.execute(sql`UPDATE identity."user" SET role_code = ${role} WHERE email = ${email}`),
  );
}

/**
 * Grants permissions beyond the user's role directly in the database (the
 * admin screen's grant flow has its own spec), e.g. so one admin can enter
 * the whole register chain.
 */
export async function grantPermissions(email: string, codes: readonly string[]): Promise<void> {
  await withDb(async (db) => {
    for (const code of codes) {
      await db.execute(sql`
        INSERT INTO identity.user_permission_override (user_id, permission_code, effect, reason, created_by)
        SELECT id, ${code}, 'grant', 'e2e register chain', id FROM identity."user" WHERE email = ${email}
        ON CONFLICT DO NOTHING`);
    }
  });
}

/**
 * A checked file in a folder of someone's My Files, without its bytes: enough
 * for the list, and for a download up to the redirect to the storage.
 */
export async function addPrivateFile(email: string, folder: string, name: string): Promise<void> {
  const fileId = crypto.randomUUID();
  await withDb(async (db) => {
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by, upload_status, scan_status)
      SELECT ${fileId}, 'files', ${`files/${fileId}`}, ${name}, 'application/pdf', 2048, ${"c".repeat(64)}, 'files', id, 'verified', 'clean'
      FROM identity."user" WHERE email = ${email}`);
    await db.execute(sql`
      INSERT INTO files.entry (id, space, owner_id, folder_id, file_id, created_by)
      SELECT ${crypto.randomUUID()}, 'private', u.id, f.id, ${fileId}, u.id
      FROM identity."user" u JOIN files.folder f ON f.owner_id = u.id AND f.name = ${folder}
      WHERE u.email = ${email}`);
  });
}
