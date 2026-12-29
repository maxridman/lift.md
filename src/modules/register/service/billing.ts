import { z } from "zod";

import { type ActorContext, authorize } from "@/platform/actor";
import type { DbExecutor } from "@/platform/db/transaction";

import {
  selectBillableUnits,
  selectCoveredContracts,
  selectQuarterlyContractOn,
  selectDocumentParties,
  selectClientContactPoints,
  selectDocumentRecipients,
  selectElevatorCoverage,
  selectUncoveredElevators,
} from "../db/register";
import { parseRange, type Range } from "../engine/periods";
import { billableUnitsSchema, elevatorCoverageSchema } from "../schemas";

export interface BillableUnit {
  contractUnitId: string;
  elevatorId: string;
  elevatorCode: string;
  building: { id: string; type: "residential" | "commercial"; address: string };
  coverage: Range;
  /** In force on the month's first day; null when the unit has no fee then. */
  monthlyFeeBani: bigint | null;
  descriptionRo: string;
}

export interface BillableContract {
  id: string;
  clientId: string;
  number: string;
  validity: Range;
  paymentTermsDays: number;
  idleFeePolicy: string;
  idleFeeParams: Record<string, unknown>;
  /** Billed by quarter in this month: one statement, with the quarter's last month (ADR-113). */
  quarterly: boolean;
  units: BillableUnit[];
}

function nextMonth(start: string): string {
  const [y, m] = start.split("-").map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
}

/**
 * What billing bills for a month (docs/ARCHITECTURE.md section 5.1): the
 * units of non-draft contracts covered in it, with fees, grouped by
 * contract. It returns fees, so it needs billing's generate permission.
 * Pass the generating transaction for one consistent snapshot.
 */
export async function getBillableUnits(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof billableUnitsSchema>,
): Promise<BillableContract[]> {
  authorize(ctx, "billing.statement.generate");
  const data = billableUnitsSchema.parse(input);
  const start = `${data.month}-01`;
  const rows = await selectBillableUnits(db, start, nextMonth(start), data.contractIds);
  const contracts = new Map<string, BillableContract>();
  for (const row of rows) {
    let found = contracts.get(row.contractId);
    if (!found) {
      found = {
        id: row.contractId,
        clientId: row.clientId,
        number: row.contractNumber,
        validity: parseRange(row.validity),
        paymentTermsDays: row.paymentTermsDays,
        idleFeePolicy: row.idleFeePolicy,
        idleFeeParams: row.idleFeeParams,
        quarterly: row.quarterly,
        units: [],
      };
      contracts.set(row.contractId, found);
    }
    found.units.push({
      contractUnitId: row.unitId,
      elevatorId: row.elevatorId,
      elevatorCode: row.elevatorCode,
      building: { id: row.buildingId, type: row.buildingType, address: row.address },
      coverage: parseRange(row.coverage),
      monthlyFeeBani: row.monthlyFeeBani,
      descriptionRo: row.descriptionRo,
    });
  }
  return [...contracts.values()];
}

export interface CoveredContract {
  id: string;
  number: string;
  clientId: string;
  quarterly: boolean;
  /** Its elevators covered in the month. */
  elevatorIds: string[];
}

/** The contracts that cover an elevator in the month, without fees (billing's checklist and close). */
export async function listCoveredContracts(
  db: DbExecutor,
  ctx: ActorContext,
  input: { month: string },
): Promise<CoveredContract[]> {
  authorize(ctx, "billing.read");
  const { month } = billableUnitsSchema.pick({ month: true }).parse(input);
  const start = `${month}-01`;
  return selectCoveredContracts(db, start, nextMonth(start));
}

export interface ElevatorCoverage {
  contractUnitId: string;
  contractId: string;
  contractNumber: string;
  coverage: { from: string; to: string | null };
}

/** The contracts that hold an elevator on `from` or later, oldest first (billing's act edits). */
export async function elevatorCoverage(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof elevatorCoverageSchema>,
): Promise<ElevatorCoverage[]> {
  authorize(ctx, "register.read");
  const { elevatorId, from } = elevatorCoverageSchema.parse(input);
  const rows = await selectElevatorCoverage(db, elevatorId, from);
  return rows.map(({ coverage, ...row }) => ({ ...row, coverage: parseRange(coverage) }));
}

/**
 * The quarterly contract covering an elevator on a day, for billing's
 * `lateBillingMonth` port. No ActorContext: the servicing service that asks
 * has authorized its caller, and only an id comes back.
 */
export async function quarterlyContractOn(
  db: DbExecutor,
  input: { elevatorId: string; day: string },
): Promise<string | undefined> {
  return selectQuarterlyContractOn(db, input.elevatorId, input.day);
}

/** Active elevators that no contract covers in the month (the billing checklist, at most 500). */
export async function listUncoveredElevators(
  db: DbExecutor,
  ctx: ActorContext,
  input: { month: string },
): Promise<{ id: string; code: string }[]> {
  authorize(ctx, "billing.read");
  const { month } = billableUnitsSchema.pick({ month: true }).parse(input);
  const start = `${month}-01`;
  return selectUncoveredElevators(db, start, nextMonth(start));
}

export interface DocumentParties {
  contractId: string;
  contract: { number: string; signedOn: string; paymentTermsDays: number };
  client: {
    id: string;
    legalName: string;
    idno: string | null;
    vatPayerCode: string | null;
    legalAddress: string;
    documentLocale: "ro" | "ru";
  };
  elevators: {
    id: string;
    internalCode: string;
    registrationNo: string | null;
    manufacturer: string | null;
    model: string | null;
    capacityKg: number | null;
    stops: number | null;
    commissionedOn: string | null;
    address: string;
  }[];
}

/**
 * What a statement of works prints about each contract (M2 phase 8): the
 * contract, the client's legal details and language, the elevators. Billing
 * copies it into the approved version, so it needs the approve permission.
 */
export async function getDocumentParties(
  db: DbExecutor,
  ctx: ActorContext,
  input: { contractIds: readonly string[] },
): Promise<DocumentParties[]> {
  authorize(ctx, "billing.statement.approve");
  const ids = z.array(z.uuid()).max(5000).parse(input.contractIds);
  const { contracts, elevators } = await selectDocumentParties(db, [...new Set(ids)]);
  return contracts.map((c) => ({
    contractId: c.contractId,
    contract: { number: c.number, signedOn: c.signedOn, paymentTermsDays: c.paymentTermsDays },
    client: {
      id: c.clientId,
      legalName: c.legalName,
      idno: c.idno,
      vatPayerCode: c.vatPayerCode,
      legalAddress: c.legalAddress,
      documentLocale: c.documentLocale === "ru" ? "ru" : "ro",
    },
    elevators: elevators
      .filter((e) => e.contractId === c.contractId)
      .map((e) => ({
        id: e.elevatorId,
        internalCode: e.internalCode,
        registrationNo: e.registrationNo,
        manufacturer: e.manufacturer,
        model: e.model,
        capacityKg: e.capacityKg,
        stops: e.stops,
        commissionedOn: e.commissionedOn,
        address: `${e.addressLine}, ${e.locality}`,
      })),
  }));
}

export interface DocumentRecipients {
  clientId: string;
  legalName: string;
  locale: "ro" | "ru";
  /** Contacts that receive documents; else the client's own address; empty when none. */
  emails: string[];
}

/**
 * Where a client's statements go by email (M8 phase 4, ADR-061): the
 * active contacts marked "receives documents" with an address, else the
 * client's email. Only for those who may send documents.
 */
export async function getDocumentRecipients(
  db: DbExecutor,
  ctx: ActorContext,
  input: { clientIds: readonly string[] },
): Promise<DocumentRecipients[]> {
  authorize(ctx, "billing.email.send");
  const ids = z.array(z.uuid()).max(5000).parse(input.clientIds);
  const { clients, contacts } = await selectDocumentRecipients(db, [...new Set(ids)]);
  return clients.map((c) => {
    // An address that isn't one (old imported data) is left out rather than failing the send.
    const valid = (e: string | null): e is string => !!e && z.email().safeParse(e).success;
    const marked = [
      ...new Set(
        contacts
          .filter((k) => k.clientId === c.id)
          .map((k) => k.email)
          .filter(valid)
          .map((e) => e.toLowerCase()),
      ),
    ];
    return {
      clientId: c.id,
      legalName: c.legalName,
      locale: c.documentLocale === "ru" ? "ru" : "ro",
      emails: marked.length ? marked : valid(c.email) ? [c.email.toLowerCase()] : [],
    };
  });
}

export interface ClientReach {
  clientId: string;
  name: string;
  locale: "ro" | "ru";
  emails: string[];
  /** E.164 numbers. */
  phones: string[];
}

/**
 * A Moldovan phone as written in the register ("069 123 456", "+373 69 123
 * 456", "37369123456") in E.164, or null when it isn't one. Pure.
 */
export function moldovanE164(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[\s().-]/g, "");
  let e164: string;
  if (/^\+[0-9]+$/.test(digits)) e164 = digits;
  else if (/^00[0-9]+$/.test(digits)) e164 = `+${digits.slice(2)}`;
  else if (/^373[0-9]{8}$/.test(digits)) e164 = `+${digits}`;
  else if (/^0[0-9]{8}$/.test(digits)) e164 = `+373${digits.slice(1)}`;
  else return null;
  return /^\+[1-9][0-9]{6,14}$/.test(e164) ? e164 : null;
}

/**
 * Where a client is messaged (CRM revision 2 PR H2, ADR-086): the active
 * contacts marked "receives documents", else the client's own email and
 * phone, each kept only when valid. Only for those who may message clients.
 */
export async function getClientReach(
  db: DbExecutor,
  ctx: ActorContext,
  input: { clientIds: readonly string[] },
): Promise<ClientReach[]> {
  authorize(ctx, "notifications.client.send");
  const ids = z.array(z.uuid()).max(5000).parse(input.clientIds);
  const { clients, contacts } = await selectClientContactPoints(db, [...new Set(ids)]);
  const validEmail = (e: string | null): e is string => !!e && z.email().safeParse(e).success;
  return clients.map((c) => {
    const own = contacts.filter((k) => k.clientId === c.id);
    const emails = [
      ...new Set(
        own
          .map((k) => k.email)
          .filter(validEmail)
          .map((e) => e.toLowerCase()),
      ),
    ];
    const phones = [
      ...new Set(own.map((k) => moldovanE164(k.phone)).filter((p): p is string => p !== null)),
    ];
    const clientPhone = moldovanE164(c.phone);
    return {
      clientId: c.id,
      name: c.shortName ?? c.legalName,
      locale: c.documentLocale === "ru" ? "ru" : "ro",
      emails: emails.length ? emails : validEmail(c.email) ? [c.email.toLowerCase()] : [],
      phones: phones.length ? phones : clientPhone ? [clientPhone] : [],
    };
  });
}
