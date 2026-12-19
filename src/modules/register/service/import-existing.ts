import type { DbExecutor } from "@/platform/db/transaction";

import {
  buildingsByRefs,
  clientsByIdno,
  clientsByRefs,
  contractsByNumbers,
  elevatorsByRefs,
  feesOfUnits,
  unitsOfElevators,
} from "../db/import";
import type { Existing, InputRow } from "../engine/import-plan";
import { selectCodeAreas } from "../db/register";
import { parseRange, toInclusive } from "../engine/periods";
import { normalizeIdno } from "../engine/identifiers";

/** Loads what the planner compares the file against, in a few bulk queries. */
export async function loadExisting(db: DbExecutor, rows: readonly InputRow[]): Promise<Existing> {
  const refs = (sheet: InputRow["sheet"], ...columns: string[]) => [
    ...new Set(
      rows
        .filter((r) => r.sheet === sheet)
        .flatMap((r) => columns.map((c) => r.raw[c]))
        .filter((v): v is string => typeof v === "string" && v.length > 0),
    ),
  ];
  const clientRefs = [
    ...new Set([
      ...refs("clients", "external_ref"),
      ...refs("buildings", "client_ref"),
      ...refs("contracts", "client_ref"),
    ]),
  ];
  const idnos = [
    ...new Set(
      refs("clients", "idno")
        .map(normalizeIdno)
        .filter((v) => /^[0-9]{13}$/.test(v)),
    ),
  ];
  const buildingRefs = [
    ...new Set([...refs("buildings", "external_ref"), ...refs("elevators", "building_ref")]),
  ];
  const elevatorRefs = [
    ...new Set([...refs("elevators", "external_ref"), ...refs("units", "elevator_ref")]),
  ];
  const contractNumbers = [
    ...new Set([...refs("contracts", "number"), ...refs("units", "contract_number")]),
  ];

  const [clients, holders, buildings, elevators, contracts] = await Promise.all([
    clientsByRefs(db, clientRefs),
    clientsByIdno(db, idnos),
    buildingsByRefs(db, buildingRefs),
    elevatorsByRefs(db, elevatorRefs),
    contractsByNumbers(db, contractNumbers),
  ]);
  const units = await unitsOfElevators(
    db,
    elevators.map((e) => e.id),
  );
  const fees = await feesOfUnits(
    db,
    units.map((u) => u.id),
  );

  const existing: Existing = {
    clients: new Map(),
    idnos: new Map(),
    codeAreas: new Set((await selectCodeAreas(db)).map((a) => a.code)),
    buildings: new Map(),
    elevators: new Map(),
    contracts: new Map(),
    units: units.map((u) => {
      const { from, until } = toInclusive(parseRange(u.coverage));
      return { id: u.id, contractId: u.contractId, elevatorId: u.elevatorId, from, until };
    }),
    fees: new Map(),
  };
  for (const c of clients) {
    existing.clients.set(c.externalRef!, {
      id: c.id,
      archived: c.archivedAt !== null,
      legalName: c.legalName,
      shortName: c.shortName,
      legalForm: c.legalForm,
      idno: c.idno,
      vatPayerCode: c.vatPayerCode,
      legalAddress: c.legalAddress,
      email: c.email ?? null,
      phone: c.phone,
      documentLocale: c.documentLocale as "ro" | "ru",
      notes: c.notes,
    });
  }
  for (const h of holders) if (h.idno) existing.idnos.set(h.idno, { id: h.id });
  for (const b of buildings) {
    existing.buildings.set(b.externalRef!, {
      id: b.id,
      clientId: b.clientId,
      archived: b.archivedAt !== null,
      pinned: b.lat !== null,
      type: b.type,
      name: b.name,
      addressLine: b.addressLine,
      locality: b.locality,
      district: b.district,
      codeArea: b.codeArea,
    });
  }
  for (const e of elevators) {
    existing.elevators.set(e.externalRef!, {
      id: e.id,
      buildingId: e.buildingId,
      status: e.status,
      archived: e.archivedAt !== null,
      kind: e.kind,
      entrance: e.entrance,
      registrationNo: e.registrationNo,
      manufacturer: e.manufacturer,
      model: e.model,
      serialNo: e.serialNo,
      capacityKg: e.capacityKg,
      stops: e.stops,
      commissionedOn: e.commissionedOn,
    });
  }
  for (const c of contracts) {
    const { from, until } = toInclusive(parseRange(c.validity));
    existing.contracts.set(c.number, {
      id: c.id,
      clientId: c.clientId,
      kind: c.kind,
      status: c.status,
      signedOn: c.signedOn,
      validFrom: from,
      validUntil: until,
      paymentTermsDays: c.paymentTermsDays,
      idleFeePolicy: c.idleFeePolicy,
      idleFeeParams: c.idleFeeParams,
    });
  }
  for (const f of fees) {
    const list = existing.fees.get(f.contractUnitId) ?? [];
    list.push({ range: parseRange(f.effective), monthlyFeeBani: f.monthlyFeeBani });
    existing.fees.set(f.contractUnitId, list);
  }
  return existing;
}
