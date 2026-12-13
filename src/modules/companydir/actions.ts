"use server";

import { z } from "zod";

import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { requestSync, requestUploadSync, requestUploadSyncSchema } from "./service/runs";

/**
 * Server actions of the company directory (docs/API.md section 1). The
 * services authorize (companydir.sync), audit and hand the run to the worker
 * through the outbox; Conflict `sync_running` while a run is queued or working.
 */
export async function requestSyncAction() {
  return runAction({}, z.object({}), (ctx) => requestSync(getDb(), ctx), {
    revalidate: ["/[locale]/admin/company-register"],
    name: "companydir.requestSync",
  });
}

/** Imports a register file the admin uploaded (purpose `companydir.register`). */
export async function requestUploadSyncAction(raw: unknown) {
  return runAction(
    raw,
    requestUploadSyncSchema,
    (ctx, input) => requestUploadSync(getDb(), ctx, input),
    {
      revalidate: ["/[locale]/admin/company-register"],
      name: "companydir.requestUploadSync",
    },
  );
}
