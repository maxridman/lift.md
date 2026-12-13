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
  await page.getByRole("button", { name: labels.submit }).click();
  // Home, or the overview for those who hold its permission (M7).
  await expect(page).toHaveURL(new RegExp(`/${locale}(/overview)?$`));
}

/** Fills and submits the English login form, without touching the user's language. */
export async function submitLogin(page: Page, email: string): Promise<void> {
  await page.goto("/en/login");
  await page.getByLabel("Email or phone number").fill(email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Signs out through the user menu in the top bar. */
export async function signOut(page: Page, menuName: RegExp, label: string): Promise<void> {
  await page.getByRole("button", { name: menuName }).click();
  await page.getByRole("menuitem", { name: label }).click();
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
