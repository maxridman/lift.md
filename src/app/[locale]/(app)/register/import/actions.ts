"use server";

import { z } from "zod";

import { appStorage } from "@/composition";
import { runAction } from "@/modules/identity";
import { IMPORT_LIMITS, requestImportCommit, startRegisterImport } from "@/modules/register";
import { getDb } from "@/platform/db";
import { uploadLimiter } from "@/platform/http/rate-limit";
import { DomainError, RateLimited } from "@/platform/problem";

/**
 * Server actions for the register import (docs/API.md section 1). They live
 * in the app because the upload needs the storage adapter, which only the
 * composition roots wire. The services authorize (register.import),
 * validate again and audit.
 */
const uploadSchema = z.object({ file: z.instanceof(File) });
const commitSchema = z.object({ batchId: z.uuid() });

class TooLarge extends DomainError {
  constructor() {
    super({ code: "file_too_large", status: 413 });
  }
}

export async function uploadImportAction(form: FormData) {
  return runAction(
    { file: form.get("file") },
    uploadSchema,
    async (ctx, { file }) => {
      const wait = uploadLimiter.take(ctx.kind === "user" ? ctx.userId : ctx.name);
      if (wait > 0) throw new RateLimited(wait);
      // Refuse before reading the bytes into memory.
      if (file.size > IMPORT_LIMITS.maxBytes) throw new TooLarge();
      const bytes = new Uint8Array(await file.arrayBuffer());
      return startRegisterImport(getDb(), ctx, appStorage(), { originalName: file.name, bytes });
    },
    { name: "register.uploadImport", revalidate: ["/[locale]/register/import"] },
  );
}

export async function commitImportAction(raw: unknown) {
  return runAction(raw, commitSchema, (ctx, i) => requestImportCommit(getDb(), ctx, i), {
    name: "register.commitImport",
    revalidate: ["/[locale]/register/import"],
  });
}
