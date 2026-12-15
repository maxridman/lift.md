"use server";

import { runAction } from "@/modules/identity";
import {
  assignCrew,
  assignCrewFormSchema,
  assignVisit,
  assignVisitSchema,
  cancelEntry,
  cancelEntrySchema,
} from "@/modules/roster";
import { getDb } from "@/platform/db";

/* Server actions for the two roster pages (ADR-081); each service authorizes again. */

const ROSTERS = {
  revalidate: ["/[locale]/servicing/roster", "/[locale]/projects/roster", "/[locale]/tasks"],
} as const;

export async function assignVisitAction(raw: unknown) {
  return runAction(raw, assignVisitSchema, (ctx, i) => assignVisit(getDb(), ctx, i), {
    ...ROSTERS,
    name: "roster.assignVisit",
    idempotency: { scope: "roster.assignVisit" },
  });
}

export async function assignCrewAction(raw: unknown) {
  return runAction(
    raw,
    assignCrewFormSchema,
    (ctx, { crew, ...rest }) =>
      assignCrew(getDb(), ctx, { ...rest, personIds: crew.map((r) => r.personId) }),
    { ...ROSTERS, name: "roster.assignCrew", idempotency: { scope: "roster.assignCrew" } },
  );
}

export async function cancelRosterEntryAction(raw: unknown) {
  return runAction(raw, cancelEntrySchema, (ctx, i) => cancelEntry(getDb(), ctx, i), {
    ...ROSTERS,
    name: "roster.cancelEntry",
  });
}
