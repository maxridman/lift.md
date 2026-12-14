"use server";

import { z } from "zod";

import { vatPolicy } from "@/composition";
import { runAction } from "@/modules/identity";
import { createClientWithBuilding, createClientWithBuildingSchema } from "@/modules/register";
import {
  registerContract,
  registerContractSchema,
  updateMilestones,
  updateMilestonesSchema,
  approveOffer,
  approveOfferSchema,
  draftOffer,
  draftOfferSchema,
  returnOffer,
  returnOfferSchema,
  submitOffer,
  submitOfferSchema,
  updateOfferDraft,
  updateOfferDraftSchema,
  attachSalesFiles,
  attachSalesFilesSchema,
  cancelSpec,
  cancelSpecSchema,
  createLead,
  createLeadFormSchema,
  fromSiteForm,
  getOpportunity,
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
import { Conflict } from "@/platform/problem";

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

const qualifyWithNewClientSchema = createClientWithBuildingSchema.extend({
  opportunityId: z.uuid(),
  version: z.number().int().min(1),
});

/**
 * Qualify > "Add New Client" (Max 2026-12-14): adds the client and its first
 * building (register, one transaction), then qualifies the lead with that
 * building. Two modules, so two transactions: a stale lead is refused before
 * the client is added; should qualifying still fail, the client stays and
 * can be picked in Qualify.
 */
export async function qualifyWithNewClientAction(raw: unknown) {
  return runAction(
    raw,
    qualifyWithNewClientSchema,
    async (ctx, i) => {
      const { opportunityId, version, ...client } = i;
      const db = getDb();
      const lead = await getOpportunity(db, ctx, { id: opportunityId });
      if (lead.version !== version) throw new Conflict("stale_opportunity");
      const made = await createClientWithBuilding(db, ctx, client);
      await qualifyOpportunity(db, ctx, {
        id: opportunityId,
        version,
        clientId: made.id,
        buildingId: made.buildingId,
      });
      return { id: made.id, buildingId: made.buildingId, warnings: made.warnings };
    },
    {
      revalidate: [...SALES.revalidate, "/[locale]/register"],
      name: "sales.qualifyWithNewClient",
    },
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

/* Offers (M6 phase 5). */

export async function draftOfferAction(raw: unknown) {
  return runAction(raw, draftOfferSchema, (ctx, i) => draftOffer(getDb(), ctx, i), {
    ...SALES,
    name: "sales.draftOffer",
  });
}

export async function updateOfferDraftAction(raw: unknown) {
  return runAction(raw, updateOfferDraftSchema, (ctx, i) => updateOfferDraft(getDb(), ctx, i), {
    ...SALES,
    name: "sales.updateOfferDraft",
  });
}

export async function submitOfferAction(raw: unknown) {
  return runAction(
    raw,
    submitOfferSchema,
    async (ctx, i) => {
      await submitOffer(getDb(), ctx, i, { vat: vatPolicy });
    },
    { ...SALES, name: "sales.submitOffer" },
  );
}

export async function approveOfferAction(raw: unknown) {
  return runAction(raw, approveOfferSchema, (ctx, i, tx) => approveOffer(tx ?? getDb(), ctx, i), {
    ...SALES,
    name: "sales.approveOffer",
    idempotency: { scope: "sales.approveOffer" },
  });
}

export async function returnOfferAction(raw: unknown) {
  return runAction(raw, returnOfferSchema, (ctx, i) => returnOffer(getDb(), ctx, i), {
    ...SALES,
    name: "sales.returnOffer",
  });
}

export async function registerContractAction(raw: unknown) {
  return runAction(
    raw,
    registerContractSchema,
    (ctx, i, tx) => registerContract(tx ?? getDb(), ctx, i),
    {
      revalidate: ["/[locale]/sales", "/[locale]/billing", "/[locale]/projects"],
      name: "sales.registerContract",
      idempotency: { scope: "sales.registerContract" },
    },
  );
}

/** Changes payment milestones not yet due or invoiced (M8, sales.milestone.write). */
export async function updateMilestonesAction(raw: unknown) {
  return runAction(
    raw,
    updateMilestonesSchema,
    (ctx, i, tx) => updateMilestones(tx ?? getDb(), ctx, i),
    {
      revalidate: ["/[locale]/sales", "/[locale]/billing"],
      name: "sales.updateMilestones",
    },
  );
}
