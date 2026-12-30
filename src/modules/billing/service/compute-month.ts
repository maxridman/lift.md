import { type BillableContract, type BillableUnit, getBillableUnits } from "@/modules/register";
import { getBillingInputs } from "@/modules/servicing";
import type { ActorContext } from "@/platform/actor";
import type { Tx } from "@/platform/db/transaction";
import { logger } from "@/platform/logger";

import { actKey } from "../act-key";
import { selectVatRules } from "../db/billing";
import { selectFeeOverrides } from "../db/fee-override";
import { selectManualCharges } from "../db/manual";
import { selectWholeActs } from "../db/statements";
import {
  computeStatement,
  ENGINE_VERSION,
  type IdlePolicy,
  type StatementInput,
  type StatementResult,
  type StatementUnit,
  type VatRuleInput,
} from "../engine";
import { closesQuarter, quarterMonths } from "../periods";

/**
 * What a month bills, act by act: a contract's elevators, address by address
 * (ADR-115). The engine's inputs and results.
 * Generation, approval, corrections, deleting drafts and the stale check all
 * compare against this one function. Callers hold the period lock.
 *
 * A contract billed by quarter (ADR-113) has nothing in the first two months;
 * in the last one its statement takes the units, stops and parts of all three.
 */
const nextDay = (iso: string) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

function idlePolicyOf(contract: BillableContract): IdlePolicy {
  const params = contract.idleFeeParams;
  switch (contract.idleFeePolicy) {
    case "fixed_per_idle_day":
      return { kind: "fixed_per_idle_day", perDayBani: BigInt(String(params.perDayBani)) };
    case "waive_if_idle_at_least":
      return { kind: "waive_if_idle_at_least", thresholdDays: Number(params.thresholdDays) };
    case "no_adjustment":
      return { kind: "no_adjustment" };
    default:
      return { kind: "pro_rata_calendar_days" };
  }
}

export interface Computed {
  /** `actKey` of its contract and address. */
  key: string;
  /** Null: the whole contract, for an act from before ADR-115. */
  buildingId: string | null;
  contract: Omit<BillableContract, "units">;
  input: StatementInput;
  result: StatementResult;
}

export interface FailedContract {
  key: string;
  contractId: string;
  reason: string;
}

/** A contract due in a month: one month's units, or a quarter's with each month's fee. */
interface DueContract extends Omit<BillableContract, "units"> {
  units: DueUnit[];
}
interface DueUnit extends BillableUnit {
  /** Only by quarter: the months the unit was covered in, each with its fee. */
  monthlyFees?: { month: string; feeBani: bigint }[];
}

interface MonthContracts {
  month: string;
  contracts: BillableContract[];
}

/**
 * The months behind the statements of `month`, oldest first: itself, and in a
 * quarter's last month the two before it. Without `contractIds`, all contracts.
 */
async function loadMonths(
  tx: Tx,
  ctx: ActorContext,
  month: string,
  contractIds?: string[],
): Promise<MonthContracts[]> {
  const loaded: MonthContracts[] = [];
  for (const m of closesQuarter(month) ? quarterMonths(month) : [month]) {
    loaded.push({
      month: m,
      contracts: await getBillableUnits(tx, ctx, { month: m, contractIds }),
    });
  }
  return loaded;
}

/** The contracts that get a statement in the last of `months`, by contract id. */
function dueContracts(months: readonly MonthContracts[]): DueContract[] {
  const last = months.at(-1)!;
  const due = new Map<string, DueContract>(
    last.contracts.filter((c) => !c.quarterly).map((c) => [c.id, c]),
  );
  if (closesQuarter(last.month)) {
    for (const { month, contracts } of months) {
      for (const c of contracts.filter((q) => q.quarterly)) {
        due.set(c.id, { ...c, units: addMonth(due.get(c.id)?.units ?? [], c.units, month) });
      }
    }
  }
  return [...due.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The quarter's units so far with one more month's: an elevator gone in January stays. */
function addMonth(sofar: DueUnit[], units: readonly BillableUnit[], month: string): DueUnit[] {
  const earlier = new Map(sofar.map((u) => [u.contractUnitId, u]));
  const now = new Set(units.map((u) => u.contractUnitId));
  return [
    ...sofar.filter((u) => !now.has(u.contractUnitId)),
    ...units.map((u) => ({
      ...u,
      monthlyFees: [
        ...(earlier.get(u.contractUnitId)?.monthlyFees ?? []),
        // A unit without a fee bills 0 and shows ZERO_FEE (and on the checklist).
        { month: `${month}-01`, feeBani: u.monthlyFeeBani ?? 0n },
      ],
    })),
  ];
}

/** The contract as its statement of `month` bills it; undefined when none is due then. */
export async function dueContract(
  tx: Tx,
  ctx: ActorContext,
  month: string,
  contractId: string,
): Promise<DueContract | undefined> {
  return dueContracts(await loadMonths(tx, ctx, month, [contractId]))[0];
}

type Part = Awaited<ReturnType<typeof getBillingInputs>>["parts"][number];
type Idle = Awaited<ReturnType<typeof getBillingInputs>>["idlePeriods"][number];

const covers = (c: Pick<BillableContract, "units">, elevatorId: string, day: string) =>
  c.units.some(
    (u) =>
      u.elevatorId === elevatorId &&
      u.coverage.from <= day &&
      (u.coverage.to === null || day < u.coverage.to),
  );
const holds = (c: Pick<BillableContract, "units">, elevatorId: string) =>
  c.units.some((u) => u.elevatorId === elevatorId);

/**
 * The contract that bills a part: the one covering its install day, else the
 * first covering the elevator that month, so an elevator moved between
 * contracts is never billed twice for one part. In a quarter's last month a
 * contract billed by quarter counts with all its elevators of the quarter. In
 * the months before, it takes a part of an elevator that it had but no
 * contract holds that month: a monthly contract already billed any other.
 */
function ownerOf(
  part: Part,
  inMonth: readonly BillableContract[],
  quarterly: readonly DueContract[],
  closing: boolean,
): string | undefined {
  const covering = (list: readonly Pick<BillableContract, "id" | "units">[]) =>
    list.find((c) => covers(c, part.elevatorId, part.installedOn));
  const holders = inMonth.filter((c) => holds(c, part.elevatorId));
  const before = quarterly.filter((c) => holds(c, part.elevatorId));
  const owner = closing
    ? (covering(holders) ?? covering(before) ?? holders[0] ?? before[0])
    : (covering(holders) ?? holders[0] ?? covering(before) ?? before[0]);
  return owner?.id;
}

interface MonthInputs {
  /** Confirmed stops by contract; a stop over two months is there once. */
  idle: Map<string, Map<string, Idle>>;
  parts: Map<string, Part[]>;
}

/** Stops and parts of the due contracts, month by month, each part with its one owner. */
async function loadInputs(
  tx: Tx,
  ctx: ActorContext,
  months: readonly MonthContracts[],
  due: readonly DueContract[],
  partial: boolean,
): Promise<MonthInputs> {
  const inputs: MonthInputs = { idle: new Map(), parts: new Map() };
  const dueById = new Map(due.map((c) => [c.id, c]));
  const last = months.at(-1)!.month;
  let allMonths: MonthContracts[] | undefined;
  for (const { month, contracts } of months) {
    // Before the closing month only the quarterly contracts still have something to bill.
    const here = due.filter((c) => month === last || c.quarterly);
    const elevatorIds = [...new Set(here.flatMap((c) => c.units.map((u) => u.elevatorId)))];
    if (elevatorIds.length === 0) continue;
    const { idlePeriods, parts } = await getBillingInputs(tx, ctx, { month, elevatorIds });

    const inMonth = new Map(contracts.map((c) => [c.id, c]));
    for (const c of here) {
      for (const p of idlePeriods) {
        if (!holds(inMonth.get(c.id) ?? { units: [] }, p.elevatorId)) continue;
        const own = inputs.idle.get(c.id) ?? new Map<string, Idle>();
        inputs.idle.set(c.id, own.set(p.id, p));
      }
    }

    if (parts.length === 0) continue;
    // The owner is chosen among all contracts, also when only some are computed:
    // else recomputing one of two contracts would bill the other's part again.
    allMonths ??= partial ? await loadMonths(tx, ctx, last) : [...months];
    const candidates = allMonths.find((m) => m.month === month)!.contracts;
    const quarterly =
      allMonths.length > 1 ? dueContracts(allMonths).filter((c) => c.quarterly) : [];
    for (const part of parts) {
      const owner = ownerOf(part, candidates, quarterly, month === last);
      const contract = owner === undefined ? undefined : dueById.get(owner);
      // A monthly contract billed its earlier parts with their own month.
      if (!contract || (month !== last && !contract.quarterly)) continue;
      inputs.parts.set(contract.id, [...(inputs.parts.get(contract.id) ?? []), part]);
    }
  }
  return inputs;
}

async function loadVatRules(tx: Tx): Promise<VatRuleInput[]> {
  return (await selectVatRules(tx))
    .filter((r) => ["service_fee", "spare_part", "manual"].includes(r.lineKind))
    .map((r) => ({
      id: r.id,
      buildingType: r.buildingType as VatRuleInput["buildingType"],
      lineKind: r.lineKind as VatRuleInput["lineKind"],
      treatment: r.treatment as VatRuleInput["treatment"],
      rateBp: r.rateBp,
      effective: { from: r.from, to: r.until === null ? null : nextDay(r.until) },
    }));
}

const unitInput = (u: DueUnit): StatementUnit => ({
  contractUnitId: u.contractUnitId,
  elevatorId: u.elevatorId,
  elevatorCode: u.elevatorCode,
  building: u.building,
  coverage: u.coverage,
  // A unit without a fee bills 0 and shows ZERO_FEE (and on the checklist).
  monthlyFeeBani: u.monthlyFeeBani ?? 0n,
  ...(u.monthlyFees ? { monthlyFees: u.monthlyFees } : {}),
  descriptionRo: u.descriptionRo,
});

const partInput = (p: Part): StatementInput["spareParts"][number] => ({
  id: p.id,
  elevatorId: p.elevatorId,
  installedOn: p.installedOn,
  // Approved after its own month closed: bills in this one (servicing's bill_in_month).
  ...(p.billInMonth ? { billedIn: p.billInMonth } : {}),
  name: p.partCode ? `${p.partName} (${p.partCode})` : p.partName,
  quantity: p.quantity,
  unit: p.unit,
  unitPriceBani: p.unitPriceBani,
});

const yearMonth = (month: string) => {
  const [year, mon] = month.split("-").map(Number) as [number, number];
  return { year, month: mon };
};

/** One act's share of its contract. */
interface ActScope {
  buildingId: string | null;
  units: DueUnit[];
  holds: (elevatorId: string) => boolean;
}

/** The contract's units by address, or all in one act when it stays whole. */
function actScopes(contract: DueContract, whole: boolean): ActScope[] {
  if (whole) return [{ buildingId: null, units: contract.units, holds: () => true }];
  const byBuilding = new Map<string, DueUnit[]>();
  for (const u of contract.units) {
    byBuilding.set(u.building.id, [...(byBuilding.get(u.building.id) ?? []), u]);
  }
  const known = new Set(contract.units.map((u) => u.elevatorId));
  return [...byBuilding].map(([buildingId, units], i) => {
    const own = new Set(units.map((u) => u.elevatorId));
    // Work on an elevator the contract no longer has goes to the first act, whose
    // engine refuses it out loud: left out, it would never be billed.
    return {
      buildingId,
      units,
      holds: (elevatorId) => own.has(elevatorId) || (i === 0 && !known.has(elevatorId)),
    };
  });
}

/**
 * Loads and computes the month for all contracts or the listed ones, an act for
 * each address. An act for the whole contract from before ADR-115 stays one: for
 * good once issued, while its edits are open, and else until `split` (generating
 * the month). The caller holds the period lock.
 */
export async function computeMonth(
  tx: Tx,
  ctx: ActorContext,
  month: string,
  contractIds?: string[],
  options: { split?: boolean } = {},
): Promise<{ computed: Computed[]; failed: FailedContract[] }> {
  const months = await loadMonths(tx, ctx, month, contractIds);
  const contracts = dueContracts(months);
  const { idle, parts } = await loadInputs(tx, ctx, months, contracts, contractIds !== undefined);
  const allRules = await loadVatRules(tx);
  // Rules for parts and manual lines go only to statements with such lines, so
  // adding one never changes the inputs hash of the others.
  const rulesFor = (parts: boolean, manualLines: boolean) =>
    allRules.filter(
      (r) => (parts || r.lineKind !== "spare_part") && (manualLines || r.lineKind !== "manual"),
    );
  const ids = contracts.map((c) => c.id);
  const manual = await selectManualCharges(tx, `${month}-01`, ids);
  const overrides = await selectFeeOverrides(tx, `${month}-01`, ids);

  const wholeActs = await selectWholeActs(tx, `${month}-01`, contractIds);
  const isWhole = (id: string) =>
    wholeActs.has(id) && !(options.split === true && wholeActs.get(id) === null);

  const computed: Computed[] = [];
  const failed: FailedContract[] = [];
  const acts = contracts.flatMap((contract) =>
    actScopes(contract, isWhole(contract.id)).map((scope) => ({ contract, scope })),
  );
  for (const { contract, scope } of acts) {
    const act = { key: actKey(contract.id, scope.buildingId), buildingId: scope.buildingId };
    const spareParts = (parts.get(contract.id) ?? [])
      .filter((p) => scope.holds(p.elevatorId))
      .map(partInput);
    const charges = manual.filter((m) => m.contractId === contract.id && scope.holds(m.elevatorId));
    const input: StatementInput = {
      engineVersion: ENGINE_VERSION,
      period: yearMonth(month),
      ...(contract.quarterly ? { periodFrom: yearMonth(quarterMonths(month)[0]) } : {}),
      contract: {
        id: contract.id,
        number: contract.number,
        validity: contract.validity,
        idlePolicy: idlePolicyOf(contract),
      },
      units: scope.units.map(unitInput),
      idlePeriods: [...(idle.get(contract.id)?.values() ?? [])]
        .filter((p) => scope.holds(p.elevatorId))
        .map((p) => ({
          id: p.id,
          elevatorId: p.elevatorId,
          range: { from: p.from, to: p.until },
        })),
      spareParts,
      vatRules: rulesFor(spareParts.length > 0, charges.length > 0),
    };
    if (charges.length > 0) {
      input.manualCharges = charges.map((m) => ({
        id: m.id,
        elevatorId: m.elevatorId,
        description: m.description,
        quantity: m.quantity,
        unit: m.unit,
        unitPriceBani: m.unitPriceBani,
      }));
    }
    // A unit that left the month since keeps its row but no longer bills.
    const onContract = new Set(scope.units.map((u) => u.contractUnitId));
    const amounts = overrides.filter((o) => onContract.has(o.contractUnitId));
    if (amounts.length > 0) {
      input.feeOverrides = amounts.map((o) => ({
        id: o.id,
        contractUnitId: o.contractUnitId,
        amountBani: o.amountBani,
      }));
    }
    try {
      computed.push({ ...act, contract, input, result: computeStatement(input) });
    } catch (error) {
      // The engine throws only on data the register should not allow (for
      // example one elevator on two units): skip this contract, keep the run.
      const reason = error instanceof Error ? error.message : "engine_error";
      logger().warn(
        { contractId: contract.id, month, reason },
        "billing engine refused a contract",
      );
      failed.push({ key: act.key, contractId: contract.id, reason });
    }
  }
  return { computed, failed };
}
