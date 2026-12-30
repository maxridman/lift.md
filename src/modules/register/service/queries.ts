import { z } from "zod";

import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { decodeCursor, encodeCursor, type Page } from "@/platform/pagination";
import { NotFound, ValidationFailed } from "@/platform/problem";

import { AGREEMENT_KIND, EQUIPMENT_GROUPS } from "../agreements";
import {
  type ClientListRow,
  type ElevatorListRow,
  selectBankAccounts,
  selectBuilding,
  selectClient,
  selectClientBuildings,
  selectClientContracts,
  selectClientPage,
  selectContacts,
  selectContract,
  selectContractUnit,
  selectContractUnits,
  selectElevator,
  selectBuildingLabels,
  type BuildingLabelRow,
  selectClientLabels,
  selectContractLabels,
  selectElevatorLabels,
  selectElevatorPage,
  selectFees,
  selectQuarterlyPeriods,
} from "../db/register";
import { parseRange, toInclusive } from "../engine/periods";
import { listQuerySchema } from "../schemas";
import { canSeeFees, type Deps, nowOf } from "./common";

/**
 * Register reads (docs/API.md section 2). Every function needs
 * `register.read`; fees appear only with `billing.read` or
 * `register.fee.write` and are null (or empty) otherwise. Lists use keyset
 * cursors and a limit clamped to 200.
 */
const READ = "register.read" satisfies PermissionCode;

function cursorAfter(raw: string | null): { k: string; id: string } | null {
  if (raw === null) return null;
  const cursor = decodeCursor(raw);
  if (!cursor || typeof cursor.k[0] !== "string" || !z.uuid().safeParse(cursor.id).success) {
    throw new ValidationFailed([{ path: "cursor", code: "invalid" }]);
  }
  return { k: cursor.k[0], id: cursor.id };
}

export const listClientsSchema = listQuerySchema.extend({ archived: z.boolean().default(false) });

export async function listClients(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof listClientsSchema>,
): Promise<Page<ClientListRow>> {
  authorize(ctx, READ);
  const data = listClientsSchema.parse(input);
  const after = cursorAfter(data.cursor);
  const rows = await selectClientPage(db, {
    q: data.q,
    archived: data.archived,
    after: after && { name: after.k, id: after.id },
    limit: data.limit + 1,
  });
  const items = rows.slice(0, data.limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > data.limit && last ? encodeCursor({ k: [last.legalName], id: last.id }) : null,
  };
}

export async function getClient(db: Db, ctx: ActorContext, clientId: string) {
  authorize(ctx, READ);
  const id = z.uuid().parse(clientId);
  const row = await selectClient(db, id);
  if (!row) throw new NotFound();
  const [bankAccounts, contacts, buildings, contracts] = await Promise.all([
    selectBankAccounts(db, id),
    selectContacts(db, id),
    selectClientBuildings(db, id),
    selectClientContracts(db, id),
  ]);
  return {
    id: row.id,
    legalName: row.legalName,
    shortName: row.shortName,
    legalForm: row.legalForm,
    idno: row.idno,
    vatPayerCode: row.vatPayerCode,
    legalAddress: row.legalAddress,
    email: row.email,
    phone: row.phone,
    documentLocale: row.documentLocale as "ro" | "ru",
    externalRef: row.externalRef,
    notes: row.notes,
    archived: row.archivedAt !== null,
    /** For optimistic edits (`expectedUpdatedAt`). */
    updatedAt: row.updatedAt.toISOString(),
    bankAccounts: bankAccounts.map((a) => ({
      id: a.id,
      iban: a.iban,
      bankBic: a.bankBic,
      isPrimary: a.isPrimary,
    })),
    contacts: contacts.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      position: c.position,
      phone: c.phone,
      email: c.email,
      receivesDocuments: c.receivesDocuments,
    })),
    buildings,
    contracts: contracts.map((k) => {
      const v = toInclusive(parseRange(k.validity));
      return {
        id: k.id,
        number: k.number,
        kind: k.kind,
        status: k.status,
        validFrom: v.from,
        validUntil: v.until,
      };
    }),
  };
}
export type ClientDetail = Awaited<ReturnType<typeof getClient>>;

const agreementSchema = z.enum(Object.keys(AGREEMENT_KIND) as [keyof typeof AGREEMENT_KIND]);
const equipmentSchema = z.enum(Object.keys(EQUIPMENT_GROUPS) as [keyof typeof EQUIPMENT_GROUPS]);
/** Orange paperwork markers (ADR-101): no contract file, or a draft contract not in the acts. */
const paperworkSchema = z.enum(["no_file", "not_in_acts"]);

/**
 * Most rows a sortable register table loads at once. The tables sort by any
 * column, so the page loads every matching row (600+ lifts, 200+ clients
 * today) and sorts and pages them in memory (`runQuery`); keyset paging in
 * SQL stays for the API lists above.
 */
export const REGISTER_TABLE_CAP = 5000;

export const clientTableQuerySchema = z.object({
  q: z.string().trim().max(200).default(""),
  archived: z.boolean().default(false),
  agreement: agreementSchema.optional(),
  paperwork: paperworkSchema.optional(),
});

/**
 * Every matching client for the sortable Clients table (register.read), at
 * most REGISTER_TABLE_CAP; `truncated` says more matched, so the screen asks
 * to narrow the search.
 */
export async function listClientTable(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof clientTableQuerySchema>,
): Promise<{ rows: ClientListRow[]; truncated: boolean }> {
  authorize(ctx, READ);
  const data = clientTableQuerySchema.parse(input);
  const rows = await selectClientPage(db, { ...data, after: null, limit: REGISTER_TABLE_CAP + 1 });
  return { rows: rows.slice(0, REGISTER_TABLE_CAP), truncated: rows.length > REGISTER_TABLE_CAP };
}

export const elevatorTableQuerySchema = z.object({
  q: z.string().trim().max(200).default(""),
  status: z.enum(["active", "decommissioned"]).optional(),
  agreement: agreementSchema.optional(),
  equipment: equipmentSchema.optional(),
  paperwork: paperworkSchema.optional(),
  dispatcher: z.enum(["gsm", "phone_cable", "yes", "no", "unknown"]).optional(),
  ups: z.enum(["yes", "no", "unknown"]).optional(),
  /** Only these lifts (a list another module worked out, such as UPS discharges due). */
  ids: z.array(z.uuid()).max(REGISTER_TABLE_CAP).optional(),
});

/** Every matching elevator for the sortable Elevators table (register.read; fees as in listElevators). */
export async function listElevatorTable(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof elevatorTableQuerySchema>,
  deps: Deps = {},
): Promise<{ rows: ElevatorListItem[]; truncated: boolean }> {
  authorize(ctx, READ);
  const data = elevatorTableQuerySchema.parse(input);
  const found = await selectElevatorPage(db, {
    ...data,
    day: todayInChisinau(nowOf(deps)),
    after: null,
    limit: REGISTER_TABLE_CAP + 1,
  });
  const rows = found.slice(0, REGISTER_TABLE_CAP);
  return {
    rows: canSeeFees(ctx) ? rows : rows.map((r) => ({ ...r, monthlyFeeBani: null })),
    truncated: found.length > REGISTER_TABLE_CAP,
  };
}

export const listElevatorsSchema = listQuerySchema.extend({
  clientId: z.uuid().optional(),
  buildingId: z.uuid().optional(),
  status: z.enum(["active", "decommissioned"]).optional(),
});

export type ElevatorListItem = ElevatorListRow;
export type { ClientListRow };

export async function listElevators(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof listElevatorsSchema>,
  deps: Deps = {},
): Promise<Page<ElevatorListItem>> {
  authorize(ctx, READ);
  const data = listElevatorsSchema.parse(input);
  const after = cursorAfter(data.cursor);
  const rows = await selectElevatorPage(db, {
    q: data.q,
    clientId: data.clientId,
    buildingId: data.buildingId,
    status: data.status,
    day: todayInChisinau(nowOf(deps)),
    after: after && { code: after.k, id: after.id },
    limit: data.limit + 1,
  });
  const fees = canSeeFees(ctx);
  const items = rows.slice(0, data.limit).map((r) => (fees ? r : { ...r, monthlyFeeBani: null }));
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      rows.length > data.limit && last
        ? encodeCursor({ k: [last.internalCode], id: last.id })
        : null,
  };
}

export async function getElevator(db: Db, ctx: ActorContext, elevatorId: string, deps: Deps = {}) {
  authorize(ctx, READ);
  const id = z.uuid().parse(elevatorId);
  const row = await selectElevator(db, id);
  if (!row) throw new NotFound();
  const [summary] = await selectElevatorPage(db, {
    q: "",
    elevatorId: id,
    day: todayInChisinau(nowOf(deps)),
    after: null,
    limit: 1,
  });
  const parent = await selectBuilding(db, row.buildingId);
  return {
    id: row.id,
    internalCode: row.internalCode,
    kind: row.kind,
    status: row.status as "active" | "decommissioned",
    entrance: row.entrance,
    registrationNo: row.registrationNo,
    manufacturer: row.manufacturer,
    model: row.model,
    serialNo: row.serialNo,
    dispatcherLink: row.dispatcherLink,
    dispatcherLinkType: row.dispatcherLinkType as "gsm" | "phone_cable" | null,
    ups: row.ups,
    upsSince: row.upsSince,
    capacityKg: row.capacityKg,
    stops: row.stops,
    commissionedOn: row.commissionedOn,
    photoFileId: row.photoFileId,
    archived: row.archivedAt !== null,
    building: parent
      ? {
          id: parent.id,
          type: parent.type,
          addressLine: parent.addressLine,
          locality: parent.locality,
          // The building's map pin (ADR-071), shared by its lifts.
          location:
            parent.lat !== null && parent.lon !== null
              ? {
                  lat: Number(parent.lat),
                  lon: Number(parent.lon),
                  source: parent.locationSource,
                  precision: parent.locationPrecision,
                  accuracyM: parent.locationAccuracyM,
                  checked: parent.locationCheckedAt !== null,
                }
              : null,
        }
      : null,
    clientId: summary?.clientId ?? null,
    clientName: summary?.clientName ?? null,
    contractId: summary?.contractId ?? null,
    contractNumber: summary?.contractNumber ?? null,
    /** Orange markers (ADR-101): its servicing contract has no file, or is a draft not in the acts. */
    contractFileMissing: summary?.contractFileMissing ?? false,
    draftContract: summary?.draftContract ?? false,
    monthlyFeeBani: canSeeFees(ctx) ? (summary?.monthlyFeeBani ?? null) : null,
  };
}
export type ElevatorDetail = Awaited<ReturnType<typeof getElevator>>;

/** The contract a covered elevator's line belongs to. */
export async function contractOfUnit(
  db: DbExecutor,
  ctx: ActorContext,
  contractUnitId: string,
): Promise<string> {
  authorize(ctx, READ);
  const unit = await selectContractUnit(db, z.uuid().parse(contractUnitId));
  if (!unit) throw new NotFound();
  return unit.contractId;
}

export async function getContract(db: Db, ctx: ActorContext, contractId: string) {
  authorize(ctx, READ);
  const id = z.uuid().parse(contractId);
  const row = await selectContract(db, id);
  if (!row) throw new NotFound();
  const feesVisible = canSeeFees(ctx);
  const client = await selectClient(db, row.clientId);
  const units = await selectContractUnits(db, id);
  const validity = toInclusive(parseRange(row.validity));
  const quarterly = await selectQuarterlyPeriods(db, id);
  return {
    id: row.id,
    clientId: row.clientId,
    clientName: client?.legalName ?? "",
    number: row.number,
    kind: row.kind as "servicing" | "installation" | "supply",
    status: row.status as "draft" | "active" | "terminated",
    signedOn: row.signedOn,
    validFrom: validity.from,
    validUntil: validity.until,
    paymentTermsDays: row.paymentTermsDays,
    /** When it gets one statement a quarter (ADR-113); monthly at any other time. */
    quarterlyPeriods: quarterly.map((q) => toInclusive(parseRange(q.effective))),
    idleFeePolicy: row.idleFeePolicy,
    idleFeeParams: row.idleFeeParams as Record<string, string | number>,
    feesVisible,
    units: await Promise.all(
      units.map(async (u) => {
        const coverage = toInclusive(parseRange(u.coverage));
        const fees = feesVisible ? await selectFees(db, u.id) : [];
        return {
          id: u.id,
          elevatorId: u.elevatorId,
          internalCode: u.internalCode,
          coverageFrom: coverage.from,
          coverageUntil: coverage.until,
          fees: fees.map((f) => {
            const r = toInclusive(parseRange(f.effective));
            return { from: r.from, until: r.until, monthlyFeeBani: f.monthlyFeeBani };
          }),
        };
      }),
    ),
  };
}
export type ContractDetail = Awaited<ReturnType<typeof getContract>>;

export interface ElevatorLabel {
  id: string;
  internalCode: string;
  /** "str. Ismail 5, sc. 2, Chișinău" */
  address: string;
  buildingId: string;
  buildingType: "residential" | "commercial";
  clientId: string;
  clientName: string;
}

/**
 * Code, address and client of the given elevators, for lists another module
 * owns (the servicing queues). Unknown ids are left out.
 */
export async function describeElevators(
  db: Db,
  ctx: ActorContext,
  input: { ids: readonly string[] },
): Promise<ElevatorLabel[]> {
  authorize(ctx, READ);
  const ids = z.array(z.uuid()).max(500).parse(input.ids);
  const rows = await selectElevatorLabels(db, [...new Set(ids)]);
  return rows.map((r) => ({
    id: r.id,
    internalCode: r.internalCode,
    address: [r.addressLine, r.entrance, r.locality].filter(Boolean).join(", "),
    buildingId: r.buildingId,
    buildingType: r.buildingType as ElevatorLabel["buildingType"],
    clientId: r.clientId,
    clientName: r.clientName,
  }));
}

export interface ContractLabel {
  id: string;
  number: string;
  clientId: string;
  clientName: string;
}

export interface ClientLabel {
  id: string;
  name: string;
  idno: string | null;
}

export type BuildingLabel = BuildingLabelRow;

/**
 * Buildings with their client's name, for pickers and lists in other modules
 * (projects): every active building, or the given ids. Unknown ids are left out.
 */
export async function describeBuildings(
  db: Db,
  ctx: ActorContext,
  input: { ids?: readonly string[]; clientId?: string } = {},
): Promise<BuildingLabel[]> {
  authorize(ctx, READ);
  const ids = input.ids ? z.array(z.uuid()).max(2000).parse(input.ids) : undefined;
  const clientId = z.uuid().optional().parse(input.clientId);
  return selectBuildingLabels(db, { ids: ids && [...new Set(ids)], clientId, limit: 2000 });
}

/** Display name and IDNO of the given clients (billing lists). Unknown ids are left out. */
export async function describeClients(
  db: Db,
  ctx: ActorContext,
  input: { ids: readonly string[] },
): Promise<ClientLabel[]> {
  authorize(ctx, READ);
  const ids = z.array(z.uuid()).max(2000).parse(input.ids);
  return selectClientLabels(db, [...new Set(ids)]);
}

/** Number and client name of the given contracts (billing lists). Unknown ids are left out. */
export async function describeContracts(
  db: Db,
  ctx: ActorContext,
  input: { ids: readonly string[] },
): Promise<ContractLabel[]> {
  authorize(ctx, READ);
  const ids = z.array(z.uuid()).max(2000).parse(input.ids);
  return selectContractLabels(db, [...new Set(ids)]);
}
