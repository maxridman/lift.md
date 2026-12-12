"use server";

import { z } from "zod";

import { appStorage } from "@/composition";
import {
  archiveBankAccount,
  archiveBankAccountSchema,
  BANK_IMPORT_MAX_BYTES,
  createBankAccount,
  createBankAccountSchema,
  requestBankImportCommit,
  startBankImport,
} from "@/modules/bank";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";
import { uploadLimiter } from "@/platform/http/rate-limit";
import { DomainError, RateLimited } from "@/platform/problem";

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

const uploadSchema = z.object({ file: z.instanceof(File) });
const commitSchema = z.object({ importId: z.uuid() });

class TooLarge extends DomainError {
  constructor() {
    super({ code: "file_too_large", status: 413 });
  }
}

/** Statement upload: the service authorizes (bank.import), sniffs the type and audits. */
export async function uploadBankStatementAction(form: FormData) {
  return runAction(
    { file: form.get("file") },
    uploadSchema,
    async (ctx, { file }) => {
      const wait = uploadLimiter.take(ctx.kind === "user" ? ctx.userId : ctx.name);
      if (wait > 0) throw new RateLimited(wait);
      // Refuse before reading the bytes into memory.
      if (file.size > BANK_IMPORT_MAX_BYTES) throw new TooLarge();
      const bytes = new Uint8Array(await file.arrayBuffer());
      return startBankImport(getDb(), ctx, appStorage(), { originalName: file.name, bytes });
    },
    { ...BANK, name: "bank.uploadStatement" },
  );
}

export async function commitBankImportAction(raw: unknown) {
  return runAction(raw, commitSchema, (ctx, i) => requestBankImportCommit(getDb(), ctx, i), {
    ...BANK,
    name: "bank.commitImport",
  });
}
