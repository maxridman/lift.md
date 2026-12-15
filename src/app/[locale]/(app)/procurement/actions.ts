"use server";

import { runAction } from "@/modules/identity";
import {
  archiveSupplier,
  cancelRequest,
  cancelRequestSchema,
  createRequest,
  createRequestSchema,
  createSupplier,
  createSupplierSchema,
  markOrdered,
  markOrderedSchema,
  receiveLines,
  receiveLinesSchema,
  setRequestBuyer,
  setRequestBuyerSchema,
  supplierIdSchema,
  updateSupplier,
  updateSupplierSchema,
} from "@/modules/procurement";
import { getDb } from "@/platform/db";

/* Server actions for the procurement pages (M4 phase 7); each service authorizes again. */

const PROCUREMENT = { revalidate: ["/[locale]/procurement", "/[locale]/projects"] } as const;

export async function createRequestAction(raw: unknown) {
  return runAction(raw, createRequestSchema, (ctx, i, tx) => createRequest(tx ?? getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.createRequest",
    idempotency: { scope: "procurement.createRequest" },
  });
}

export async function markOrderedAction(raw: unknown) {
  return runAction(raw, markOrderedSchema, (ctx, i) => markOrdered(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.markOrdered",
  });
}

export async function receiveLinesAction(raw: unknown) {
  return runAction(raw, receiveLinesSchema, (ctx, i) => receiveLines(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.receiveLines",
  });
}

export async function cancelRequestAction(raw: unknown) {
  return runAction(raw, cancelRequestSchema, (ctx, i) => cancelRequest(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.cancelRequest",
  });
}

export async function createSupplierAction(raw: unknown) {
  return runAction(raw, createSupplierSchema, (ctx, i) => createSupplier(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.createSupplier",
  });
}

export async function updateSupplierAction(raw: unknown) {
  return runAction(raw, updateSupplierSchema, (ctx, i) => updateSupplier(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.updateSupplier",
  });
}

export async function archiveSupplierAction(raw: unknown) {
  return runAction(raw, supplierIdSchema, (ctx, i) => archiveSupplier(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.archiveSupplier",
  });
}

export async function setRequestBuyerAction(raw: unknown) {
  return runAction(raw, setRequestBuyerSchema, (ctx, i) => setRequestBuyer(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.setRequestBuyer",
  });
}
