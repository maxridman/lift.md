"use server";

import { contractActs, periodLock } from "@/composition";
import { assertDirectEdit } from "@/modules/billing";
import { runAction } from "@/modules/identity";
import {
  attachElevatorSchema,
  attachElevatorToContract,
  cancelContractUnitEntry,
  cancelUnitSchema,
  endCoverage,
  endCoverageSchema,
  getContract,
  setMonthlyFee,
  setMonthlyFeeSchema,
  setStatementCycle,
  setStatementCycleSchema,
  terminateContract,
  terminateContractSchema,
  updateContract,
  updateContractSchema,
} from "@/modules/register";
import { getDb } from "@/platform/db";

/**
 * Contract changes that reach billing: fees, coverage and the statement cycle. They live in the
 * app because they need billing's period lock, which only composition wires
 * (register may not import billing, ADR-025). The services authorize,
 * validate and audit; the fee change is idempotent. What an act already bills
 * changes through its edits and the Head of Servicing's approval (ADR-114),
 * unless the person holds `register.billed.direct`: `assertDirectEdit`.
 */
const REGISTER = { revalidate: ["/[locale]/register"] } as const;
const deps = { periodLock };

export async function setMonthlyFeeAction(raw: unknown) {
  return runAction(
    raw,
    setMonthlyFeeSchema,
    async (ctx, i, tx) => {
      await assertDirectEdit(tx ?? getDb(), ctx, { contractUnitId: i.contractUnitId });
      return setMonthlyFee(tx ?? getDb(), ctx, i, deps);
    },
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
    async (ctx, i) => {
      await assertDirectEdit(getDb(), ctx, { contractId: i.contractId });
      return attachElevatorToContract(getDb(), ctx, i, deps);
    },
    { ...REGISTER, name: "register.attachElevator" },
  );
}

export async function endCoverageAction(raw: unknown) {
  return runAction(
    raw,
    endCoverageSchema,
    async (ctx, i) => {
      await assertDirectEdit(getDb(), ctx, { contractUnitId: i.contractUnitId });
      return endCoverage(getDb(), ctx, i, deps);
    },
    { ...REGISTER, name: "register.endCoverage" },
  );
}

export async function cancelUnitAction(raw: unknown) {
  return runAction(
    raw,
    cancelUnitSchema,
    async (ctx, i) => {
      await assertDirectEdit(getDb(), ctx, { contractUnitId: i.contractUnitId });
      return cancelContractUnitEntry(getDb(), ctx, i, deps);
    },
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

/** The number and the fee while stopped are on the acts; the rest of the contract changes at once. */
export async function updateContractAction(raw: unknown) {
  return runAction(
    raw,
    updateContractSchema,
    async (ctx, i) => {
      const now = await getContract(getDb(), ctx, i.contractId);
      if (now.number !== i.number || !sameIdlePolicy(now, i)) {
        await assertDirectEdit(getDb(), ctx, { contractId: i.contractId });
      }
      return updateContract(getDb(), ctx, i);
    },
    { ...REGISTER, name: "register.updateContract" },
  );
}

type IdlePolicy = { idleFeePolicy: string; idleFeeParams?: Record<string, unknown> | null };
function sameIdlePolicy(a: IdlePolicy, b: IdlePolicy): boolean {
  const key = ({ idleFeePolicy, idleFeeParams: p }: IdlePolicy) =>
    [idleFeePolicy, p?.perDayBani ?? "", p?.thresholdDays ?? ""].map(String).join("|");
  return key(a) === key(b);
}
