/**
 * One row of sheet `Company` to the record the import stores. Pure and
 * deterministic: the same cells always give the same record and `rowHash`,
 * so the weekly run can skip unchanged rows. Bump PARSER_VERSION when the
 * parsing changes, so every row is re-derived on the next run.
 */
import { createHash } from "node:crypto";

import { normalizeCompanyName } from "./normalize";
import {
  cellText,
  type CompanyHeader,
  type CompanyStatus,
  deriveStatus,
  type LeaderRole,
  parseCodeList,
  parseCompanyCode,
  parseFounders,
  parseLeaders,
  parseRegisterDate,
} from "./parse";

export const PARSER_VERSION = 1;

export type RoleKind = LeaderRole | "founder";

export interface RoleRecord {
  kind: RoleKind;
  personName: string;
  roleText: string | null;
  shareBp: number | null;
}

export type RowWarning =
  | "no_code"
  | "idno_check_digit"
  | "leaders_unparsed"
  | "founders_unparsed"
  | "registered_on_unparsed"
  | "liquidated_on_unparsed";

export interface CompanyRecord {
  /** The IDNO, "legacy:<code>" or "hash:<16 hex>"; the import adds a suffix to duplicates. */
  baseKey: string;
  idno: string | null;
  idnoCheckOk: boolean | null;
  legacyCode: string | null;
  name: string;
  nameNorm: string;
  legalForm: string | null;
  address: string | null;
  cuatm: string | null;
  registeredOn: string | null;
  liquidatedOn: string | null;
  status: CompanyStatus;
  leadersRaw: string | null;
  foundersRaw: string | null;
  roles: RoleRecord[];
  activities: { code: string; licensed: boolean }[];
  warnings: RowWarning[];
  rowHash: string;
}

export type RowResult =
  { kind: "record"; record: CompanyRecord } | { kind: "blank" } | { kind: "no_name" };

export type HeaderIndex = Readonly<Record<CompanyHeader, number>>;

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function dateCell(value: unknown, warning: RowWarning, warnings: RowWarning[]): string | null {
  const parsed = parseRegisterDate(value);
  if (parsed === null && cellText(value instanceof Date ? null : value) !== null) {
    warnings.push(warning);
  }
  return parsed;
}

export function toCompanyRecord(cells: readonly unknown[], index: HeaderIndex): RowResult {
  const at = (h: CompanyHeader) => cells[index[h]] ?? null;
  if (cells.every((c) => cellText(c) === null)) return { kind: "blank" };
  const name = cellText(at("Denumirea completă"));
  if (name === null) return { kind: "no_name" };

  const warnings: RowWarning[] = [];
  const code = parseCompanyCode(at("IDNO/ Cod fiscal"));
  if (code.kind === "none") warnings.push("no_code");
  if (code.kind === "idno" && !code.checkDigitOk) warnings.push("idno_check_digit");

  const registeredOn = dateCell(at("Data înregistrării"), "registered_on_unparsed", warnings);
  const liquidatedOn = dateCell(at("Data lichidării"), "liquidated_on_unparsed", warnings);
  const leadersRaw = cellText(at("Lista conducătorilor (cu indicarea rolurilor)"));
  const foundersRaw = cellText(
    at("Lista fondatorilor (cu indicarea cotei părţi în capitalul social %)"),
  );
  const leaders = parseLeaders(leadersRaw);
  const founders = parseFounders(foundersRaw);
  if (leaders.unparsed) warnings.push("leaders_unparsed");
  if (founders.unparsed) warnings.push("founders_unparsed");

  const roles = new Map<string, RoleRecord>();
  for (const l of leaders.leaders) {
    const role: RoleRecord = {
      kind: l.role,
      personName: l.name,
      roleText: l.roleText,
      shareBp: null,
    };
    roles.set(`${role.kind}\u0000${role.personName}\u0000${l.roleText}`, role);
  }
  for (const f of founders.founders) {
    const key = `founder\u0000${f.name}\u0000`;
    if (!roles.has(key))
      roles.set(key, { kind: "founder", personName: f.name, roleText: null, shareBp: f.shareBp });
  }

  const activities = [
    ...parseCodeList(at("Genuri de activitate nelicentiate")).map((c) => ({
      code: c,
      licensed: false,
    })),
    ...parseCodeList(at("Genuri de activitate licentiate")).map((c) => ({
      code: c,
      licensed: true,
    })),
  ];

  const nameNorm = normalizeCompanyName(name);
  const cuatm = cellText(at("Codul unităţii administrativ-teritoriale (CUATM)"));
  const baseKey =
    code.kind === "idno"
      ? code.idno
      : code.kind === "legacy"
        ? `legacy:${code.code}`
        : `hash:${sha256([nameNorm, registeredOn ?? "", cuatm ?? ""].join("|")).slice(0, 16)}`;

  const record: Omit<CompanyRecord, "rowHash"> = {
    baseKey,
    idno: code.kind === "idno" ? code.idno : null,
    idnoCheckOk: code.kind === "idno" ? code.checkDigitOk : null,
    legacyCode: code.kind === "legacy" ? code.code : null,
    name,
    nameNorm,
    legalForm: cellText(at("Forma org./jurid.")),
    address: cellText(at("Adresa")),
    cuatm,
    registeredOn,
    liquidatedOn,
    status: deriveStatus(liquidatedOn, leaders.leaders),
    leadersRaw,
    foundersRaw,
    roles: [...roles.values()],
    activities,
    warnings,
  };
  return {
    kind: "record",
    record: { ...record, rowHash: sha256(JSON.stringify([PARSER_VERSION, record])) },
  };
}
