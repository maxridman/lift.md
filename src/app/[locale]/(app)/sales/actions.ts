"use server";

import { z } from "zod";

import { vatPolicy } from "@/composition";
import { runAction } from "@/modules/identity";
import { createClientWithBuilding, createClientWithBuildingSchema } from "@/modules/register";
import {
  postponePaymentNotice,
  postponePaymentNoticeSchema,
  sendPaymentNotice,
  sendPaymentNoticeSchema,
  createManualContract,
  createManualContractFormSchema,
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
  addElevatorSpec,
  addElevatorSpecSchema,
  attachSalesFiles,
  attachSalesFilesSchema,
  removeElevatorSpec,
  removeElevatorSpecSchema,
  updateElevatorSpec,
  updateElevatorSpecSchema,
  createLead,
  createLeadFormSchema,
  fromSiteForm,
  markLost,
  markLostSchema,
  moveOpportunity,
  moveOpportunitySchema,
  qualifyOpportunity,
  qualifyOpportunityFormSchema,
  reopenOpportunity,
  reopenOpportunitySchema,
  siteIds,
  updateOpportunity,
  updateOpportunityFormSchema,
} from "@/modules/sales";
import { authorize } from "@/platform/actor";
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

const qualifyWithNewClientSchema = createClientWithBuildingSchema.extend({
  opportunityId: z.uuid(),
  version: z.number().int().min(1),
});

/**
 * Qualify > "Add New Client" (Max 2026-12-14): adds the client and its first
 * building (register) and qualifies the lead with that building (sales). The
 * action is idempotent, so all three run in the key's one transaction: a
 * refused qualify (stale or closed lead) leaves no client behind, and a
 * repeated submit replays the first result.
 */
export async function qualifyWithNewClientAction(raw: unknown) {
  return runAction(
    raw,
    qualifyWithNewClientSchema,
    async (ctx, i, tx) => {
      authorize(ctx, "sales.write");
      const db = tx ?? getDb();
      const { opportunityId, version, ...client } = i;
      const made = await createClientWithBuilding(db, ctx, client);
      await qualifyOpportunity(db, ctx, {
        id: opportunityId,
        version,
        clientId: made.id,
        buildingId: made.buildingId,
      });
      return { id: made.id, buildingId: made.buildingId, warnings: made.warnings ?? [] };
    },
    {
      revalidate: [...SALES.revalidate, "/[locale]/register"],
      name: "sales.qualifyWithNewClient",
      idempotency: { scope: "sales.qualifyWithNewClient" },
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

export async function addElevatorSpecAction(raw: unknown) {
  return runAction(raw, addElevatorSpecSchema, (ctx, i) => addElevatorSpec(getDb(), ctx, i), {
    ...SALES,
    name: "sales.addElevatorSpec",
  });
}

export async function updateElevatorSpecAction(raw: unknown) {
  return runAction(raw, updateElevatorSpecSchema, (ctx, i) => updateElevatorSpec(getDb(), ctx, i), {
    ...SALES,
    name: "sales.updateElevatorSpec",
  });
}

export async function removeElevatorSpecAction(raw: unknown) {
  return runAction(raw, removeElevatorSpecSchema, (ctx, i) => removeElevatorSpec(getDb(), ctx, i), {
    ...SALES,
    name: "sales.removeElevatorSpec",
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

/** A sales contract made by hand, registered at once (ADR-082; Legal). */
export async function createManualContractAction(raw: unknown) {
  return runAction(
    raw,
    createManualContractFormSchema,
    (ctx, i, tx) => {
      const { site, ...rest } = i;
      const { clientId, buildingId } = siteIds(site);
      return createManualContract(tx ?? getDb(), ctx, {
        ...rest,
        clientId: clientId!,
        buildingId: buildingId!,
      });
    },
    {
      revalidate: ["/[locale]/sales", "/[locale]/billing", "/[locale]/projects"],
      name: "sales.createManualContract",
      idempotency: { scope: "sales.createManualContract" },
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

/** Payment notices to the client: Now or Not now (CRM revision 2 PR H2, ADR-086). */
export async function sendPaymentNoticeAction(raw: unknown) {
  return runAction(raw, sendPaymentNoticeSchema, (ctx, i) => sendPaymentNotice(getDb(), ctx, i), {
    revalidate: ["/[locale]/sales"],
    name: "sales.sendPaymentNotice",
  });
}

export async function postponePaymentNoticeAction(raw: unknown) {
  return runAction(
    raw,
    postponePaymentNoticeSchema,
    (ctx, i) => postponePaymentNotice(getDb(), ctx, i),
    { revalidate: ["/[locale]/sales", "/[locale]/tasks"], name: "sales.postponePaymentNotice" },
  );
}
