"use server";

import {
  checkActs,
  checkActsSchema,
  recallActEdits,
  recallActEditsSchema,
  saveManyActEdits,
  saveManyActEditsSchema,
  sendActEdits,
  sendActEditsSchema,
} from "@/modules/billing";
import type { ClientBuilding, FoundElevator } from "@/modules/billing/ui/act-edits-dialogs";
import { runAction } from "@/modules/identity";
import { describeBuildings, listElevators, listElevatorsSchema } from "@/modules/register";
import { getDb } from "@/platform/db";

/**
 * The grid of acts (ADR-114). A save doesn't revalidate: the grid holds what it
 * saved, and refreshing hundreds of acts after each cell would be slow. No
 * action here changes an act, so none needs an idempotency key: the version
 * refuses a second save of the same list.
 */
const FOUND = 20;

export async function saveActEditsAction(raw: unknown) {
  return runAction(raw, saveManyActEditsSchema, (ctx, i) => saveManyActEdits(getDb(), ctx, i), {
    name: "billing.saveActEdits",
  });
}

export async function sendActEditsAction(raw: unknown) {
  return runAction(raw, sendActEditsSchema, (ctx, i) => sendActEdits(getDb(), ctx, i), {
    revalidate: ["/[locale]/billing", "/[locale]/servicing/act-edits"],
    name: "billing.sendActEdits",
  });
}

export async function recallActEditsAction(raw: unknown) {
  return runAction(raw, recallActEditsSchema, (ctx, i) => recallActEdits(getDb(), ctx, i), {
    name: "billing.recallActEdits",
  });
}

export async function checkActsAction(raw: unknown) {
  return runAction(raw, checkActsSchema, (ctx, i) => checkActs(getDb(), ctx, i), {
    name: "billing.checkActs",
  });
}

/** Elevators of the act's client, to add one to the act. */
export async function findElevatorsAction(raw: unknown) {
  return runAction(
    raw,
    listElevatorsSchema.pick({ q: true, clientId: true }).required(),
    async (ctx, i): Promise<FoundElevator[]> => {
      const { items } = await listElevators(getDb(), ctx, { ...i, limit: FOUND });
      return items.map((e) => ({
        id: e.id,
        code: e.internalCode,
        address: `${e.addressLine}, ${e.locality}`,
        contractNumber: e.contractNumber,
      }));
    },
    { name: "billing.findElevators" },
  );
}

/** The client's buildings, for a new elevator: also those without an act yet. */
export async function findBuildingsAction(raw: unknown) {
  return runAction(
    raw,
    listElevatorsSchema.pick({ clientId: true }).required(),
    async (ctx, { clientId }): Promise<ClientBuilding[]> =>
      (await describeBuildings(getDb(), ctx, { clientId })).map((b) => ({
        id: b.id,
        address: `${b.addressLine}, ${b.locality}`,
      })),
    { name: "billing.findBuildings" },
  );
}
