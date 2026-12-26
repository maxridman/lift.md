"use server";

import { runAction } from "@/modules/identity";
import {
  addCertificates,
  addCertificatesSchema,
  archiveSupplier,
  cancelRequest,
  cancelRequestSchema,
  chooseQuote,
  chooseQuoteSchema,
  createQuote,
  createQuoteSchema,
  createRequest,
  createRequestSchema,
  createSupplier,
  createSupplierSchema,
  markOrdered,
  markOrderedSchema,
  readAnswerSchema,
  readSupplierAnswer,
  receiveLines,
  receiveLinesSchema,
  quoteVersionSchema,
  removeCertificate,
  removeCertificateSchema,
  setImportRate,
  setImportRateSchema,
  setPaidAmount,
  setPaidAmountSchema,
  setRequestBuyer,
  setRequestBuyerSchema,
  setSafetyKind,
  setSafetyKindSchema,
  startPartSearch,
  startPartSearchSchema,
  supplierIdSchema,
  updateQuote,
  updateQuoteSchema,
  updateSupplier,
  updateSupplierSchema,
  withdrawQuote,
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

/* Quotes and purchase prices (ADR-106) */

export async function createQuoteAction(raw: unknown) {
  return runAction(raw, createQuoteSchema, (ctx, i, tx) => createQuote(tx ?? getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.createQuote",
    idempotency: { scope: "procurement.createQuote" },
  });
}

/** Starts a web search for a part (ADR-108); the worker makes it. */
export async function startPartSearchAction(raw: unknown) {
  return runAction(raw, startPartSearchSchema, (ctx, i) => startPartSearch(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.startPartSearch",
  });
}

/** Takes a supplier's pasted answer (ADR-109); the worker reads it. */
export async function readSupplierAnswerAction(raw: unknown) {
  return runAction(raw, readAnswerSchema, (ctx, i) => readSupplierAnswer(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.readSupplierAnswer",
  });
}

export async function updateQuoteAction(raw: unknown) {
  return runAction(raw, updateQuoteSchema, (ctx, i) => updateQuote(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.updateQuote",
  });
}

export async function withdrawQuoteAction(raw: unknown) {
  return runAction(raw, quoteVersionSchema, (ctx, i) => withdrawQuote(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.withdrawQuote",
  });
}

export async function chooseQuoteAction(raw: unknown) {
  return runAction(raw, chooseQuoteSchema, (ctx, i) => chooseQuote(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.chooseQuote",
  });
}

export async function setImportRateAction(raw: unknown) {
  return runAction(raw, setImportRateSchema, (ctx, i) => setImportRate(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.setImportRate",
  });
}

export async function setPaidAmountAction(raw: unknown) {
  return runAction(raw, setPaidAmountSchema, (ctx, i) => setPaidAmount(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.setPaidAmount",
  });
}

export async function setSafetyKindAction(raw: unknown) {
  return runAction(raw, setSafetyKindSchema, (ctx, i) => setSafetyKind(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.setSafetyKind",
  });
}

export async function addCertificatesAction(raw: unknown) {
  return runAction(raw, addCertificatesSchema, (ctx, i) => addCertificates(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.addCertificates",
  });
}

export async function removeCertificateAction(raw: unknown) {
  return runAction(raw, removeCertificateSchema, (ctx, i) => removeCertificate(getDb(), ctx, i), {
    ...PROCUREMENT,
    name: "procurement.removeCertificate",
  });
}
