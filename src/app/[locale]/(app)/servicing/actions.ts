"use server";

import { periodLock } from "@/composition";
import { runAction } from "@/modules/identity";
import {
  addServiceLogEntry,
  addServiceLogEntrySchema,
  approveSparePart,
  approveSparePartSchema,
  assignElevators,
  assignmentChangeSchema,
  confirmIdlePeriod,
  confirmIdlePeriodSchema,
  elevatorHistorySchema,
  endIdlePeriod,
  endIdlePeriodSchema,
  getElevatorHistory,
  priceSparePart,
  priceSparePartSchema,
  recordIdlePeriod,
  recordIdlePeriodSchema,
  recordSparePart,
  recordSparePartSchema,
  recordUpsDischarge,
  recordUpsDischargeSchema,
  rejectIdlePeriod,
  rejectIdlePeriodSchema,
  rejectSparePart,
  rejectSparePartSchema,
  setIdleBillingExclusion,
  setIdleBillingExclusionSchema,
  unassignElevators,
} from "@/modules/servicing";
import { getDb } from "@/platform/db";

/**
 * Servicing records from the phone page and the office queues (M2 phase 4).
 * They live in the app because the stop and part changes need billing's
 * period lock, which only composition wires (ADR-025). The services
 * authorize, validate and audit. Records made on a phone are idempotent, so
 * a resend on a bad connection doesn't add a second visit or part. The
 * office's confirm and reject need no key: the services lock the row and
 * check its state, so a repeat is refused (Conflict), never applied twice.
 */
const SERVICING = {
  revalidate: ["/[locale]/m/elevators", "/[locale]/register/elevators", "/[locale]/servicing"],
} as const;
const deps = { periodLock };

export async function addVisitAction(raw: unknown) {
  return runAction(
    raw,
    addServiceLogEntrySchema,
    (ctx, i, tx) => addServiceLogEntry(tx ?? getDb(), ctx, i),
    { ...SERVICING, name: "servicing.addVisit", idempotency: { scope: "servicing.addVisit" } },
  );
}

/** A lift's full UPS discharge (ADR-118). */
export async function recordUpsDischargeAction(raw: unknown) {
  return runAction(
    raw,
    recordUpsDischargeSchema,
    (ctx, i, tx) => recordUpsDischarge(tx ?? getDb(), ctx, i),
    {
      ...SERVICING,
      name: "servicing.recordUpsDischarge",
      idempotency: { scope: "servicing.recordUpsDischarge" },
    },
  );
}

export async function reportStoppedAction(raw: unknown) {
  return runAction(
    raw,
    recordIdlePeriodSchema,
    (ctx, i, tx) => recordIdlePeriod(tx ?? getDb(), ctx, i, deps),
    {
      ...SERVICING,
      name: "servicing.reportStopped",
      idempotency: { scope: "servicing.reportStopped" },
    },
  );
}

export async function backInServiceAction(raw: unknown) {
  return runAction(
    raw,
    endIdlePeriodSchema,
    (ctx, i, tx) => endIdlePeriod(tx ?? getDb(), ctx, i, deps),
    {
      ...SERVICING,
      name: "servicing.backInService",
      idempotency: { scope: "servicing.backInService" },
    },
  );
}

export async function requestPartAction(raw: unknown) {
  return runAction(
    raw,
    recordSparePartSchema,
    (ctx, i, tx) => recordSparePart(tx ?? getDb(), ctx, i, deps),
    {
      ...SERVICING,
      name: "servicing.requestPart",
      idempotency: { scope: "servicing.requestPart" },
    },
  );
}

export async function confirmIdleAction(raw: unknown) {
  return runAction(
    raw,
    confirmIdlePeriodSchema,
    (ctx, i) => confirmIdlePeriod(getDb(), ctx, i, deps),
    { ...SERVICING, name: "servicing.confirmIdle" },
  );
}

export async function rejectIdleAction(raw: unknown) {
  return runAction(
    raw,
    rejectIdlePeriodSchema,
    (ctx, i) => rejectIdlePeriod(getDb(), ctx, i, deps),
    {
      ...SERVICING,
      name: "servicing.rejectIdle",
    },
  );
}

/** The "Exclude from billing" switch on a stop tile (CRM revision 1, remark 6). */
export async function setIdleBillingAction(raw: unknown) {
  return runAction(
    raw,
    setIdleBillingExclusionSchema,
    (ctx, i) => setIdleBillingExclusion(getDb(), ctx, i, deps),
    { ...SERVICING, name: "servicing.setIdleBilling" },
  );
}

/** The accountant's price for a part approved without one (CRM revision 1, remark 2). */
export async function pricePartAction(raw: unknown) {
  return runAction(raw, priceSparePartSchema, (ctx, i) => priceSparePart(getDb(), ctx, i, deps), {
    ...SERVICING,
    name: "servicing.pricePart",
    idempotency: { scope: "servicing.pricePart" },
  });
}

export async function approvePartAction(raw: unknown) {
  return runAction(
    raw,
    approveSparePartSchema,
    (ctx, i, tx) => approveSparePart(tx ?? getDb(), ctx, i, deps),
    {
      ...SERVICING,
      name: "servicing.approvePart",
      idempotency: { scope: "servicing.approvePart" },
    },
  );
}

export async function rejectPartAction(raw: unknown) {
  return runAction(raw, rejectSparePartSchema, (ctx, i) => rejectSparePart(getDb(), ctx, i, deps), {
    ...SERVICING,
    name: "servicing.rejectPart",
  });
}

/** "Show more" on the servicing history; `servicing.read` is checked by the service. */
export async function loadServicingHistoryAction(raw: unknown) {
  return runAction(raw, elevatorHistorySchema, (ctx, i) => getElevatorHistory(getDb(), ctx, i), {
    name: "servicing.history",
  });
}

/** Technicians of an elevator (M5, servicing.assignment.write). */
export async function assignElevatorsAction(raw: unknown) {
  return runAction(raw, assignmentChangeSchema, (ctx, i) => assignElevators(getDb(), ctx, i), {
    ...SERVICING,
    name: "servicing.assignElevators",
  });
}

export async function unassignElevatorsAction(raw: unknown) {
  return runAction(raw, assignmentChangeSchema, (ctx, i) => unassignElevators(getDb(), ctx, i), {
    ...SERVICING,
    name: "servicing.unassignElevators",
  });
}
