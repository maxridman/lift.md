"use server";

import { periodLock } from "@/composition";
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
  terminateContract,
  terminateContractSchema,
} from "@/modules/register";
import { getDb } from "@/platform/db";

/**
 * Contract changes that reach billing: fees and coverage. They live in the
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
