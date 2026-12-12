"use server";

import {
  archiveBankAccount,
  archiveBankAccountSchema,
  createBankAccount,
  createBankAccountSchema,
} from "@/modules/bank";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

const BANK = { revalidate: ["/[locale]/bank"] } as const;

export async function createBankAccountAction(raw: unknown) {
  return runAction(
    raw,
    createBankAccountSchema,
    (ctx, i, tx) => createBankAccount(tx ?? getDb(), ctx, i),
    { ...BANK, name: "bank.createBankAccount" },
  );
}

export async function archiveBankAccountAction(raw: unknown) {
  return runAction(
    raw,
    archiveBankAccountSchema,
    (ctx, i, tx) => archiveBankAccount(tx ?? getDb(), ctx, i),
    { ...BANK, name: "bank.archiveBankAccount" },
  );
}
