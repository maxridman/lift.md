"use server";

import { contractActs, periodLock } from "@/composition";
import { runAction } from "@/modules/identity";
import {
  attachElevatorSchema,
  attachElevatorToContract,
  cancelContractUnitEntry,
  cancelUnitSchema,
  endCoverage,
  endCoverageSchema,
  setMonthlyFee,
  setMonthlyFeeSchema,
  setStatementCycle,
  setStatementCycleSchema,
  terminateContract,
  terminateContractSchema,
} from "@/modules/register";
import { getDb } from "@/platform/db";

/**
 * Contract changes that reach billing: fees, coverage and the statement cycle. They live in the
 * app because they need billing's period lock, which only composition wires
 * (register may not import billing, ADR-025). The services authorize,
 * validate and audit; the fee change is idempotent.
 */
const REGISTER = { revalidate: ["/[locale]/register"] } as const;
const deps = { periodLock };

export async function setMonthlyFeeAction(raw: unknown) {
  return runAction(
    raw,
    setMonthlyFeeSchema,
    (ctx, i, tx) => setMonthlyFee(tx ?? getDb(), ctx, i, deps),
    {
      ...REGISTER,
      name: "register.setMonthlyFee",
      idempotency: { scope: "register.setMonthlyFee" },
    },
  );
}

export async function attachElevatorAction(raw: unknown) {
  return runAction(
    raw,
    attachElevatorSchema,
    (ctx, i) => attachElevatorToContract(getDb(), ctx, i, deps),
    { ...REGISTER, name: "register.attachElevator" },
  );
}

export async function endCoverageAction(raw: unknown) {
  return runAction(raw, endCoverageSchema, (ctx, i) => endCoverage(getDb(), ctx, i, deps), {
    ...REGISTER,
    name: "register.endCoverage",
  });
}

export async function cancelUnitAction(raw: unknown) {
  return runAction(
    raw,
    cancelUnitSchema,
    (ctx, i) => cancelContractUnitEntry(getDb(), ctx, i, deps),
    { ...REGISTER, name: "register.cancelUnit" },
  );
}

export async function terminateContractAction(raw: unknown) {
  return runAction(
    raw,
    terminateContractSchema,
    (ctx, i) => terminateContract(getDb(), ctx, i, deps),
    { ...REGISTER, name: "register.terminateContract" },
  );
}

/** One statement a month or a quarter (ADR-113): asks billing what is billed already. */
export async function setStatementCycleAction(raw: unknown) {
  return runAction(
    raw,
    setStatementCycleSchema,
    (ctx, i) => setStatementCycle(getDb(), ctx, i, { ...deps, contractActs }),
    {
      ...REGISTER,
      name: "register.setStatementCycle",
      revalidate: ["/[locale]/register", "/[locale]/billing"],
    },
  );
}
