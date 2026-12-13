"use server";

import { runAction } from "@/modules/identity";
import {
  attachSalesFiles,
  attachSalesFilesSchema,
  cancelSpec,
  cancelSpecSchema,
  createLead,
  createLeadFormSchema,
  fromSiteForm,
  markLost,
  markLostSchema,
  moveOpportunity,
  moveOpportunitySchema,
  qualifyOpportunity,
  qualifyOpportunityFormSchema,
  receiveSpec,
  receiveSpecSchema,
  reopenOpportunity,
  reopenOpportunitySchema,
  requestSpec,
  requestSpecSchema,
  siteIds,
  updateOpportunity,
  updateOpportunityFormSchema,
} from "@/modules/sales";
import { getDb } from "@/platform/db";

/* Server actions for the sales pages (M6 phase 3); each service authorizes again. */

const SALES = { revalidate: ["/[locale]/sales"] } as const;

export async function createLeadAction(raw: unknown) {
  return runAction(
    raw,
    createLeadFormSchema,
    (ctx, i, tx) => createLead(tx ?? getDb(), ctx, fromSiteForm(i)),
    { ...SALES, name: "sales.createLead", idempotency: { scope: "sales.createLead" } },
  );
}

export async function updateOpportunityAction(raw: unknown) {
  return runAction(
    raw,
    updateOpportunityFormSchema,
    (ctx, i) => updateOpportunity(getDb(), ctx, fromSiteForm(i)),
    { ...SALES, name: "sales.updateOpportunity" },
  );
}

export async function qualifyOpportunityAction(raw: unknown) {
  return runAction(
    raw,
    qualifyOpportunityFormSchema,
    (ctx, i) => {
      const { clientId, buildingId } = siteIds(i.site);
      return qualifyOpportunity(getDb(), ctx, {
        id: i.id,
        version: i.version,
        clientId: clientId!,
        buildingId: buildingId!,
      });
    },
    { ...SALES, name: "sales.qualifyOpportunity" },
  );
}

export async function moveOpportunityAction(raw: unknown) {
  return runAction(raw, moveOpportunitySchema, (ctx, i) => moveOpportunity(getDb(), ctx, i), {
    ...SALES,
    name: "sales.moveOpportunity",
  });
}

export async function markLostAction(raw: unknown) {
  return runAction(raw, markLostSchema, (ctx, i) => markLost(getDb(), ctx, i), {
    ...SALES,
    name: "sales.markLost",
  });
}

export async function reopenOpportunityAction(raw: unknown) {
  return runAction(raw, reopenOpportunitySchema, (ctx, i) => reopenOpportunity(getDb(), ctx, i), {
    ...SALES,
    name: "sales.reopenOpportunity",
  });
}

export async function requestSpecAction(raw: unknown) {
  return runAction(raw, requestSpecSchema, (ctx, i) => requestSpec(getDb(), ctx, i), {
    ...SALES,
    name: "sales.requestSpec",
  });
}

export async function receiveSpecAction(raw: unknown) {
  return runAction(raw, receiveSpecSchema, (ctx, i) => receiveSpec(getDb(), ctx, i), {
    ...SALES,
    name: "sales.receiveSpec",
  });
}

export async function cancelSpecAction(raw: unknown) {
  return runAction(raw, cancelSpecSchema, (ctx, i) => cancelSpec(getDb(), ctx, i), {
    ...SALES,
    name: "sales.cancelSpec",
  });
}

export async function attachSalesFilesAction(raw: unknown) {
  return runAction(raw, attachSalesFilesSchema, (ctx, i) => attachSalesFiles(getDb(), ctx, i), {
    ...SALES,
    name: "sales.attachSalesFiles",
  });
}
