import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  archiveBankAccount,
  createBankAccount,
  listBankAccounts,
  listExpenseCategories,
} from "../../src/modules/bank";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { ibanCheckDigits } from "../../src/platform/iban";
import { newId } from "../../src/platform/ids";
import { Conflict, Forbidden, NotFound } from "../../src/platform/problem";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/** Drizzle wraps the Postgres error; its message is in `cause`. */
const pgFails = (re: RegExp) => ({ cause: { message: expect.stringMatching(re) } });

/** A valid Moldovan IBAN with random account part. */
function fakeIban(): string {
  const bban = `FT${Array.from({ length: 18 }, () => Math.floor(Math.random() * 10)).join("")}`;
  return `MD${ibanCheckDigits("MD", bban)}${bban}`;
}

/**
 * M3 phase 1 (plan row 1, ADR-057): the bank schema's guards and the own
 * account services. "Bank lines never change but their status; decisions are
 * reversed once; nothing is deleted; an invalid IBAN is refused."
 */
describeWithDb("bank foundation", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let accountant: UserActor;
  let manager: UserActor;

  function actor(userId: string, role: string, permissions: readonly PermissionCode[]): UserActor {
    return { kind: "user", userId, role, permissions: new Set(permissions), requestId: newId() };
  }

  async function insertLine(accountId: string, overrides: Record<string, unknown> = {}) {
    const id = newId();
    const hash = (newId() + newId()).replaceAll("-", "").slice(0, 64);
    await db.execute(sql`
      INSERT INTO bank.bank_transaction
        (id, bank_account_id, booking_date, direction, amount_bani, purpose, dedup_hash, document_number)
      VALUES (${id}, ${accountId}, '2026-12-11', ${overrides.direction ?? "credit"}, 1000, 'plata', ${hash}, '17')`);
    return id;
  }

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 4 });
    db = drizzle(pool);
    accountant = actor(
      await createUser(db, { role: "accounting" }),
      "accounting",
      PERMISSION_CODES,
    );
    manager = actor(await createUser(db, { role: "management" }), "management", ["bank.read"]);
  });

  afterAll(async () => {
    await pool.end();
    await database.drop();
  });

  it("creates, lists and archives an own account, audited", async () => {
    const iban = fakeIban();
    const { id } = await createBankAccount(db, accountant, {
      iban: iban.replace(/(.{4})/g, "$1 ").toLowerCase(),
      label: "FinComBank MDL",
      bankBic: "FTMDMD2X",
    });
    const listed = await listBankAccounts(db, manager);
    expect(listed.find((a) => a.id === id)).toMatchObject({ iban, label: "FinComBank MDL" });

    await expect(createBankAccount(db, accountant, { iban, label: "Again" })).rejects.toEqual(
      new Conflict("bank_account_exists"),
    );
    await archiveBankAccount(db, accountant, { id });
    await expect(
      db.execute(
        sql`UPDATE bank.bank_account SET archived_at = NULL, archived_by = NULL WHERE id = ${id}`,
      ),
    ).rejects.toMatchObject(pgFails(/stays archived/));
    await expect(archiveBankAccount(db, accountant, { id })).rejects.toEqual(
      new Conflict("already_archived"),
    );
    expect((await listBankAccounts(db, manager)).find((a) => a.id === id)?.archivedAt).toBeTruthy();

    const { rows } = await db.execute<{ action: string }>(
      sql`SELECT action FROM audit.audit_log WHERE entity_id = ${id} ORDER BY id`,
    );
    expect(rows.map((r) => r.action)).toEqual(["bank.account.create", "bank.account.archive"]);
  });

  it("refuses an invalid IBAN, a missing account and a reader without permission", async () => {
    await expect(
      createBankAccount(db, accountant, { iban: "MD00FT000000000000000000", label: "x" }),
    ).rejects.toThrow(/errors.iban/);
    await expect(archiveBankAccount(db, accountant, { id: newId() })).rejects.toEqual(
      new NotFound(),
    );
    await expect(createBankAccount(db, manager, { iban: fakeIban(), label: "x" })).rejects.toEqual(
      new Forbidden("bank.settings.write"),
    );
    const nobody = actor(newId(), "servicing", ["billing.receivables.read"]);
    await expect(listBankAccounts(db, nobody)).rejects.toBeInstanceOf(Forbidden);
  });

  it("seeds the expense categories once, with names in three languages", async () => {
    const categories = await listExpenseCategories(db, manager);
    expect(categories.map((c) => c.code)).toEqual(
      expect.arrayContaining(["bank_fees", "salaries", "taxes", "other_income"]),
    );
    expect(categories.find((c) => c.code === "bank_fees")).toMatchObject({
      nameRo: "Comisioane bancare",
      appliesTo: "debit",
    });
  });

  it("only archives an expense rule, once", async () => {
    const rule = newId();
    const by = accountant.userId;
    await db.execute(sql`
      INSERT INTO bank.expense_rule (id, category_id, purpose_contains, created_by)
      VALUES (${rule}, '01940000-0000-7000-8000-000000000001', 'comision', ${by})`);
    await expect(
      db.execute(sql`UPDATE bank.expense_rule SET purpose_contains = 'other' WHERE id = ${rule}`),
    ).rejects.toMatchObject(pgFails(/only archived/));
    await db.execute(
      sql`UPDATE bank.expense_rule SET archived_at = now(), archived_by = ${by} WHERE id = ${rule}`,
    );
    await expect(
      db.execute(sql`UPDATE bank.expense_rule SET archived_at = now() WHERE id = ${rule}`),
    ).rejects.toMatchObject(pgFails(/only archived/));
  });

  it("keeps bank lines as facts: only the status moves, nothing is deleted", async () => {
    const { id: accountId } = await createBankAccount(db, accountant, {
      iban: fakeIban(),
      label: "Main",
    });
    const line = await insertLine(accountId);
    await db.execute(sql`UPDATE bank.bank_transaction SET status = 'suggested' WHERE id = ${line}`);
    await expect(
      db.execute(sql`UPDATE bank.bank_transaction SET amount_bani = 2000 WHERE id = ${line}`),
    ).rejects.toMatchObject(pgFails(/only its status/));
    await expect(
      db.execute(sql`UPDATE bank.bank_transaction SET purpose = 'other' WHERE id = ${line}`),
    ).rejects.toMatchObject(pgFails(/only its status/));
    await expect(
      db.execute(sql`DELETE FROM bank.bank_transaction WHERE id = ${line}`),
    ).rejects.toMatchObject(pgFails(/never deleted/));
    await expect(db.execute(sql`TRUNCATE bank.transaction_match`)).rejects.toMatchObject(
      pgFails(/never deleted/),
    );
    await expect(
      db.execute(sql`UPDATE bank.bank_account SET iban = ${fakeIban()} WHERE id = ${accountId}`),
    ).rejects.toMatchObject(pgFails(/keeps its IBAN/));
  });

  it("allows one active decision per line, reversed once with a reason", async () => {
    const { id: accountId } = await createBankAccount(db, accountant, {
      iban: fakeIban(),
      label: "Fees",
    });
    const line = await insertLine(accountId, { direction: "debit" });
    const category = "01940000-0000-7000-8000-000000000001";
    const first = newId();
    const insertMatch = (id: string) =>
      db.execute(sql`
        INSERT INTO bank.transaction_match (id, bank_transaction_id, kind, expense_category_id, decided_by)
        VALUES (${id}, ${line}, 'category', ${category}, ${accountant.userId})`);
    await insertMatch(first);
    await expect(insertMatch(newId())).rejects.toMatchObject(
      pgFails(/transaction_match_active_uq/),
    );
    await expect(
      db.execute(sql`
        INSERT INTO bank.transaction_match (id, bank_transaction_id, kind, client_id, decided_by)
        VALUES (${newId()}, ${line}, 'client_payment', ${newId()}, ${accountant.userId})`),
    ).rejects.toMatchObject(pgFails(/transaction_match_target_ck/));
    await expect(
      db.execute(
        sql`UPDATE bank.transaction_match SET reversed_at = now(), reversed_by = ${accountant.userId} WHERE id = ${first}`,
      ),
    ).rejects.toMatchObject(pgFails(/transaction_match_reversed_ck/));
    await db.execute(sql`
      UPDATE bank.transaction_match
         SET reversed_at = now(), reversed_by = ${accountant.userId}, reverse_reason = 'wrong category'
       WHERE id = ${first}`);
    await expect(
      db.execute(
        sql`UPDATE bank.transaction_match SET reverse_reason = 'changed mind' WHERE id = ${first}`,
      ),
    ).rejects.toMatchObject(pgFails(/reversed, once/));
    await insertMatch(newId());
  });

  it("moves an import only forward", async () => {
    const fileId = newId();
    await db.execute(sql`
      INSERT INTO documents.file (id, bucket, object_key, original_name, mime_type, size_bytes, sha256, owner_module, uploaded_by)
      VALUES (${fileId}, 'files', ${`bank/${fileId}`}, 'statement.pdf', 'application/pdf', 10, ${"a".repeat(64)}, 'bank', ${accountant.userId})`);
    const id = newId();
    await db.execute(sql`
      INSERT INTO bank.bank_import (id, file_id, file_sha256, created_by)
      VALUES (${id}, ${fileId}, ${"a".repeat(64)}, ${accountant.userId})`);
    await expect(
      db.execute(
        sql`UPDATE bank.bank_import SET status = 'committed', committed_at = now(), committed_by = ${accountant.userId} WHERE id = ${id}`,
      ),
    ).rejects.toMatchObject(pgFails(/only moves forward/));
    await db.execute(sql`UPDATE bank.bank_import SET status = 'parsing' WHERE id = ${id}`);
    await expect(
      db.execute(sql`UPDATE bank.bank_import SET status = 'queued' WHERE id = ${id}`),
    ).rejects.toMatchObject(pgFails(/only moves forward/));
    await db.execute(
      sql`UPDATE bank.bank_import SET status = 'failed', error_code = 'statement_unbalanced' WHERE id = ${id}`,
    );
    await expect(
      db.execute(
        sql`UPDATE bank.bank_import SET status = 'parsed', error_code = NULL WHERE id = ${id}`,
      ),
    ).rejects.toMatchObject(pgFails(/only moves forward/));
  });
});
