"use server";

import { companyLookup } from "@/composition";
import { runAction } from "@/modules/identity";
import {
  companyByIdnoSchema,
  companyForClientForm,
  lookupCompanies,
  lookupCompaniesSchema,
  updateClientFromRegister,
  updateFromRegisterSchema,
} from "@/modules/register";
import { getDb } from "@/platform/db";
import { searchLimiter } from "@/platform/http/rate-limit";
import { RateLimited } from "@/platform/problem";

/**
 * The state register in the client screens (ADR-062, docs/API.md section 1).
 * They live in the app because they need the `CompanyLookup` port, which only
 * composition wires (register may not read companydir). The services
 * authorize (register.client.write, then companydir.read in the port),
 * validate and, for the update, audit.
 */
const deps = { companyLookup };

/** Company search for the New Client form; same rate limit as the global search. */
export async function searchCompaniesForClientAction(raw: unknown) {
  return runAction(
    raw,
    lookupCompaniesSchema,
    (ctx, i) => {
      const wait = searchLimiter.take(ctx.kind === "user" ? ctx.userId : ctx.name);
      if (wait > 0) throw new RateLimited(wait);
      return lookupCompanies(getDb(), ctx, i, deps);
    },
    { name: "register.searchCompanies" },
  );
}

/** The picked company's administrator, for the New Client form. */
export async function companyForClientFormAction(raw: unknown) {
  return runAction(
    raw,
    companyByIdnoSchema,
    (ctx, i) => companyForClientForm(getDb(), ctx, i, deps),
    {
      name: "register.companyForClientForm",
    },
  );
}

/** "Update from register": copies the chosen fields, refused when the client changed meanwhile. */
export async function updateClientFromRegisterAction(raw: unknown) {
  return runAction(
    raw,
    updateFromRegisterSchema,
    (ctx, i) => updateClientFromRegister(getDb(), ctx, i, deps),
    { revalidate: ["/[locale]/register"], name: "register.updateClientFromRegister" },
  );
}
