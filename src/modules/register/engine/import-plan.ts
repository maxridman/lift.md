import {
  type BuildingRow,
  type ClientRow,
  type ContractRow,
  type ElevatorRow,
  parseImportRow,
  type RowError,
  type SheetKey,
  SHEET_ORDER,
  type UnitRow,
} from "./import-template";
import { type Range } from "./periods";

/**
 * Plans a register import (M1 phase 10): for each row, create, update,
 * unchanged or error, given what the register holds now. Pure: the service
 * loads `Existing` in bulk and passes it in, for the dry run and again inside
 * the commit transaction. A row whose parent row has an error fails too, so
 * the commit never half-applies a client's tree. Changes the import can't
 * make safely (moving a building to another client, a contract's validity,
 * a unit's coverage) are errors that point to the app.
 */
export interface InputRow {
  sheet: SheetKey;
  rowNo: number;
  raw: Record<string, string>;
}

export interface Existing {
  clients: Map<string, { id: string; archived: boolean } & Omit<ClientRow, "externalRef">>;
  /** The code areas a building may name (ADR-094); absent, any two letters pass the plan. */
  codeAreas?: ReadonlySet<string>;
  /** Every client holding one of the file's IDNOs, by IDNO. */
  idnos: Map<string, { id: string }>;
  buildings: Map<
    string,
    { id: string; clientId: string; archived: boolean; pinned: boolean } & Omit<
      BuildingRow,
      "externalRef" | "clientRef" | "pin"
    >
  >;
  elevators: Map<
    string,
    { id: string; buildingId: string; status: string; archived: boolean } & Omit<
      ElevatorRow,
      "externalRef" | "buildingRef"
    >
  >;
  contracts: Map<
    string,
    {
      id: string;
      clientId: string;
      kind: string;
      status: string;
      signedOn: string;
      validFrom: string;
      validUntil: string | null;
      paymentTermsDays: number;
      idleFeePolicy: string;
      idleFeeParams: unknown;
    }
  >;
  /** Live units of the file's existing elevators, in any contract. */
  units: {
    id: string;
    contractId: string;
    elevatorId: string;
    from: string;
    until: string | null;
  }[];
  fees: Map<string, { range: Range; monthlyFeeBani: bigint }[]>;
}

export type Outcome = "create" | "update" | "unchanged" | "error";

type Op<V> = { op: "create"; value: V } | { op: "update"; id: string; value: V; changed: string[] };

export type Action =
  | ({ sheet: "clients" } & Op<ClientRow>)
  | ({ sheet: "buildings" } & Op<BuildingRow>)
  | ({ sheet: "elevators" } & Op<ElevatorRow> & { status?: string })
  | ({ sheet: "contracts" } & Op<ContractRow> & {
        keepPolicy?: { policy: string; params: unknown };
      })
  | ({ sheet: "units" } & (
      | { op: "create"; value: UnitRow }
      | { op: "update"; id: string; value: UnitRow; changed: string[] }
    ));

export interface PlannedRow extends InputRow {
  key: string | null;
  outcome: Outcome;
  errors: RowError[];
  /** The existing entity the row matched, if any. */
  entityId: string | null;
  action: Action | null;
}

const KEY_COLUMN: Record<SheetKey, string> = {
  clients: "external_ref",
  buildings: "external_ref",
  elevators: "external_ref",
  contracts: "number",
  units: "elevator_ref",
};

/** A parent as the plan sees it: in the file (with its row's fate) or in the register. */
type Parent = { ok: true; id: string | null } | { ok: false };

/** Email is citext in the register: compared without case, like the database does. */
const same = (field: string, a: unknown, b: unknown) =>
  field === "email" && typeof a === "string" && typeof b === "string"
    ? a.toLowerCase() === b.toLowerCase()
    : a === b;

function changedFields<T extends object>(want: T, have: object, fields: readonly (keyof T)[]) {
  const h = have as Record<string, unknown>;
  return fields
    .filter((f) => !same(String(f), want[f] ?? null, h[f as string] ?? null))
    .map(String);
}

const CLIENT_FIELDS = [
  "legalName",
  "shortName",
  "legalForm",
  "idno",
  "vatPayerCode",
  "legalAddress",
  "email",
  "phone",
  "documentLocale",
  "notes",
] as const;
const BUILDING_FIELDS = ["type", "name", "addressLine", "locality", "district"] as const;
const ELEVATOR_FIELDS = [
  "kind",
  "entrance",
  "registrationNo",
  "manufacturer",
  "model",
  "serialNo",
  "capacityKg",
  "stops",
  "commissionedOn",
] as const;

export function planImport(rows: readonly InputRow[], existing: Existing): PlannedRow[] {
  const planned: (PlannedRow & { parsed: unknown })[] = rows.map((row) => {
    const parsed = parseImportRow(row.sheet, row.raw);
    return {
      ...row,
      key: parsed.key,
      outcome: parsed.errors.length ? "error" : "unchanged",
      errors: parsed.errors,
      entityId: null,
      action: null,
      parsed: parsed.value,
    };
  });

  // Duplicate keys inside one sheet: every later row is an error.
  const seen = new Map<string, number>();
  for (const row of planned) {
    if (!row.key) continue;
    const id = `${row.sheet}|${row.key}`;
    if (seen.has(id)) fail(row, KEY_COLUMN[row.sheet], "duplicate_key");
    else seen.set(id, row.rowNo);
  }

  const bySheet = (sheet: SheetKey) => planned.filter((r) => r.sheet === sheet);
  const parents = {
    clients: new Map<string, Parent>(),
    buildings: new Map<string, Parent>(),
    elevators: new Map<string, Parent>(),
    contracts: new Map<string, Parent & { validFrom?: string; validUntil?: string | null }>(),
  };
  const resolve = (
    sheet: keyof typeof parents,
    ref: string,
    fromRegister: { id: string; archived?: boolean } | undefined,
  ): Parent | "unknown" | "archived" => {
    const inFile = parents[sheet].get(ref);
    if (inFile) return inFile;
    if (!fromRegister) return "unknown";
    if (fromRegister.archived) return "archived";
    return { ok: true, id: fromRegister.id };
  };
  const parentOk = (
    row: PlannedRow,
    field: string,
    found: Parent | "unknown" | "archived",
  ): found is { ok: true; id: string | null } => {
    if (found === "unknown") fail(row, field, "unknown_ref");
    else if (found === "archived") fail(row, field, "archived");
    else if (!found.ok) fail(row, field, "parent_row_invalid");
    else return true;
    return false;
  };

  // ---------- clients ----------
  const fileIdnos = new Map<string, string>();
  for (const row of bySheet("clients")) {
    const value = row.parsed as ClientRow | null;
    if (value && row.outcome !== "error") {
      const have = existing.clients.get(value.externalRef);
      if (value.idno) {
        const holder = existing.idnos.get(value.idno);
        const other = fileIdnos.get(value.idno);
        if ((holder && holder.id !== have?.id) || (other && other !== value.externalRef)) {
          fail(row, "idno", "idno_taken");
        } else fileIdnos.set(value.idno, value.externalRef);
      }
      // fail() above may have changed the outcome.
      if ((row.outcome as Outcome) !== "error") {
        if (have?.archived) fail(row, "external_ref", "archived");
        else if (have) {
          row.entityId = have.id;
          const changed = changedFields(value, have, CLIENT_FIELDS);
          if (changed.length) {
            row.outcome = "update";
            row.action = { sheet: "clients", op: "update", id: have.id, value, changed };
          }
        } else {
          row.outcome = "create";
          row.action = { sheet: "clients", op: "create", value };
        }
      }
    }
    if (row.key && !parents.clients.has(row.key)) {
      parents.clients.set(
        row.key,
        row.outcome === "error" ? { ok: false } : { ok: true, id: row.entityId },
      );
    }
  }

  // ---------- buildings ----------
  for (const row of bySheet("buildings")) {
    const value = row.parsed as BuildingRow | null;
    if (value && row.outcome !== "error") {
      const client = resolve("clients", value.clientRef, existing.clients.get(value.clientRef));
      const have = existing.buildings.get(value.externalRef);
      if (value.codeArea && existing.codeAreas && !existing.codeAreas.has(value.codeArea)) {
        fail(row, "code_area", "unknown_code_area");
      } else if (parentOk(row, "client_ref", client)) {
        if (have?.archived) fail(row, "external_ref", "archived");
        else if (have) {
          row.entityId = have.id;
          if (client.id !== have.clientId) fail(row, "client_ref", "change_in_app");
          else {
            const changed = changedFields(value, have, BUILDING_FIELDS);
            // An empty Code Area column keeps the building's area.
            if (value.codeArea !== undefined && value.codeArea !== have.codeArea) {
              changed.push("codeArea");
            }
            // A pin from the file only fills a building that has none (ADR-071).
            if (value.pin && !have.pinned) changed.push("pin");
            if (changed.length) {
              row.outcome = "update";
              row.action = { sheet: "buildings", op: "update", id: have.id, value, changed };
            }
          }
        } else {
          row.outcome = "create";
          row.action = { sheet: "buildings", op: "create", value };
        }
      }
    }
    if (row.key && !parents.buildings.has(row.key)) {
      parents.buildings.set(
        row.key,
        row.outcome === "error" ? { ok: false } : { ok: true, id: row.entityId },
      );
    }
  }

  // ---------- elevators ----------
  for (const row of bySheet("elevators")) {
    const value = row.parsed as ElevatorRow | null;
    if (value && row.outcome !== "error") {
      const parent = resolve(
        "buildings",
        value.buildingRef,
        existing.buildings.get(value.buildingRef),
      );
      const have = existing.elevators.get(value.externalRef);
      if (parentOk(row, "building_ref", parent)) {
        if (have?.archived) fail(row, "external_ref", "archived");
        else if (have) {
          row.entityId = have.id;
          if (parent.id !== have.buildingId) fail(row, "building_ref", "change_in_app");
          else {
            const changed = changedFields(value, have, ELEVATOR_FIELDS);
            if (changed.length) {
              row.outcome = "update";
              row.action = {
                sheet: "elevators",
                op: "update",
                id: have.id,
                value,
                changed,
                status: have.status,
              };
            }
          }
        } else {
          row.outcome = "create";
          row.action = { sheet: "elevators", op: "create", value };
        }
      }
    }
    if (row.key && !parents.elevators.has(row.key)) {
      parents.elevators.set(
        row.key,
        row.outcome === "error" ? { ok: false } : { ok: true, id: row.entityId },
      );
    }
  }

  // ---------- contracts ----------
  for (const row of bySheet("contracts")) {
    const value = row.parsed as ContractRow | null;
    let validity: { validFrom: string; validUntil: string | null } | undefined;
    if (value && row.outcome !== "error") {
      const client = resolve("clients", value.clientRef, existing.clients.get(value.clientRef));
      const have = existing.contracts.get(value.number);
      if (parentOk(row, "client_ref", client)) {
        validity = value;
        if (have) {
          row.entityId = have.id;
          if (client.id !== have.clientId) fail(row, "client_ref", "change_in_app");
          else if (have.kind !== value.kind) fail(row, "kind", "change_in_app");
          else if (have.validFrom !== value.validFrom) fail(row, "valid_from", "change_in_app");
          else if (have.validUntil !== value.validUntil) fail(row, "valid_until", "change_in_app");
          else {
            const want = { ...value, idleFeePolicy: value.idleFeePolicy ?? have.idleFeePolicy };
            const changed = changedFields(want, have, [
              "signedOn",
              "paymentTermsDays",
              "idleFeePolicy",
            ]);
            const hasParams = !["pro_rata_calendar_days", "no_adjustment"].includes(
              have.idleFeePolicy,
            );
            if (value.idleFeePolicy !== null && hasParams && changed.includes("idleFeePolicy")) {
              // Its per-day amount or threshold would be lost: set the policy in the app.
              fail(row, "idle_fee_policy", "change_in_app");
            } else if (changed.length && have.status === "terminated") {
              fail(row, "number", "contract_terminated");
            } else if (changed.length) {
              row.outcome = "update";
              row.action = {
                sheet: "contracts",
                op: "update",
                id: have.id,
                value,
                changed,
                ...(value.idleFeePolicy === null
                  ? { keepPolicy: { policy: have.idleFeePolicy, params: have.idleFeeParams } }
                  : {}),
              };
            }
          }
        } else {
          row.outcome = "create";
          row.action = { sheet: "contracts", op: "create", value };
        }
      }
    }
    if (row.key && !parents.contracts.has(row.key)) {
      parents.contracts.set(
        row.key,
        row.outcome === "error" || !validity
          ? { ok: false }
          : { ok: true, id: row.entityId, ...validity },
      );
    }
  }

  // ---------- units ----------
  const claimed: { elevatorRef: string; from: string; until: string | null }[] = [];
  const overlaps = (a: { from: string; until: string | null }, b: typeof a) =>
    (a.until === null || b.from <= a.until) && (b.until === null || a.from <= b.until);
  for (const row of bySheet("units")) {
    const value = row.parsed as UnitRow | null;
    if (!value || row.outcome === "error") continue;
    const haveContract = existing.contracts.get(value.contractNumber);
    const contract =
      parents.contracts.get(value.contractNumber) ??
      (haveContract
        ? haveContract.status === "terminated"
          ? "archived"
          : {
              ok: true as const,
              id: haveContract.id,
              validFrom: haveContract.validFrom,
              validUntil: haveContract.validUntil,
            }
        : "unknown");
    const elevator = resolve(
      "elevators",
      value.elevatorRef,
      existing.elevators.get(value.elevatorRef),
    );
    if (!parentOk(row, "contract_number", contract)) continue;
    if (!parentOk(row, "elevator_ref", elevator)) continue;
    const terms = contract as { validFrom?: string; validUntil?: string | null };
    const span = { from: value.coverageFrom, until: value.coverageUntil };
    if (terms.validFrom && span.from < terms.validFrom) {
      fail(row, "coverage_from", "outside_contract");
      continue;
    }
    if (
      terms.validUntil !== undefined &&
      terms.validUntil !== null &&
      (span.until === null || span.until > terms.validUntil)
    ) {
      fail(row, "coverage_until", "outside_contract");
      continue;
    }
    const feeStart = `${value.feeFromMonth}-01`;
    if (
      value.monthlyFeeBani !== null &&
      (feeStart < `${span.from.slice(0, 7)}-01` || (span.until !== null && feeStart > span.until))
    ) {
      fail(row, "fee_from_month", "outside_coverage");
      continue;
    }
    if (claimed.some((c) => c.elevatorRef === value.elevatorRef && overlaps(c, span))) {
      fail(row, "coverage_from", "coverage_overlap");
      continue;
    }
    const live = elevator.id ? existing.units.filter((u) => u.elevatorId === elevator.id) : [];
    const mine = contract.id ? live.filter((u) => u.contractId === contract.id) : [];
    const same = mine.find((u) => overlaps(u, span)) ?? mine[0];
    const others = live.filter((u) => u !== same);
    if (others.some((u) => overlaps(u, span))) {
      fail(row, "coverage_from", "coverage_overlap");
      continue;
    }
    claimed.push({ elevatorRef: value.elevatorRef, ...span });
    if (same) {
      row.entityId = same.id;
      if (same.from !== span.from) {
        fail(row, "coverage_from", "change_in_app");
        continue;
      }
      if (same.until !== span.until) {
        fail(row, "coverage_until", "change_in_app");
        continue;
      }
      if (value.monthlyFeeBani !== null) {
        const fee = (existing.fees.get(same.id) ?? []).find(
          (f) => f.range.from <= feeStart && (f.range.to === null || f.range.to > feeStart),
        );
        if (fee?.monthlyFeeBani !== value.monthlyFeeBani) {
          row.outcome = "update";
          row.action = {
            sheet: "units",
            op: "update",
            id: same.id,
            value,
            changed: ["monthlyFee"],
          };
        }
      }
    } else {
      row.outcome = "create";
      row.action = { sheet: "units", op: "create", value };
    }
  }
  return planned.map(({ parsed, ...row }) => {
    void parsed;
    return row;
  });
}

function fail(row: PlannedRow, field: string, code: string) {
  row.outcome = "error";
  row.action = null;
  if (!row.errors.some((e) => e.field === field && e.code === code))
    row.errors.push({ field, code });
}

export function summarize(rows: readonly PlannedRow[]) {
  const summary = Object.fromEntries(
    SHEET_ORDER.map((s) => [s, { create: 0, update: 0, unchanged: 0, error: 0 }]),
  ) as Record<SheetKey, Record<Outcome, number>>;
  for (const row of rows) summary[row.sheet][row.outcome] += 1;
  return summary;
}
