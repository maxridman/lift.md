import { and, asc, eq, inArray, isNull, ne, type SQL, sql } from "drizzle-orm";

import { type DbExecutor, likeEscape } from "@/platform/db/transaction";

import {
  AGREEMENT_KIND,
  type AgreementType,
  EQUIPMENT_GROUPS,
  type EquipmentType,
} from "../agreements";
import { MIN_SERIAL } from "../engine/serial";
import { codeSortKey, liftCodeIn } from "../engine/elevator-code";
import { FOLD_FROM, FOLD_TO } from "../engine/match-words";
import {
  building,
  client,
  clientBankAccount,
  clientContact,
  contract,
  contractQuarterly,
  contractUnit,
  elevator,
  feeVersion,
} from "./schema";

/**
 * Data access for the register (service/*.ts). Register tables only; no
 * other module's schema is read here. Rows are archived, never deleted.
 */
export type ClientRow = typeof client.$inferSelect;
export type BuildingRow = typeof building.$inferSelect;
export type ElevatorRow = typeof elevator.$inferSelect;
export type ContractRow = typeof contract.$inferSelect;
export type ContractUnitRow = typeof contractUnit.$inferSelect;
export type FeeRow = typeof feeVersion.$inferSelect;

// ---------- clients ----------

export async function insertClient(db: DbExecutor, row: typeof client.$inferInsert) {
  await db.insert(client).values(row);
}

export async function selectClient(db: DbExecutor, id: string, lock = false) {
  const query = db.select().from(client).where(eq(client.id, id)).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function updateClientRow(
  db: DbExecutor,
  id: string,
  set: Partial<typeof client.$inferInsert>,
) {
  await db.update(client).set(set).where(eq(client.id, id));
}

/** Clients (archived too) with one of these IDNOs: the duplicate warning of the client form. */
export async function selectClientsByIdno(db: DbExecutor, idnos: readonly string[]) {
  if (idnos.length === 0) return [];
  return db
    .select({ id: client.id, legalName: client.legalName, idno: client.idno })
    .from(client)
    .where(inArray(client.idno, [...idnos]));
}

/** Current (not archived) clients that have an IDNO: the client watch. */
export async function selectClientsWithIdno(db: DbExecutor) {
  return db
    .select({ id: client.id, legalName: client.legalName, idno: client.idno })
    .from(client)
    .where(and(isNull(client.archivedAt), sql`${client.idno} IS NOT NULL`))
    .orderBy(asc(client.legalName));
}

export async function countActiveContracts(db: DbExecutor, clientId: string): Promise<number> {
  const rows = await db
    .select({ id: contract.id })
    .from(contract)
    .where(and(eq(contract.clientId, clientId), ne(contract.status, "terminated")));
  return rows.length;
}

export interface ClientListRow {
  id: string;
  legalName: string;
  shortName: string | null;
  idno: string | null;
  archived: boolean;
  buildingCount: number;
  elevatorCount: number;
  /** Kinds of the client's contracts that are not terminated (servicing, installation, supply), sorted. */
  agreementKinds: string[];
  /** A servicing contract that is not terminated has no live file (ADR-101, orange marker). */
  contractFileMissing: boolean;
  /** A servicing contract is still a draft: not in the acts, never billed (ADR-101). */
  draftContract: boolean;
}

/** The orange paperwork markers a register list can filter on (ADR-101). */
export type PaperworkFilter = "no_file" | "not_in_acts";

const LIVE_FILE = (contractRef: SQL) =>
  sql`EXISTS (SELECT 1 FROM register.contract_file cf WHERE cf.contract_id = ${contractRef} AND cf.removed_at IS NULL)`;

export async function selectClientPage(
  db: DbExecutor,
  options: {
    q: string;
    archived: boolean;
    agreement?: AgreementType;
    paperwork?: PaperworkFilter;
    after: { name: string; id: string } | null;
    limit: number;
  },
): Promise<ClientListRow[]> {
  const q = options.q;
  const search =
    q === ""
      ? sql`true`
      : /^[0-9]{4,13}$/.test(q)
        ? q.length === 13
          ? sql`c.idno = ${q}`
          : sql`c.idno LIKE ${likeEscape(q) + "%"}`
        : sql`(c.legal_name ILIKE ${"%" + likeEscape(q) + "%"} OR c.short_name ILIKE ${"%" + likeEscape(q) + "%"})`;
  const after = options.after
    ? sql`(c.legal_name, c.id) > (${options.after.name}, ${options.after.id})`
    : sql`true`;
  const result = await db.execute<{
    id: string;
    legal_name: string;
    short_name: string | null;
    idno: string | null;
    archived: boolean;
    building_count: number;
    elevator_count: number;
    agreement_kinds: string[];
    no_file: boolean;
    draft: boolean;
  }>(sql`
    SELECT c.id, c.legal_name, c.short_name, c.idno, c.archived_at IS NOT NULL AS archived,
           pw.no_file, pw.draft,
           (SELECT count(*)::int FROM register.building b WHERE b.client_id = c.id AND b.archived_at IS NULL) AS building_count,
           (SELECT count(*)::int FROM register.elevator e JOIN register.building b ON b.id = e.building_id
             WHERE b.client_id = c.id AND e.archived_at IS NULL) AS elevator_count,
           ak.kinds AS agreement_kinds
      FROM register.client c
      CROSS JOIN LATERAL (
        SELECT coalesce(array_agg(DISTINCT k.kind ORDER BY k.kind), '{}') AS kinds
          FROM register.contract k WHERE k.client_id = c.id AND k.status <> 'terminated') ak
      CROSS JOIN LATERAL (
        SELECT coalesce(bool_or(NOT ${LIVE_FILE(sql`s.id`)}), false) AS no_file,
               coalesce(bool_or(s.status = 'draft'), false) AS draft
          FROM register.contract s
         WHERE s.client_id = c.id AND s.kind = 'servicing' AND s.status <> 'terminated') pw
     WHERE (c.archived_at IS NOT NULL) = ${options.archived} AND ${search} AND ${after}
       AND ${options.agreement ? sql`${AGREEMENT_KIND[options.agreement]} = ANY(ak.kinds)` : sql`true`}
       AND ${options.paperwork === "no_file" ? sql`pw.no_file` : options.paperwork === "not_in_acts" ? sql`pw.draft` : sql`true`}
     ORDER BY c.legal_name, c.id
     LIMIT ${options.limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    legalName: r.legal_name,
    shortName: r.short_name,
    idno: r.idno,
    archived: r.archived,
    buildingCount: r.building_count,
    elevatorCount: r.elevator_count,
    agreementKinds: r.agreement_kinds,
    contractFileMissing: r.no_file,
    draftContract: r.draft,
  }));
}

// ---------- bank accounts and contacts ----------

export async function insertBankAccount(
  db: DbExecutor,
  row: typeof clientBankAccount.$inferInsert,
) {
  await db.insert(clientBankAccount).values(row);
}

export async function selectBankAccount(db: DbExecutor, id: string, lock = true) {
  const query = db.select().from(clientBankAccount).where(eq(clientBankAccount.id, id)).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function selectBankAccounts(db: DbExecutor, clientId: string) {
  return db
    .select()
    .from(clientBankAccount)
    .where(and(eq(clientBankAccount.clientId, clientId), isNull(clientBankAccount.archivedAt)))
    .orderBy(asc(clientBankAccount.iban));
}

export async function clearPrimary(db: DbExecutor, clientId: string) {
  await db
    .update(clientBankAccount)
    .set({ isPrimary: false })
    .where(and(eq(clientBankAccount.clientId, clientId), eq(clientBankAccount.isPrimary, true)));
}

export async function updateBankAccountRow(
  db: DbExecutor,
  id: string,
  set: Partial<typeof clientBankAccount.$inferInsert>,
) {
  await db.update(clientBankAccount).set(set).where(eq(clientBankAccount.id, id));
}

export async function insertContact(db: DbExecutor, row: typeof clientContact.$inferInsert) {
  await db.insert(clientContact).values(row);
}

export async function selectContact(db: DbExecutor, id: string) {
  const [row] = await db
    .select()
    .from(clientContact)
    .where(eq(clientContact.id, id))
    .limit(1)
    .for("update");
  return row;
}

export async function selectContacts(db: DbExecutor, clientId: string) {
  return db
    .select()
    .from(clientContact)
    .where(and(eq(clientContact.clientId, clientId), isNull(clientContact.archivedAt)))
    .orderBy(asc(clientContact.fullName), asc(clientContact.id));
}

export async function updateContactRow(
  db: DbExecutor,
  id: string,
  set: Partial<typeof clientContact.$inferInsert>,
) {
  await db.update(clientContact).set(set).where(eq(clientContact.id, id));
}

// ---------- buildings and elevators ----------

export async function insertBuilding(db: DbExecutor, row: typeof building.$inferInsert) {
  await db.insert(building).values(row);
}

export async function selectBuilding(db: DbExecutor, id: string, lock = false) {
  const query = db.select().from(building).where(eq(building.id, id)).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function updateBuildingRow(
  db: DbExecutor,
  id: string,
  set: Partial<typeof building.$inferInsert>,
) {
  await db.update(building).set(set).where(eq(building.id, id));
}

export async function selectClientBuildings(db: DbExecutor, clientId: string) {
  const result = await db.execute<{
    id: string;
    type: "residential" | "commercial";
    name: string | null;
    address_line: string;
    locality: string;
    district: string | null;
    elevator_count: number;
  }>(sql`
    SELECT b.id, b.type, b.name, b.address_line, b.locality, b.district,
           (SELECT count(*)::int FROM register.elevator e WHERE e.building_id = b.id AND e.archived_at IS NULL) AS elevator_count
      FROM register.building b
     WHERE b.client_id = ${clientId} AND b.archived_at IS NULL
     ORDER BY b.locality, b.address_line, b.id`);
  return result.rows.map((r) => ({
    id: r.id,
    type: r.type,
    name: r.name,
    addressLine: r.address_line,
    locality: r.locality,
    district: r.district,
    elevatorCount: r.elevator_count,
  }));
}

/** The next company-wide elevator number (ADR-102), from 10001, never reused. */
export async function takeElevatorNo(db: DbExecutor): Promise<number> {
  const result = await db.execute<{ no: string }>(
    sql`SELECT nextval('register.elevator_no_seq') AS no`,
  );
  return Number(result.rows[0]!.no);
}

export async function insertElevator(db: DbExecutor, row: typeof elevator.$inferInsert) {
  await db.insert(elevator).values(row);
}

export async function selectElevator(db: DbExecutor, id: string, lock = false) {
  const query = db.select().from(elevator).where(eq(elevator.id, id)).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function updateElevatorRow(
  db: DbExecutor,
  id: string,
  set: Partial<typeof elevator.$inferInsert>,
) {
  await db.update(elevator).set(set).where(eq(elevator.id, id));
}

export interface ElevatorListRow {
  id: string;
  internalCode: string;
  serialNo: string | null;
  dispatcherLink: boolean | null;
  dispatcherLinkType: "gsm" | "phone_cable" | null;
  ups: boolean | null;
  kind: string;
  status: string;
  entrance: string | null;
  buildingId: string;
  addressLine: string;
  locality: string;
  buildingType: "residential" | "commercial";
  clientId: string;
  clientName: string;
  contractUnitId: string | null;
  contractId: string | null;
  contractNumber: string | null;
  monthlyFeeBani: bigint | null;
  /**
   * Agreement kinds of the lift, sorted: `servicing` when a servicing contract
   * covers it on `day`; `installation` or `supply` when its client has such a
   * contract that is not terminated (those never cover single lifts).
   */
  agreementKinds: string[];
  /** Its servicing contract in force has no live file (ADR-101, orange marker). */
  contractFileMissing: boolean;
  /** Its contract in force is a draft: not in the acts, never billed (ADR-101). */
  draftContract: boolean;
}

/** Elevators by their link to the dispatcher (ADR-118): any link, one type, none, or not known. */
export type DispatcherFilter = "gsm" | "phone_cable" | "yes" | "no" | "unknown";

function dispatcherIs(filter: DispatcherFilter | undefined): SQL {
  if (!filter) return sql`true`;
  if (filter === "unknown") return sql`e.dispatcher_link IS NULL`;
  if (filter === "yes" || filter === "no") return sql`e.dispatcher_link = ${filter === "yes"}`;
  return sql`e.dispatcher_link_type = ${filter}`;
}

/** Lifts in use with a UPS, and the day it was marked. */
export async function selectUpsElevators(db: DbExecutor, elevatorId?: string) {
  const { rows } = await db.execute<{ id: string; ups_since: string }>(sql`
    SELECT id, ups_since::text AS ups_since FROM register.elevator
     WHERE ups AND status = 'active' AND archived_at IS NULL
       AND ${elevatorId ? sql`id = ${elevatorId}::uuid` : sql`true`}
     ORDER BY code_sort`);
  return rows.map((r) => ({ id: r.id, upsSince: r.ups_since }));
}

/** Elevators with their building, client and the contract and fee in force on `day` (the maintenance contract first). */
export async function selectElevatorPage(
  db: DbExecutor,
  options: {
    q: string;
    clientId?: string;
    buildingId?: string;
    status?: "active" | "decommissioned";
    elevatorId?: string;
    agreement?: AgreementType;
    equipment?: EquipmentType;
    paperwork?: PaperworkFilter;
    dispatcher?: DispatcherFilter;
    ups?: "yes" | "no" | "unknown";
    ids?: readonly string[];
    day: string;
    after: { code: string; id: string } | null;
    limit: number;
  },
): Promise<ElevatorListRow[]> {
  const q = likeEscape(options.q);
  const result = await db.execute<{
    id: string;
    internal_code: string;
    serial_no: string | null;
    dispatcher_link: boolean | null;
    dispatcher_link_type: string | null;
    ups: boolean | null;
    kind: string;
    status: string;
    entrance: string | null;
    building_id: string;
    address_line: string;
    locality: string;
    building_type: "residential" | "commercial";
    client_id: string;
    client_name: string;
    contract_unit_id: string | null;
    contract_id: string | null;
    contract_number: string | null;
    monthly_fee_bani: string | null;
    agreement_kinds: string[];
    no_file: boolean;
    draft: boolean;
  }>(sql`
    SELECT e.id, e.internal_code, e.serial_no, e.dispatcher_link, e.dispatcher_link_type, e.ups, e.kind, e.status, e.entrance, b.id AS building_id,
           b.address_line, b.locality, b.type AS building_type, c.id AS client_id, c.legal_name AS client_name,
           u.id AS contract_unit_id, k.id AS contract_id, k.number AS contract_number,
           f.monthly_fee_bani::text AS monthly_fee_bani, ak.kinds AS agreement_kinds,
           coalesce(k.kind = 'servicing' AND NOT ${LIVE_FILE(sql`k.id`)}, false) AS no_file,
           coalesce(k.status = 'draft', false) AS draft
      FROM register.elevator e
      JOIN register.building b ON b.id = e.building_id
      JOIN register.client c ON c.id = b.client_id
      LEFT JOIN LATERAL (
        SELECT u1.id, u1.contract_id
          FROM register.contract_unit u1
          JOIN register.contract k1 ON k1.id = u1.contract_id
         WHERE u1.elevator_id = e.id AND u1.cancelled_at IS NULL AND u1.coverage @> ${options.day}::date
           AND k1.status <> 'terminated'
         ORDER BY (k1.kind = 'servicing') DESC, lower(u1.coverage) DESC, u1.id
         LIMIT 1) u ON true
      LEFT JOIN register.contract k ON k.id = u.contract_id
      LEFT JOIN register.fee_version f ON f.contract_unit_id = u.id AND f.effective @> ${options.day}::date
      -- Maintenance: a servicing contract covers the lift today. Installation and supply
      -- contracts never cover lifts (0038), so they count for every lift of their client.
      CROSS JOIN LATERAL (
        SELECT coalesce(array_agg(DISTINCT x.kind ORDER BY x.kind), '{}') AS kinds
          FROM (SELECT k2.kind
                  FROM register.contract_unit u2
                  JOIN register.contract k2 ON k2.id = u2.contract_id
                 WHERE u2.elevator_id = e.id AND u2.cancelled_at IS NULL AND k2.status <> 'terminated'
                   AND u2.coverage @> ${options.day}::date
                UNION
                SELECT k3.kind
                  FROM register.contract k3
                 WHERE k3.client_id = c.id AND k3.kind <> 'servicing' AND k3.status <> 'terminated') x) ak
     WHERE e.archived_at IS NULL
       AND ${
         options.paperwork === "no_file"
           ? sql`k.kind = 'servicing' AND NOT ${LIVE_FILE(sql`k.id`)}`
           : options.paperwork === "not_in_acts"
             ? sql`k.status = 'draft'`
             : sql`true`
       }
       AND ${dispatcherIs(options.dispatcher)}
       AND ${options.ups ? (options.ups === "unknown" ? sql`e.ups IS NULL` : sql`e.ups = ${options.ups === "yes"}`) : sql`true`}
       AND ${options.ids ? sql`e.id = ANY(${sql.param([...options.ids])}::uuid[])` : sql`true`}
       AND ${options.agreement ? sql`${AGREEMENT_KIND[options.agreement]} = ANY(ak.kinds)` : sql`true`}
       AND ${
         options.equipment
           ? sql`e.kind::text IN (${sql.join(
               EQUIPMENT_GROUPS[options.equipment].map((k) => sql`${k}`),
               sql`, `,
             )})`
           : sql`true`
       }
       AND ${options.clientId ? sql`c.id = ${options.clientId}` : sql`true`}
       AND ${options.buildingId ? sql`b.id = ${options.buildingId}` : sql`true`}
       AND ${options.elevatorId ? sql`e.id = ${options.elevatorId}` : sql`true`}
       AND ${options.status ? sql`e.status = ${options.status}` : sql`true`}
       AND ${
         options.q === ""
           ? sql`true`
           : sql`(e.internal_code ILIKE ${"%" + q + "%"} OR e.internal_code = ${liftCodeIn(options.q) ?? ""}
                  OR b.address_line ILIKE ${"%" + q + "%"}
                  OR c.legal_name ILIKE ${"%" + q + "%"} OR e.serial_no ILIKE ${"%" + q + "%"})`
       }
       AND ${options.after ? sql`(e.code_sort, e.id) > (${codeSortKey(options.after.code)}, ${options.after.id})` : sql`true`}
     ORDER BY e.code_sort, e.id
     LIMIT ${options.limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    internalCode: r.internal_code,
    serialNo: r.serial_no,
    dispatcherLink: r.dispatcher_link,
    dispatcherLinkType: r.dispatcher_link_type as ElevatorListRow["dispatcherLinkType"],
    ups: r.ups,
    kind: r.kind,
    status: r.status,
    entrance: r.entrance,
    buildingId: r.building_id,
    addressLine: r.address_line,
    locality: r.locality,
    buildingType: r.building_type,
    clientId: r.client_id,
    clientName: r.client_name,
    contractUnitId: r.contract_unit_id,
    contractId: r.contract_id,
    contractNumber: r.contract_number,
    monthlyFeeBani: r.monthly_fee_bani === null ? null : BigInt(r.monthly_fee_bani),
    agreementKinds: r.agreement_kinds,
    contractFileMissing: r.no_file,
    draftContract: r.draft,
  }));
}

// ---------- contracts, units and fees ----------

export async function insertContract(db: DbExecutor, row: typeof contract.$inferInsert) {
  await db.insert(contract).values(row);
}

export async function selectContract(db: DbExecutor, id: string, lock = false) {
  const query = db.select().from(contract).where(eq(contract.id, id)).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function updateContractRow(
  db: DbExecutor,
  id: string,
  set: Partial<typeof contract.$inferInsert>,
) {
  await db.update(contract).set(set).where(eq(contract.id, id));
}

export async function selectClientContracts(db: DbExecutor, clientId: string) {
  return db
    .select()
    .from(contract)
    .where(eq(contract.clientId, clientId))
    .orderBy(asc(contract.signedOn), asc(contract.number));
}

export async function insertContractUnit(db: DbExecutor, row: typeof contractUnit.$inferInsert) {
  await db.insert(contractUnit).values(row);
}

export async function selectContractUnit(db: DbExecutor, id: string, lock = false) {
  const query = db.select().from(contractUnit).where(eq(contractUnit.id, id)).limit(1);
  const [row] = lock ? await query.for("update") : await query;
  return row;
}

export async function selectContractUnits(db: DbExecutor, contractId: string) {
  const result = await db.execute<{
    id: string;
    elevator_id: string;
    internal_code: string;
    coverage: string;
  }>(sql`
    SELECT u.id, u.elevator_id, e.internal_code, u.coverage::text AS coverage
      FROM register.contract_unit u JOIN register.elevator e ON e.id = u.elevator_id
     WHERE u.contract_id = ${contractId} AND u.cancelled_at IS NULL
     ORDER BY e.code_sort, lower(u.coverage), u.id`);
  return result.rows.map((r) => ({
    id: r.id,
    elevatorId: r.elevator_id,
    internalCode: r.internal_code,
    coverage: r.coverage,
  }));
}

export async function cancelContractUnit(db: DbExecutor, unitId: string, at: Date) {
  await db.update(contractUnit).set({ cancelledAt: at }).where(eq(contractUnit.id, unitId));
}

export async function setCoverage(db: DbExecutor, unitId: string, coverage: string) {
  await db.update(contractUnit).set({ coverage }).where(eq(contractUnit.id, unitId));
}

export async function selectFees(db: DbExecutor, unitId: string) {
  const result = await db.execute<{ id: string; effective: string; monthly_fee_bani: string }>(sql`
    SELECT id, effective::text AS effective, monthly_fee_bani::text AS monthly_fee_bani
      FROM register.fee_version WHERE contract_unit_id = ${unitId}
     ORDER BY lower(effective)`);
  return result.rows.map((r) => ({
    id: r.id,
    effective: r.effective,
    monthlyFeeBani: BigInt(r.monthly_fee_bani),
  }));
}

/** Contracts with an elevator covered in [start, end), and whether they are billed by quarter then. */
export async function selectCoveredContracts(db: DbExecutor, start: string, end: string) {
  const month = sql`daterange(${start}::date, ${end}::date, '[)')`;
  const { rows } = await db.execute<{
    id: string;
    number: string;
    client_id: string;
    quarterly: boolean;
    elevator_ids: string[];
    buildings: { id: string; address: string }[];
  }>(sql`
    SELECT c.id, c.number, c.client_id, ${quarterlyOn(start)} AS quarterly, e.elevator_ids, e.buildings
      FROM register.contract c
      JOIN LATERAL (SELECT array_agg(DISTINCT u.elevator_id::text) AS elevator_ids,
                           jsonb_agg(DISTINCT jsonb_build_object('id', b.id,
                             'address', concat_ws(', ', b.address_line, b.locality))) AS buildings
                      FROM register.contract_unit u
                      JOIN register.elevator el ON el.id = u.elevator_id
                      JOIN register.building b ON b.id = el.building_id
                     WHERE u.contract_id = c.id AND u.cancelled_at IS NULL
                       AND u.coverage && ${month}) e ON e.elevator_ids IS NOT NULL
     WHERE c.status <> 'draft' AND c.validity && ${month}
     ORDER BY c.number, c.id`);
  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    clientId: r.client_id,
    quarterly: r.quarterly,
    elevatorIds: r.elevator_ids,
    buildings: r.buildings,
  }));
}

/** The contract billed by quarter on `day` that covers the elevator then, if any. */
export async function selectQuarterlyContractOn(
  db: DbExecutor,
  elevatorId: string,
  day: string,
): Promise<{ contractId: string; buildingId: string } | undefined> {
  const { rows } = await db.execute<{ contract_id: string; building_id: string }>(sql`
    SELECT c.id AS contract_id, e.building_id
      FROM register.contract c JOIN register.contract_unit u ON u.contract_id = c.id
      JOIN register.elevator e ON e.id = u.elevator_id
     WHERE u.elevator_id = ${elevatorId}::uuid AND u.cancelled_at IS NULL
       AND u.coverage @> ${day}::date AND c.validity @> ${day}::date
       AND c.status <> 'draft' AND ${quarterlyOn(day)}
     LIMIT 1`);
  return rows[0] && { contractId: rows[0].contract_id, buildingId: rows[0].building_id };
}

/** The units that hold an elevator on `from` or later, oldest first. */
export async function selectElevatorCoverage(db: DbExecutor, elevatorId: string, from: string) {
  const { rows } = await db.execute<{
    unit_id: string;
    contract_id: string;
    number: string;
    coverage: string;
  }>(sql`
    SELECT u.id AS unit_id, u.contract_id, c.number, u.coverage::text AS coverage
      FROM register.contract_unit u JOIN register.contract c ON c.id = u.contract_id
     WHERE u.elevator_id = ${elevatorId}::uuid AND u.cancelled_at IS NULL
       AND u.coverage && daterange(${from}::date, NULL)
     ORDER BY lower(u.coverage)`);
  return rows.map((r) => ({
    contractUnitId: r.unit_id,
    contractId: r.contract_id,
    contractNumber: r.number,
    coverage: r.coverage,
  }));
}

export async function insertFee(db: DbExecutor, row: typeof feeVersion.$inferInsert) {
  await db.insert(feeVersion).values(row);
}

export async function updateFeeRow(
  db: DbExecutor,
  id: string,
  set: Partial<typeof feeVersion.$inferInsert>,
) {
  await db.update(feeVersion).set(set).where(eq(feeVersion.id, id));
}

/** The periods in which a contract is billed by quarter (ADR-113), oldest first; not the cancelled ones. */
export async function selectQuarterlyPeriods(db: DbExecutor, contractId: string) {
  const { rows } = await db.execute<{ id: string; effective: string }>(sql`
    SELECT id, effective::text AS effective FROM register.contract_quarterly
     WHERE contract_id = ${contractId}::uuid AND cancelled_at IS NULL
     ORDER BY lower(effective)`);
  return rows;
}

export async function insertQuarterlyPeriod(
  db: DbExecutor,
  row: typeof contractQuarterly.$inferInsert,
) {
  await db.insert(contractQuarterly).values(row);
}

export async function updateQuarterlyPeriod(
  db: DbExecutor,
  id: string,
  set: Partial<typeof contractQuarterly.$inferInsert>,
) {
  await db.update(contractQuarterly).set(set).where(eq(contractQuarterly.id, id));
}

/** Labels of elevators for lists owned by other modules: code, address, client. */
export async function selectElevatorLabels(db: DbExecutor, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      id: elevator.id,
      internalCode: elevator.internalCode,
      entrance: elevator.entrance,
      buildingId: building.id,
      addressLine: building.addressLine,
      locality: building.locality,
      buildingType: building.type,
      clientId: client.id,
      clientName: sql<string>`coalesce(${client.shortName}, ${client.legalName})`,
    })
    .from(elevator)
    .innerJoin(building, eq(building.id, elevator.buildingId))
    .innerJoin(client, eq(client.id, building.clientId))
    .where(inArray(elevator.id, [...ids]));
}

/** Number and client of contracts, for lists another module owns (billing review). */
export async function selectContractLabels(db: DbExecutor, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      id: contract.id,
      number: contract.number,
      clientId: client.id,
      clientName: sql<string>`coalesce(${client.shortName}, ${client.legalName})`,
    })
    .from(contract)
    .innerJoin(client, eq(client.id, contract.clientId))
    .where(inArray(contract.id, [...ids]));
}

export async function selectClientLabels(db: DbExecutor, ids: readonly string[]) {
  if (ids.length === 0) return [];
  return db
    .select({
      id: client.id,
      name: sql<string>`coalesce(${client.shortName}, ${client.legalName})`,
      idno: client.idno,
    })
    .from(client)
    .where(inArray(client.id, [...ids]));
}

export interface BuildingLabelRow {
  id: string;
  clientId: string;
  clientName: string;
  type: "residential" | "commercial";
  addressLine: string;
  locality: string;
}

/** Buildings with their client's display name: active ones (of one client), or the given ids (archived too). */
export async function selectBuildingLabels(
  db: DbExecutor,
  opts: { ids?: readonly string[]; clientId?: string; limit: number },
): Promise<BuildingLabelRow[]> {
  if (opts.ids && opts.ids.length === 0) return [];
  return db
    .select({
      id: building.id,
      clientId: building.clientId,
      clientName: sql<string>`coalesce(${client.shortName}, ${client.legalName})`,
      type: sql<BuildingLabelRow["type"]>`${building.type}`,
      addressLine: building.addressLine,
      locality: building.locality,
    })
    .from(building)
    .innerJoin(client, eq(client.id, building.clientId))
    .where(
      opts.ids
        ? inArray(building.id, [...opts.ids])
        : and(
            isNull(building.archivedAt),
            isNull(client.archivedAt),
            opts.clientId ? eq(building.clientId, opts.clientId) : undefined,
          ),
    )
    .orderBy(sql`coalesce(${client.shortName}, ${client.legalName})`, building.addressLine)
    .limit(opts.limit);
}

// ---------- billing inputs ----------

export interface BillableUnitRow {
  contractId: string;
  clientId: string;
  contractNumber: string;
  validity: string;
  paymentTermsDays: number;
  idleFeePolicy: string;
  idleFeeParams: Record<string, unknown>;
  unitId: string;
  elevatorId: string;
  elevatorCode: string;
  buildingId: string;
  buildingType: "residential" | "commercial";
  address: string;
  coverage: string;
  descriptionRo: string;
  /** The fee version in force on the month's first day, or null when none. */
  monthlyFeeBani: bigint | null;
  /** The contract is billed by quarter in this month (ADR-113). */
  quarterly: boolean;
}

/** Whether contract `c` is billed by quarter on a month's first day (whole quarters, so all month). */
const quarterlyOn = (start: string) => sql`EXISTS (
  SELECT 1 FROM register.contract_quarterly q
   WHERE q.contract_id = c.id AND q.cancelled_at IS NULL AND q.effective @> ${start}::date)`;

/**
 * Units of non-draft contracts whose validity and coverage overlap
 * [start, end), with the fee in force on `start` (fees start on a month's
 * first day). Ordered by contract, then elevator code.
 */
export async function selectBillableUnits(
  db: DbExecutor,
  start: string,
  end: string,
  contractIds?: readonly string[],
): Promise<BillableUnitRow[]> {
  if (contractIds !== undefined && contractIds.length === 0) return [];
  const filter =
    contractIds === undefined
      ? sql``
      : sql`AND c.id IN (${sql.join(
          contractIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})`;
  const month = sql`daterange(${start}::date, ${end}::date, '[)')`;
  const result = await db.execute<{
    contract_id: string;
    client_id: string;
    number: string;
    validity: string;
    payment_terms_days: number;
    idle_fee_policy: string;
    idle_fee_params: Record<string, unknown>;
    unit_id: string;
    elevator_id: string;
    internal_code: string;
    building_id: string;
    building_type: "residential" | "commercial";
    address: string;
    coverage: string;
    line_description_ro: string;
    monthly_fee_bani: string | null;
    quarterly: boolean;
  }>(sql`
    SELECT c.id AS contract_id, c.client_id, c.number, c.validity::text AS validity,
           c.payment_terms_days, c.idle_fee_policy::text AS idle_fee_policy, c.idle_fee_params,
           u.id AS unit_id, u.elevator_id, e.internal_code, b.id AS building_id,
           b.type::text AS building_type, concat_ws(', ', b.address_line, b.locality) AS address,
           u.coverage::text AS coverage, u.line_description_ro,
           (SELECT f.monthly_fee_bani::text FROM register.fee_version f
             WHERE f.contract_unit_id = u.id AND f.effective @> ${start}::date) AS monthly_fee_bani,
           ${quarterlyOn(start)} AS quarterly
      FROM register.contract c
      JOIN register.contract_unit u ON u.contract_id = c.id
      JOIN register.elevator e ON e.id = u.elevator_id
      JOIN register.building b ON b.id = e.building_id
     WHERE c.status <> 'draft' AND u.cancelled_at IS NULL
       AND c.validity && ${month} AND u.coverage && ${month}
       ${filter}
     ORDER BY c.id, e.code_sort, lower(u.coverage), u.id`);
  return result.rows.map((r) => ({
    contractId: r.contract_id,
    clientId: r.client_id,
    contractNumber: r.number,
    validity: r.validity,
    paymentTermsDays: Number(r.payment_terms_days),
    idleFeePolicy: r.idle_fee_policy,
    idleFeeParams: r.idle_fee_params,
    unitId: r.unit_id,
    elevatorId: r.elevator_id,
    elevatorCode: r.internal_code,
    buildingId: r.building_id,
    buildingType: r.building_type,
    address: r.address,
    coverage: r.coverage,
    descriptionRo: r.line_description_ro,
    monthlyFeeBani: r.monthly_fee_bani === null ? null : BigInt(r.monthly_fee_bani),
    quarterly: r.quarterly,
  }));
}

/** Active elevators with no non-cancelled unit of a non-draft contract in [start, end). */
export async function selectUncoveredElevators(db: DbExecutor, start: string, end: string) {
  const result = await db.execute<{ id: string; internal_code: string }>(sql`
    SELECT e.id, e.internal_code FROM register.elevator e
     WHERE e.status = 'active' AND e.archived_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM register.contract_unit u JOIN register.contract c ON c.id = u.contract_id
          WHERE u.elevator_id = e.id AND u.cancelled_at IS NULL AND c.status <> 'draft'
            AND u.coverage && daterange(${start}::date, ${end}::date, '[)')
            AND c.validity && daterange(${start}::date, ${end}::date, '[)'))
     ORDER BY e.code_sort LIMIT 500`);
  return result.rows.map((r) => ({ id: r.id, code: r.internal_code }));
}

// ---------- document parties (billing approval) ----------

/** What a statement of works prints about its contract, client and elevators. */
export async function selectDocumentParties(db: DbExecutor, contractIds: readonly string[]) {
  if (contractIds.length === 0) return { contracts: [], elevators: [] };
  const contracts = await db
    .select({
      contractId: contract.id,
      number: contract.number,
      signedOn: contract.signedOn,
      paymentTermsDays: contract.paymentTermsDays,
      clientId: client.id,
      legalName: client.legalName,
      idno: client.idno,
      vatPayerCode: client.vatPayerCode,
      legalAddress: client.legalAddress,
      documentLocale: client.documentLocale,
    })
    .from(contract)
    .innerJoin(client, eq(client.id, contract.clientId))
    .where(inArray(contract.id, [...contractIds]));
  const elevators = await db
    .selectDistinct({
      contractId: contractUnit.contractId,
      elevatorId: elevator.id,
      internalCode: elevator.internalCode,
      registrationNo: elevator.registrationNo,
      manufacturer: elevator.manufacturer,
      model: elevator.model,
      capacityKg: elevator.capacityKg,
      stops: elevator.stops,
      commissionedOn: elevator.commissionedOn,
      addressLine: building.addressLine,
      locality: building.locality,
    })
    .from(contractUnit)
    .innerJoin(elevator, eq(elevator.id, contractUnit.elevatorId))
    .innerJoin(building, eq(building.id, elevator.buildingId))
    .where(inArray(contractUnit.contractId, [...contractIds]));
  return { contracts, elevators };
}

// ---------- payers (bank matching, M3) ----------

/**
 * Clients a bank line's payer points at: by a bank account's IBAN (archived
 * accounts too: an old account still identifies its owner), the client's
 * IDNO, or a contract number (upper case). Each list is matched exactly.
 */
export async function selectPayerClients(
  db: DbExecutor,
  keys: { ibans: readonly string[]; idnos: readonly string[]; contracts: readonly string[] },
) {
  // One after another: `db` may be a transaction (one connection).
  const byIban =
    keys.ibans.length === 0
      ? []
      : await db
          .select({ key: clientBankAccount.iban, clientId: clientBankAccount.clientId })
          .from(clientBankAccount)
          .where(inArray(clientBankAccount.iban, [...keys.ibans]));
  const byIdno =
    keys.idnos.length === 0
      ? []
      : await db
          .select({ key: sql<string>`${client.idno}::text`, clientId: client.id })
          .from(client)
          .where(inArray(client.idno, [...keys.idnos]));
  const byContract =
    keys.contracts.length === 0
      ? []
      : await db
          .select({ key: sql<string>`upper(${contract.number})`, clientId: contract.clientId })
          .from(contract)
          .where(
            sql`upper(${contract.number}) IN (${sql.join(
              keys.contracts.map((c) => sql`${c}`),
              sql`, `,
            )})`,
          );
  return { byIban, byIdno, byContract };
}

/** Who receives a client's documents: active contacts marked for it, and the client's own address. */
export async function selectDocumentRecipients(db: DbExecutor, clientIds: readonly string[]) {
  if (!clientIds.length) return { clients: [], contacts: [] };
  const clients = await db
    .select({
      id: client.id,
      legalName: client.legalName,
      email: client.email,
      documentLocale: client.documentLocale,
    })
    .from(client)
    .where(inArray(client.id, [...clientIds]));
  const contacts = await db
    .select({ clientId: clientContact.clientId, email: clientContact.email })
    .from(clientContact)
    .where(
      and(
        inArray(clientContact.clientId, [...clientIds]),
        eq(clientContact.receivesDocuments, true),
        isNull(clientContact.archivedAt),
        sql`${clientContact.email} IS NOT NULL`,
      ),
    )
    .orderBy(asc(clientContact.fullName));
  return { clients, contacts };
}

/** Clients with their own email and phone, and their contacts that receive documents (ADR-086). */
export async function selectClientContactPoints(db: DbExecutor, clientIds: readonly string[]) {
  if (!clientIds.length) return { clients: [], contacts: [] };
  const clients = await db
    .select({
      id: client.id,
      legalName: client.legalName,
      shortName: client.shortName,
      email: client.email,
      phone: client.phone,
      documentLocale: client.documentLocale,
    })
    .from(client)
    .where(inArray(client.id, [...clientIds]));
  const contacts = await db
    .select({
      clientId: clientContact.clientId,
      email: clientContact.email,
      phone: clientContact.phone,
    })
    .from(clientContact)
    .where(
      and(
        inArray(clientContact.clientId, [...clientIds]),
        eq(clientContact.receivesDocuments, true),
        isNull(clientContact.archivedAt),
      ),
    )
    .orderBy(asc(clientContact.fullName));
  return { clients, contacts };
}

/** Every client's legal and short names, archived ones too. */
export async function selectClientNames(db: DbExecutor): Promise<string[]> {
  const rows = await db.select({ legal: client.legalName, short: client.shortName }).from(client);
  return rows.flatMap((r) => (r.short ? [r.legal, r.short] : [r.legal]));
}

/**
 * Emails of active clients and active contacts whose address is one of
 * `addresses` or whose domain is one of `domains` (all lowercased).
 */
export async function selectClientEmails(
  db: DbExecutor,
  keys: { addresses: readonly string[]; domains: readonly string[] },
): Promise<{ clientId: string; email: string }[]> {
  if (!keys.addresses.length && !keys.domains.length) return [];
  const list = (values: readonly string[]) =>
    values.length
      ? sql`ARRAY[${sql.join(
          values.map((v) => sql`${v}`),
          sql`, `,
        )}]::text[]`
      : sql`'{}'::text[]`;
  const wanted = (email: ReturnType<typeof sql>) =>
    sql`(lower(${email}) = ANY(${list(keys.addresses)})
        OR lower(split_part(${email}, '@', 2)) = ANY(${list(keys.domains)}))`;
  const clients = await db
    .select({ clientId: client.id, email: sql<string>`lower(${client.email})` })
    .from(client)
    .where(
      and(
        isNull(client.archivedAt),
        sql`${client.email} IS NOT NULL`,
        wanted(sql`${client.email}`),
      ),
    );
  const contacts = await db
    .select({ clientId: clientContact.clientId, email: sql<string>`lower(${clientContact.email})` })
    .from(clientContact)
    .innerJoin(client, eq(client.id, clientContact.clientId))
    .where(
      and(
        isNull(clientContact.archivedAt),
        isNull(client.archivedAt),
        sql`${clientContact.email} IS NOT NULL`,
        wanted(sql`${clientContact.email}`),
      ),
    );
  return [...clients, ...contacts];
}

/**
 * Elevators matching any of the words (M5 picker, ADR-063): each word found in
 * the code, address or client name adds to the score; `prefer` ranks a
 * person's own lifts first among equals, and alone (no words) lists them.
 */
/** Lower case without Romanian diacritics, as `matchWords` folds the words. */
function folded(column: SQL) {
  return sql`translate(lower(${column}), ${FOLD_FROM}, ${FOLD_TO})`;
}

/**
 * A servicing contract covers the lift `e` on the day (a live unit of a contract
 * that is not terminated), or no condition without a day.
 */
function serviced(day: string | null | undefined): SQL {
  if (!day) return sql`true`;
  return sql`EXISTS (SELECT 1 FROM register.contract_unit su
                       JOIN register.contract sk ON sk.id = su.contract_id
                      WHERE su.elevator_id = e.id AND su.cancelled_at IS NULL
                        AND su.coverage @> ${day}::date
                        AND sk.kind = 'servicing' AND sk.status <> 'terminated')`;
}

export async function selectElevatorMatches(
  db: DbExecutor,
  options: {
    words: readonly string[];
    /** Whole serial numbers the text may name (`serialsIn`). */
    serials?: readonly string[];
    prefer: readonly string[];
    limit: number;
    /** Only lifts a servicing contract covers on this day (the maintenance group, bot v2). */
    servicedOn?: string | null;
  },
): Promise<
  {
    id: string;
    internalCode: string;
    addressLine: string;
    entrance: string | null;
    locality: string;
    clientName: string;
  }[]
> {
  const prefer =
    options.prefer.length > 0 ? options.prefer : ["00000000-0000-0000-0000-000000000000"];
  const preferred = sql`e.id IN (${sql.join(
    prefer.map((id) => sql`${id}::uuid`),
    sql`, `,
  )})`;
  const isNumber = (w: string) => /^\d+$/.test(w);
  const sum = (parts: SQL[]) => (parts.length === 0 ? sql`0` : sql.join(parts, sql` + `));
  const numbers = options.words.filter(isNumber);
  // The first number said is the house ("Cuza Vodă 9 bl. 2": 9); a block or code never counts.
  const house = numbers.find((n) => n.length < MIN_SERIAL);
  const houseHit =
    house === undefined ? sql`false` : sql`b.address_line ~ ${`(^|[^0-9])${house}([^0-9]|$)`}`;
  // A house or entrance number counts whole ("1" is not "15").
  const numberScore = sum(
    options.words.filter(isNumber).map(
      (w) => sql`(CASE WHEN substring(e.internal_code from 2) = ${w} THEN 3 ELSE 0 END
                + CASE WHEN b.address_line ~ ${`(^|[^0-9])${w}([^0-9]|$)`} THEN 2 ELSE 0 END
                + CASE WHEN e.entrance = ${w} THEN 1 ELSE 0 END)`,
    ),
  );
  const named = options.words.filter((w) => !isNumber(w));
  const wordScore = sum(
    named.map((w) => {
      const like = `%${likeEscape(w)}%`;
      return sql`(CASE WHEN e.internal_code ILIKE ${like} THEN 3 ELSE 0 END
                + CASE WHEN ${folded(sql`b.address_line`)} LIKE ${like} THEN 2 ELSE 0 END
                + CASE WHEN ${folded(sql`c.legal_name`)} LIKE ${like}
                         OR ${folded(sql`coalesce(c.short_name, '')`)} LIKE ${like} THEN 1 ELSE 0 END)`;
    }),
  );
  // A whole serial number names its lift by itself, whatever separators it was typed with.
  const serials = options.serials ?? [];
  const serialHit =
    serials.length === 0
      ? sql`false`
      : sql`coalesce(regexp_replace(lower(e.serial_no), '[^[:alnum:]]', '', 'g') IN (${sql.join(
          serials.map((w) => sql`${w}`),
          sql`, `,
        )}), false)`;
  // With a street or name in the words, a number only ranks lifts that match it too.
  const textScore =
    named.length === 0
      ? numberScore
      : sql`(CASE WHEN (${wordScore}) > 0 THEN (${wordScore}) + (${numberScore}) ELSE 0 END)`;
  const score = sql`(${textScore}) + (CASE WHEN ${serialHit} THEN 10 ELSE 0 END)`;
  const result = await db.execute<{
    id: string;
    internal_code: string;
    address_line: string;
    entrance: string | null;
    locality: string;
    client_name: string;
  }>(sql`
    SELECT id, internal_code, address_line, entrance, locality, client_name FROM (
      SELECT f.*, bool_or(f.numbered) OVER () AS any_numbered FROM (
        SELECT e.id, e.internal_code, b.address_line, e.entrance, b.locality,
               c.legal_name AS client_name, (${score}) AS score, (${preferred}) AS preferred,
               (${houseHit} OR ${serialHit}) AS numbered
          FROM register.elevator e
          JOIN register.building b ON b.id = e.building_id
          JOIN register.client c ON c.id = b.client_id
         WHERE e.archived_at IS NULL AND e.status = 'active' AND ${serviced(options.servicedOn)}
      ) f
       WHERE ${options.words.length === 0 ? sql`f.preferred` : sql`f.score > 0`}
    ) m
     -- "Cuza Vodă 9": once an address with the number 9 matches, addresses without it drop out.
     WHERE m.numbered OR NOT m.any_numbered
     ORDER BY m.score DESC, m.preferred DESC, m.internal_code
     LIMIT ${options.limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    internalCode: r.internal_code,
    addressLine: r.address_line,
    entrance: r.entrance,
    locality: r.locality,
    clientName: r.client_name,
  }));
}

/**
 * Active lifts in buildings whose map pin is within `radiusM` of a point,
 * nearest first (a technician's shared location, Max 2026-12-14). Pins only
 * placed to a street or a locality are too rough to count. Distance is the
 * haversine on a 6,371 km sphere, after a bounding-box cut.
 */
export async function selectElevatorsNear(
  db: DbExecutor,
  options: {
    lat: number;
    lon: number;
    radiusM: number;
    limit: number;
    servicedOn?: string | null;
  },
): Promise<
  {
    id: string;
    internalCode: string;
    addressLine: string;
    entrance: string | null;
    clientName: string;
    distanceM: number;
  }[]
> {
  const dLat = options.radiusM / 111_320;
  const dLon =
    options.radiusM / (111_320 * Math.max(Math.cos((options.lat * Math.PI) / 180), 0.01));
  const distance = sql`(2 * 6371000 * asin(sqrt(
      power(sin(radians(b.lat::float8 - ${options.lat}::float8) / 2), 2)
      + cos(radians(${options.lat}::float8)) * cos(radians(b.lat::float8))
        * power(sin(radians(b.lon::float8 - ${options.lon}::float8) / 2), 2))))`;
  const result = await db.execute<{
    id: string;
    internal_code: string;
    address_line: string;
    entrance: string | null;
    client_name: string;
    distance_m: number;
  }>(sql`
    SELECT * FROM (
      SELECT e.id, e.internal_code, b.address_line, e.entrance, c.legal_name AS client_name,
             ${distance} AS distance_m
        FROM register.elevator e
        JOIN register.building b ON b.id = e.building_id
        JOIN register.client c ON c.id = b.client_id
       WHERE e.archived_at IS NULL AND e.status = 'active' AND ${serviced(options.servicedOn)}
         AND b.lat IS NOT NULL
         AND coalesce(b.location_precision, 'house') IN ('exact', 'house')
         AND b.lat BETWEEN ${options.lat - dLat} AND ${options.lat + dLat}
         AND b.lon BETWEEN ${options.lon - dLon} AND ${options.lon + dLon}
    ) n
     WHERE n.distance_m <= ${options.radiusM}
     ORDER BY n.distance_m, n.address_line, n.entrance NULLS FIRST, n.internal_code
     LIMIT ${options.limit}`);
  return result.rows.map((r) => ({
    id: r.id,
    internalCode: r.internal_code,
    addressLine: r.address_line,
    entrance: r.entrance,
    clientName: r.client_name,
    distanceM: Math.round(Number(r.distance_m)),
  }));
}

export async function selectElevatorIdByCode(
  db: DbExecutor,
  code: string,
): Promise<string | undefined> {
  const result = await db.execute<{ id: string }>(sql`
    SELECT id FROM register.elevator WHERE internal_code = ${code} AND archived_at IS NULL AND status = 'active'`);
  return result.rows[0]?.id;
}
