"use server";

import { z } from "zod";

import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

import { requestSync } from "./service/watch";

/**
 * Server actions of the company directory (docs/API.md section 1). The
 * service authorizes (companydir.sync), audits and hands the run to the
 * worker through the outbox.
 */
export async function requestSyncAction() {
  return runAction({}, z.object({}), (ctx) => requestSync(getDb(), ctx), {
    revalidate: ["/[locale]/admin/company-register"],
    name: "companydir.requestSync",
  });
}
