import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { actingUser, type ActorContext, authorize } from "@/platform/actor";
import { type Db, type DbExecutor, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, NotFound } from "@/platform/problem";

import {
  type BankAccountRow,
  type ExpenseCategoryRow,
  insertBankAccount,
  markBankAccountArchived,
  selectBankAccount,
  selectBankAccounts,
  selectExpenseCategories,
} from "../db/accounts";
import { archiveBankAccountSchema, createBankAccountSchema } from "../schemas";

/**
 * lift.md's own bank accounts (M3 phase 1, ADR-057). A statement is only
 * imported for a known, unarchived account, so a file from another company
 * or a personal account is refused. The IBAN never changes; a closed account
 * is archived and keeps its history.
 */
export type BankAccount = BankAccountRow;
export type ExpenseCategory = ExpenseCategoryRow;

const READ = "bank.read" as const;
const SETTINGS = "bank.settings.write" as const;

export async function listBankAccounts(db: DbExecutor, ctx: ActorContext): Promise<BankAccount[]> {
  authorize(ctx, READ);
  return selectBankAccounts(db);
}

export async function createBankAccount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createBankAccountSchema>,
): Promise<{ id: string }> {
  authorize(ctx, SETTINGS);
  const data = createBankAccountSchema.parse(input);
  const by = actingUser(ctx);
  const id = newId();
  try {
    await db.transaction(async (tx) => {
      await insertBankAccount(tx, {
        id,
        iban: data.iban,
        label: data.label,
        bankBic: data.bankBic ?? null,
        createdBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "bank.account.create",
        entityType: "bank_account",
        entityId: id,
        before: null,
        after: { iban: data.iban, label: data.label, bankBic: data.bankBic ?? null },
      });
    });
  } catch (error) {
    if (postgresError(error)?.code === "23505") throw new Conflict("bank_account_exists");
    throw error;
  }
  return { id };
}

export async function archiveBankAccount(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof archiveBankAccountSchema>,
): Promise<void> {
  authorize(ctx, SETTINGS);
  const { id } = archiveBankAccountSchema.parse(input);
  const by = actingUser(ctx);
  await db.transaction(async (tx) => {
    const account = await selectBankAccount(tx, id, { lock: true });
    if (!account) throw new NotFound();
    if (account.archivedAt) throw new Conflict("already_archived");
    await markBankAccountArchived(tx, id, by);
    await recordAudit(tx, ctx, {
      action: "bank.account.archive",
      entityType: "bank_account",
      entityId: id,
      before: { archived: false },
      after: { archived: true },
    });
  });
}

export async function listExpenseCategories(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<ExpenseCategory[]> {
  authorize(ctx, READ);
  return selectExpenseCategories(db);
}
