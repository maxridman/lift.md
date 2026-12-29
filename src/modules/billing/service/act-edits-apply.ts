import {
  attachElevatorToContract,
  cancelContractUnitEntry,
  createBuilding,
  createElevator,
  describeBuildings,
  describeContracts,
  describeElevators,
  elevatorCoverage,
  type ElevatorCoverage,
  endCoverage,
  type RegisterDeps,
  setBuildingType,
  setContractNumber,
  setMonthlyFee,
} from "@/modules/register";
import { confirmIdlePeriod, recordIdlePeriod, rejectIdlePeriod } from "@/modules/servicing";
import { type SystemActor, systemActor } from "@/platform/actor";
import { addDays, lastDayOfMonth } from "@/platform/dates";
import type { Tx } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, DomainError, ValidationFailed } from "@/platform/problem";

import { actKey } from "../act-key";
import { type ActEditInput, type ActEditKind, type NewBuilding, sameAddress } from "../act-edits";
import { type ActState, actState, type StoredEdit } from "../act-view";
import { selectActRows } from "../db/act-edits";
import { insertFeeOverride, removeFeeOverride } from "../db/fee-override";
import { selectAffectedStatements, selectMonthStatements } from "../db/statements";
import { quarterMonths } from "../periods";
import { deleteAct, deletionOf, describeDeletion } from "./act-edits-delete";
import { computeMonth } from "./compute-month";
import { generatePeriod } from "./generate";
import { isLockedFrom } from "./vat-rules";

/**
 * Applying the edits of one act (ADR-114): each becomes the register or
 * servicing change it stands for, then the act is generated again, so it can
 * never say something its data does not. Saving runs the same code and rolls it
 * back, so what the accountant and the approver see is what approval does.
 *
 * The inner calls run as a system actor on a person's behalf that holds only
 * the rights below: neither the accountant nor the Head of Servicing holds all
 * of them. Callers have authorized the person and hold the exclusive period key.
 */
const RIGHTS = [
  "billing.read",
  "billing.statement.generate",
  "register.read",
  "register.building.set_type",
  "register.building.write",
  "register.contract.write",
  "register.elevator.write",
  "register.fee.write",
  "servicing.idle.confirm",
  "servicing.idle.write",
] as const;

export const editActor = (requestId: string, onBehalfOf: string): SystemActor =>
  systemActor("worker:billing.act-edits", RIGHTS, { requestId, onBehalfOf });

export interface Act {
  statementId: string;
  contractId: string;
  /** Null when it covers the whole contract (ADR-115). */
  buildingId: string | null;
  clientId: string;
  /** "YYYY-MM"; a quarter's last month. */
  month: string;
}

export interface EditPeople {
  requestId: string;
  /** Who proposed the edits: stops are reported in their name. */
  proposer: string;
  /** Who approves them (in a preview: who asks). */
  approver: string;
}

/** Every edit but the deletion, which stands alone (act-edits-delete.ts). */
type ChangeEdit = Exclude<ActEditInput, { kind: "act_delete" }>;
type NewElevator = NonNullable<Extract<ActEditInput, { kind: "unit_add" }>["newElevator"]>;
type StoredChange = StoredEdit & { edit: ChangeEdit };
const isChange = (stored: StoredEdit): stored is StoredChange => stored.edit.kind !== "act_delete";

/** The order that lets a later edit see an earlier one's result. */
const ORDER: readonly Exclude<ActEditKind, "act_delete">[] = [
  "building_type",
  "number",
  "stop_remove",
  "unit_remove",
  "unit_add",
  "fee",
  "stop_add",
];

/** What the act bills now, from the register and servicing as they are. */
async function liveState(tx: Tx, act: Act, people: EditPeople): Promise<ActState> {
  const ctx = editActor(people.requestId, people.approver);
  const { computed } = await computeMonth(tx, ctx, act.month, [act.contractId]);
  const own = computed.find((c) => c.key === actKey(act.contractId, act.buildingId));
  if (!own) throw new Conflict("statement_not_computed");
  const amounts = own.result.lines.flatMap((l) =>
    l.kind === "service_fee" ? [[l.sourceId, String(l.netBani)] as const] : [],
  );
  return actState(own.input, new Map(amounts));
}

const firstDay = (act: Act, state: ActState) =>
  `${state.quarterly ? quarterMonths(act.month)[0] : act.month}-01`;

/** The one other contract an added elevator leaves; two would need a person to look. */
async function otherContract(
  tx: Tx,
  ctx: SystemActor,
  act: Act,
  edit: Extract<ActEditInput, { kind: "unit_add" }>,
): Promise<ElevatorCoverage | undefined> {
  if (!edit.elevatorId) return undefined;
  const units = await elevatorCoverage(tx, ctx, {
    elevatorId: edit.elevatorId,
    from: edit.coverageFrom,
  });
  if (units.length > 1 || units.some((u) => u.contractId === act.contractId)) {
    throw new Conflict("coverage_overlap");
  }
  return units[0];
}

/**
 * The client's building at a new building's address: one made meanwhile, or by
 * an edit before this one, is used and never made twice.
 */
async function buildingAt(tx: Tx, ctx: SystemActor, act: Act, wanted: NewBuilding) {
  const all = await describeBuildings(tx, ctx, { clientId: act.clientId });
  const found = all.find((b) => sameAddress(b, wanted));
  if (found && found.type !== wanted.type) throw new Conflict("act_edit_building_exists");
  return found;
}

/**
 * True when an elevator added at this address gets an act of its own (ADR-115).
 * Refused when the address has one this month: the elevator belongs in that act.
 */
async function newAct(tx: Tx, act: Act, buildingId: string | undefined): Promise<boolean> {
  if (act.buildingId === null || act.buildingId === buildingId) return false;
  if (!buildingId) return true;
  const rows = await selectMonthStatements(tx, `${act.month}-01`, [act.contractId]);
  const there = rows.find((s) => s.buildingId === buildingId);
  if (there && (there.draft || there.issued)) throw new Conflict("act_edit_other_act");
  return true;
}

/** Told to the reader: the number is the contract's, so its acts at other addresses or months change too. */
async function otherActs(tx: Tx, act: Act): Promise<StoredEdit["old"]> {
  const key = { contractId: act.contractId, fromMonth: "2000-01-01" };
  const months = new Set((await selectAffectedStatements(tx, key)).map((s) => s.month));
  for (const month of months) {
    const rows = await selectMonthStatements(tx, `${month}-01`, [act.contractId]);
    if (rows.some((s) => s.id !== act.statementId && (s.draft || s.issued))) {
      return { otherActs: "yes" };
    }
  }
  return {};
}

const separate = (is: boolean): StoredEdit["old"] => (is ? { ownAct: "yes" } : {});

/** The month's other acts a building's type changes too, by contract number. */
async function otherActsOf(tx: Tx, ctx: SystemActor, act: Act, buildingId: string) {
  const key = { buildingId, fromMonth: `${act.month}-01` };
  const ids = (await selectAffectedStatements(tx, key))
    .filter((s) => s.month === act.month && s.contractId !== act.contractId)
    .map((s) => s.contractId);
  if (ids.length === 0) return "";
  return (await describeContracts(tx, ctx, { ids })).map((c) => c.number).join(", ");
}

/** Checks the edit against the act as it is and notes what it replaces; null when it changes nothing. */
async function describe(
  tx: Tx,
  ctx: SystemActor,
  act: Act,
  state: ActState,
  edit: ChangeEdit,
): Promise<StoredEdit | null> {
  const unit = (id: string) => {
    const found = state.units.find((u) => u.contractUnitId === id);
    if (!found) throw new Conflict("elevator_not_on_contract");
    return found;
  };
  const start = firstDay(act, state);
  const end = lastDayOfMonth(act.month);
  switch (edit.kind) {
    case "fee": {
      const u = unit(edit.contractUnitId);
      if (state.quarterly && edit.scope === "onward") throw new Conflict("quarterly_statement");
      const same =
        edit.scope === "onward"
          ? u.overrideBani === null && u.feeBani === edit.amountBani
          : u.overrideBani === edit.amountBani;
      if (same) return null;
      const old: StoredEdit["old"] = {
        feeBani: u.feeBani,
        overrideBani: u.overrideBani,
        ...(u.quarterBani === null ? {} : { quarterBani: u.quarterBani }),
      };
      return { edit, old, label: u.code, address: u.address };
    }
    case "number":
      if (state.number === edit.number) return null;
      return {
        edit,
        old: { number: state.number, ...(await otherActs(tx, act)) },
        label: state.number,
        address: null,
      };
    case "building_type": {
      const u = state.units.find((x) => x.buildingId === edit.buildingId);
      if (!u) throw new Conflict("act_edit_outdated");
      if (u.buildingType === edit.type) return null;
      const alsoOn = await otherActsOf(tx, ctx, act, edit.buildingId);
      const old = { type: u.buildingType, ...(alsoOn === "" ? {} : { alsoOn }) };
      return { edit, old, label: u.address, address: null };
    }
    case "stop_remove": {
      const stop = state.stops.find((s) => s.id === edit.idlePeriodId);
      if (!stop) throw new Conflict("act_edit_outdated");
      const u = state.units.find((x) => x.elevatorId === stop.elevatorId);
      const old = {
        from: stop.from,
        lastDay: stop.until === null ? null : addDays(stop.until, -1),
      };
      return { edit, old, label: u?.code ?? "", address: u?.address ?? null };
    }
    case "stop_add": {
      // Longer ones would quietly lower other acts; those days belong on the acts of their months.
      const earliest = `${addDays(start, -1).slice(0, 7)}-01`;
      if (edit.from < earliest || edit.lastDay > end || edit.lastDay < start)
        throw new Conflict("act_edit_dates");
      const [found] = await describeElevators(tx, ctx, { ids: [edit.elevatorId] });
      if (!found) throw new Conflict("elevator_not_on_contract");
      return { edit, old: {}, label: found.internalCode, address: found.address };
    }
    case "unit_remove": {
      const u = unit(edit.contractUnitId);
      if (edit.lastDay >= end || (u.coverageTo !== null && edit.lastDay >= u.coverageTo)) {
        throw new Conflict("act_edit_dates");
      }
      const old = { coverageFrom: u.coverageFrom, coverageTo: u.coverageTo };
      return { edit, old, label: u.code, address: u.address };
    }
    case "unit_add": {
      if (edit.coverageFrom > end) throw new Conflict("act_edit_dates");
      if (edit.newElevator) {
        const { buildingId, newBuilding, registrationNo } = edit.newElevator;
        if (newBuilding) {
          const there = await buildingAt(tx, ctx, act, newBuilding);
          const old = separate(await newAct(tx, act, there?.id));
          const address = `${newBuilding.addressLine}, ${newBuilding.locality}`;
          return { edit, old, label: registrationNo ?? "", address };
        }
        const [building] = await describeBuildings(tx, ctx, { ids: [buildingId!] });
        if (!building || building.clientId !== act.clientId) {
          throw new Conflict("act_edit_other_client");
        }
        const old = separate(await newAct(tx, act, building.id));
        const address = `${building.addressLine}, ${building.locality}`;
        return { edit, old, label: registrationNo ?? "", address };
      }
      const [found] = await describeElevators(tx, ctx, { ids: [edit.elevatorId!] });
      if (!found) throw new Conflict("elevator_not_on_contract");
      if (found.clientId !== act.clientId) throw new Conflict("act_edit_other_client");
      const other = await otherContract(tx, ctx, act, edit);
      const old: StoredEdit["old"] = {
        ...separate(await newAct(tx, act, found.buildingId)),
        ...(other
          ? { contractUnitId: other.contractUnitId, contractNumber: other.contractNumber }
          : {}),
      };
      return { edit, old, label: found.internalCode, address: found.address };
    }
  }
}

/** Names the edit a refusal is about, so the grid can point at it. */
async function forEdit<T>(edit: ActEditInput, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof DomainError)) throw error;
    const code = error instanceof ValidationFailed ? "act_edit_dates" : error.code;
    throw new Conflict(code, [{ path: edit.id, code }]);
  }
}

/**
 * The edits with what they replace, without those that change nothing, and the
 * act they were compared with (none is read for a deletion or an empty list).
 */
export async function describeEdits(
  tx: Tx,
  act: Act,
  edits: readonly ActEditInput[],
  people: EditPeople,
): Promise<{ edits: StoredEdit[]; state?: ActState }> {
  const deletion = deletionOf(edits);
  if (deletion) return { edits: [await describeDeletion(tx, act.statementId, deletion)] };
  if (edits.length === 0) return { edits: [] };
  const state = await liveState(tx, act, people);
  const ctx = editActor(people.requestId, people.approver);
  const stored: StoredEdit[] = [];
  for (const edit of edits.filter((e) => e.kind !== "act_delete")) {
    const described = await forEdit(edit, () => describe(tx, ctx, act, state, edit));
    if (described) stored.push(described);
  }
  return { edits: stored, state };
}

const sameOld = (a: StoredEdit["old"], b: StoredEdit["old"]) => {
  // Which other acts change along is only told to the reader.
  const told = new Set(["alsoOn", "otherActs"]);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter((k) => !told.has(k)));
  return [...keys].every((k) => (a[k] ?? null) === (b[k] ?? null));
};

interface Run {
  act: Act;
  state: ActState;
  people: EditPeople;
  setId: string;
  deps: RegisterDeps & { now: () => Date };
  /** Contracts whose act of the month changes with this one. */
  contracts: Set<string>;
  /** This act, and those that added elevators get at other addresses: `actKey`s. */
  acts: Set<string>;
  /** The elevators on the act so far. */
  elevators: Set<string>;
}

async function applyOne(tx: Tx, run: Run, { edit }: StoredChange): Promise<void> {
  const { act, people, deps, setId } = run;
  const ctx = editActor(people.requestId, people.approver);
  const reason = `act edit ${setId}`;
  switch (edit.kind) {
    case "building_type": {
      const { buildingId, type } = edit;
      await setBuildingType(tx, ctx, { buildingId, type, reason }, deps);
      const key = { buildingId, fromMonth: `${act.month}-01` };
      for (const s of await selectAffectedStatements(tx, key)) {
        if (s.month === act.month) run.contracts.add(s.contractId);
      }
      return;
    }
    case "number":
      return setContractNumber(tx, ctx, { contractId: act.contractId, number: edit.number }, deps);
    case "stop_remove":
      return rejectIdlePeriod(tx, ctx, { idlePeriodId: edit.idlePeriodId, reason }, deps);
    case "unit_remove": {
      const { contractUnitId, lastDay } = edit;
      const unit = run.state.units.find((u) => u.contractUnitId === contractUnitId)!;
      run.elevators.delete(unit.elevatorId);
      if (unit.coverageFrom > lastDay) {
        return cancelContractUnitEntry(tx, ctx, { contractUnitId, reason }, deps);
      }
      return endCoverage(tx, ctx, { contractUnitId, lastDay }, deps);
    }
    case "unit_add":
      return addUnit(tx, ctx, run, edit, reason);
    case "fee": {
      const { contractUnitId, amountBani } = edit;
      const monthStart = `${act.month}-01`;
      const at = deps.now();
      const key = { contractUnitId, monthStart };
      await removeFeeOverride(tx, key, { by: people.approver, at, reason });
      if (edit.scope === "onward") {
        const fee = { contractUnitId, fromMonth: act.month, monthlyFeeBani: amountBani, reason };
        return setMonthlyFee(tx, ctx, fee, deps);
      }
      return insertFeeOverride(tx, {
        id: newId(),
        contractId: act.contractId,
        contractUnitId,
        periodMonth: monthStart,
        amountBani: BigInt(amountBani),
        reason,
        createdBy: people.approver,
        createdAt: at,
      });
    }
    case "stop_add": {
      if (!run.elevators.has(edit.elevatorId)) throw new Conflict("elevator_not_on_contract");
      const { id } = await recordIdlePeriod(
        tx,
        editActor(people.requestId, people.proposer),
        {
          elevatorId: edit.elevatorId,
          from: edit.from,
          // Servicing keeps the first working day.
          until: addDays(edit.lastDay, 1),
          reason: edit.reason,
          affectsFee: true,
        },
        deps,
      );
      return confirmIdlePeriod(tx, ctx, { idlePeriodId: id }, deps);
    }
  }
}

async function newElevator(
  tx: Tx,
  ctx: SystemActor,
  act: Act,
  { buildingId, newBuilding, kind, registrationNo }: NewElevator,
  deps: Run["deps"],
): Promise<{ id: string; buildingId: string }> {
  const inBuilding =
    buildingId ??
    (await buildingAt(tx, ctx, act, newBuilding!))?.id ??
    (await createBuilding(tx, ctx, { clientId: act.clientId, ...newBuilding! }, deps)).id;
  const { id } = await createElevator(
    tx,
    ctx,
    { buildingId: inBuilding, kind, registrationNo },
    deps,
  );
  return { id, buildingId: inBuilding };
}

async function addUnit(
  tx: Tx,
  ctx: SystemActor,
  run: Run,
  edit: Extract<ActEditInput, { kind: "unit_add" }>,
  reason: string,
): Promise<void> {
  const { act, deps } = run;
  const { coverageFrom } = edit;
  const other = await otherContract(tx, ctx, act, edit);
  if (other) {
    run.contracts.add(other.contractId);
    const { contractUnitId } = other;
    if (other.coverage.from >= coverageFrom) {
      await cancelContractUnitEntry(tx, ctx, { contractUnitId, reason }, deps);
    } else {
      await endCoverage(tx, ctx, { contractUnitId, lastDay: addDays(coverageFrom, -1) }, deps);
    }
  }
  const { id: elevatorId, buildingId } = edit.newElevator
    ? await newElevator(tx, ctx, act, edit.newElevator, deps)
    : (await describeElevators(tx, ctx, { ids: [edit.elevatorId!] }))[0]!;
  if (act.buildingId !== null) run.acts.add(actKey(act.contractId, buildingId));
  run.elevators.add(elevatorId);
  const { contractId } = act;
  const { id } = await attachElevatorToContract(
    tx,
    ctx,
    { contractId, elevatorId, coverageFrom, coverageUntil: run.state.validUntil },
    deps,
  );
  await setMonthlyFee(
    tx,
    ctx,
    {
      contractUnitId: id,
      fromMonth: coverageFrom.slice(0, 7),
      monthlyFeeBani: edit.feeBani,
      reason,
    },
    deps,
  );
}

export interface ActTotals {
  netBani: bigint;
  totalBani: bigint;
}

/** The drafts of the act and of the acts it brought along; zero when nothing is left to bill. */
async function totals(tx: Tx, { act, acts }: Run): Promise<ActTotals> {
  const statementIds = (await selectMonthStatements(tx, `${act.month}-01`, [act.contractId]))
    .filter((s) => acts.has(actKey(s.contractId, s.buildingId)))
    .map((s) => s.id);
  const rows = await selectActRows(tx, { statementIds });
  return rows.reduce(
    (sum, { draft }) => ({
      netBani: sum.netBani + (draft?.netBani ?? 0n),
      totalBani: sum.totalBani + (draft?.totalBani ?? 0n),
    }),
    { netBani: 0n, totalBani: 0n },
  );
}

/** Applies stored edits and generates the act, and the acts they reach, again. */
export async function applyEdits(
  tx: Tx,
  input: {
    act: Act;
    edits: readonly StoredEdit[];
    people: EditPeople;
    setId: string;
    now: Date;
    /** The act as it is, when the caller has just read it. */
    state?: ActState;
  },
  options: { preview: boolean },
): Promise<ActTotals> {
  const { act, people, now, setId } = input;
  const ctx = editActor(people.requestId, people.approver);
  const deletion = deletionOf(input.edits.map((e) => e.edit));
  if (deletion) {
    const { old } = input.edits.find((e) => e.edit === deletion)!;
    return forEdit(deletion, () => deleteAct(tx, ctx, act, { edit: deletion, old }, now));
  }
  const state = input.state ?? (await liveState(tx, act, people));
  let number = 100_000;
  const run: Run = {
    act,
    state,
    people,
    setId,
    deps: {
      now: () => now,
      periodLock: { isLockedFrom },
      ...(options.preview ? { previewElevatorNo: () => --number } : {}),
    },
    contracts: new Set([act.contractId]),
    acts: new Set([actKey(act.contractId, act.buildingId)]),
    elevators: new Set(state.units.map((u) => u.elevatorId)),
  };
  const edits = input.edits
    .filter(isChange)
    .sort((a, b) => ORDER.indexOf(a.edit.kind) - ORDER.indexOf(b.edit.kind));
  // All compared with the act before the first change: one edit must not outdate the next.
  const left: StoredChange[] = [];
  for (const stored of edits) {
    await forEdit(stored.edit, async () => {
      const live = await describe(tx, ctx, act, state, stored.edit);
      // Another act's approval may already have changed the building they share.
      if (!live && (stored.edit.kind === "building_type" || stored.edit.kind === "number")) return;
      if (!live || !sameOld(live.old, stored.old)) throw new Conflict("act_edit_outdated");
      left.push(stored);
    });
  }
  for (const stored of left) await forEdit(stored.edit, () => applyOne(tx, run, stored));
  await regenerate(tx, ctx, run, now);
  return totals(tx, run);
}

/** Other acts are generated again only where they already exist: a deleted one stays deleted. */
async function regenerate(tx: Tx, ctx: SystemActor, run: Run, now: Date): Promise<void> {
  const { failed } = await generatePeriod(
    tx,
    ctx,
    { month: run.act.month, contractIds: [...run.contracts] },
    { now: () => now, scope: { acts: run.acts, siblings: true } },
  );
  if (failed.length > 0) throw new Conflict("statement_not_computed");
}

class RolledBack extends Error {
  constructor(readonly totals: ActTotals) {
    super("preview");
  }
}

/** What the act would come to: the real change in a savepoint that is always rolled back. */
export async function previewEdits(
  tx: Tx,
  input: Parameters<typeof applyEdits>[1],
): Promise<ActTotals> {
  try {
    await tx.transaction(async (inner) => {
      throw new RolledBack(await applyEdits(inner, input, { preview: true }));
    });
  } catch (error) {
    if (error instanceof RolledBack) return error.totals;
    throw error;
  }
  throw new Error("a preview is always rolled back");
}
