import type { z } from "zod";

import { parseMoney } from "@/platform/money";
import type { CellValue } from "@/platform/spreadsheet";

import { insideMoldova } from "./location";

import {
  attachElevatorSchema,
  createBuildingSchema,
  createClientSchema,
  createContractSchema,
  createElevatorSchema,
} from "../schemas";

/**
 * The register import template (M1 phase 10, docs/DATABASE.md section 6
 * "Register import"). Pure: no I/O. Five sheets, each keyed by a stable
 * reference so a re-import updates instead of duplicating: clients,
 * buildings and elevators by `external_ref`, contracts by `number`, units by
 * contract number and elevator reference. Values are validated through the
 * register's own Zod schemas, so the import and the forms share one set of
 * rules. Max's real Excel list comes after M8; the template stays ours.
 */
export type SheetKey = "clients" | "buildings" | "elevators" | "contracts" | "units";
export const SHEET_ORDER: readonly SheetKey[] = [
  "clients",
  "buildings",
  "elevators",
  "contracts",
  "units",
];

export interface RowError {
  /** The template column, or "row" for a whole-row problem. */
  field: string;
  code: string;
}

interface Column {
  key: string;
  required?: boolean;
  /** The service input field it fills, when it differs from the camelCase key. */
  field?: string;
}

export const TEMPLATE: Record<SheetKey, { sheetName: string; columns: readonly Column[] }> = {
  clients: {
    sheetName: "Clienti",
    columns: [
      { key: "external_ref", required: true },
      { key: "legal_name", required: true },
      { key: "short_name" },
      { key: "legal_form" },
      { key: "idno" },
      { key: "vat_payer_code" },
      { key: "legal_address", required: true },
      { key: "email" },
      { key: "phone" },
      { key: "document_locale" },
      { key: "notes" },
    ],
  },
  buildings: {
    sheetName: "Cladiri",
    columns: [
      { key: "external_ref", required: true },
      { key: "client_ref", required: true },
      { key: "type", required: true },
      { key: "name" },
      { key: "address_line", required: true },
      { key: "locality" },
      { key: "district" },
      { key: "code_area" },
      { key: "latitude" },
      { key: "longitude" },
    ],
  },
  elevators: {
    sheetName: "Ascensoare",
    columns: [
      { key: "external_ref", required: true },
      { key: "building_ref", required: true },
      { key: "kind" },
      { key: "entrance" },
      { key: "registration_no" },
      { key: "manufacturer" },
      { key: "model" },
      { key: "serial_no" },
      { key: "capacity_kg" },
      { key: "stops" },
      { key: "commissioned_on" },
    ],
  },
  contracts: {
    sheetName: "Contracte",
    columns: [
      { key: "number", required: true },
      { key: "client_ref", required: true },
      { key: "kind" },
      { key: "signed_on", required: true },
      { key: "valid_from", required: true },
      { key: "valid_until" },
      { key: "payment_terms_days" },
      { key: "idle_fee_policy" },
    ],
  },
  units: {
    sheetName: "Unitati",
    columns: [
      { key: "contract_number", required: true },
      { key: "elevator_ref", required: true },
      { key: "coverage_from", required: true },
      { key: "coverage_until" },
      { key: "monthly_fee" },
      { key: "fee_from_month" },
    ],
  },
};

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\s_-]+/g, "");

const SHEET_NAMES = new Map(SHEET_ORDER.map((k) => [fold(TEMPLATE[k].sheetName), k]));

export function matchSheet(name: string): SheetKey | null {
  return SHEET_NAMES.get(fold(name)) ?? null;
}

/** A cell as trimmed text; dates become ISO days (ExcelJS dates are UTC). */
export function cellText(value: CellValue): string | null {
  if (value === null) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const text = String(value).trim();
  return text === "" ? null : text;
}

export function mapSheetHeader(
  sheet: SheetKey,
  header: readonly CellValue[],
): { columns: Map<string, number>; errors: RowError[] } {
  const known = new Set(TEMPLATE[sheet].columns.map((c) => c.key));
  const columns = new Map<string, number>();
  const errors: RowError[] = [];
  header.forEach((cell, index) => {
    const key = cellText(cell)?.toLowerCase().replace(/\s+/g, "_");
    if (!key || !known.has(key)) return;
    if (columns.has(key)) errors.push({ field: key, code: "column_duplicate" });
    else columns.set(key, index);
  });
  for (const column of TEMPLATE[sheet].columns) {
    if (column.required && !columns.has(column.key)) {
      errors.push({ field: column.key, code: "column_missing" });
    }
  }
  return { columns, errors };
}

/** One data row as {column: text}, empty cells left out. */
export function rowRecord(
  columns: ReadonlyMap<string, number>,
  cells: readonly CellValue[],
): Record<string, string> {
  const raw: Record<string, string> = {};
  for (const [key, index] of columns) {
    const text = cellText(cells[index] ?? null);
    if (text !== null) raw[key] = text.slice(0, 2000);
  }
  return raw;
}

export type ClientRow = z.output<typeof createClientSchema> & { externalRef: string };
export type BuildingRow = Omit<z.output<typeof createBuildingSchema>, "clientId"> & {
  externalRef: string;
  clientRef: string;
  /** Map pin from the Latitude/Longitude columns (ADR-071); set only on a building without one. */
  pin?: { lat: number; lon: number } | null;
};
export type ElevatorRow = Omit<z.output<typeof createElevatorSchema>, "buildingId"> & {
  externalRef: string;
  buildingRef: string;
};
export type ContractRow = {
  number: string;
  clientRef: string;
  kind: "servicing" | "installation" | "supply";
  signedOn: string;
  validFrom: string;
  validUntil: string | null;
  paymentTermsDays: number;
  /** Null when the column is empty: a new contract gets the default, an existing one keeps its own. */
  idleFeePolicy: "pro_rata_calendar_days" | "no_adjustment" | null;
};
export type UnitRow = {
  contractNumber: string;
  elevatorRef: string;
  coverageFrom: string;
  coverageUntil: string | null;
  monthlyFeeBani: bigint | null;
  feeFromMonth: string;
};
export interface RowValues {
  clients: ClientRow;
  buildings: BuildingRow;
  elevators: ElevatorRow;
  contracts: ContractRow;
  units: UnitRow;
}

export interface ParsedRow<S extends SheetKey = SheetKey> {
  key: string | null;
  value: RowValues[S] | null;
  errors: RowError[];
}

// Stands in for parent ids while a row is checked on its own; replaced when planned.
const PLACEHOLDER_ID = "00000000-0000-7000-8000-000000000000";

const snake = (camel: string) => camel.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

function zodErrors(
  issues: readonly z.core.$ZodIssue[],
  raw: Record<string, string>,
  rename: Record<string, string> = {},
): RowError[] {
  const seen = new Set<string>();
  const errors: RowError[] = [];
  for (const issue of issues) {
    const path = String(issue.path[0] ?? "row");
    const field = rename[path] ?? snake(path);
    if (seen.has(field)) continue;
    seen.add(field);
    let code = "invalid";
    if (issue.message.startsWith("errors.")) code = issue.message.slice("errors.".length);
    else if (raw[field] === undefined && field !== "row") code = "required";
    else if (issue.code === "too_small" && issue.origin === "string") code = "required";
    else if (issue.code === "too_big") code = "too_long";
    errors.push({ field, code });
  }
  return errors;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DMY = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/;

/** "2026-01-31" or "31.01.2026" to an ISO day; undefined when not a real date. */
export function parseDay(text: string): string | undefined {
  let y: number, m: number, d: number;
  const iso = ISO_DAY.exec(text);
  const dmy = DMY.exec(text);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (dmy) [y, m, d] = [Number(dmy[3]), Number(dmy[2]), Number(dmy[1])];
  else return undefined;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return undefined;
  }
  return date.toISOString().slice(0, 10);
}

class Fields {
  readonly errors: RowError[] = [];
  constructor(readonly raw: Record<string, string>) {}
  text(key: string): string | null {
    return this.raw[key] ?? null;
  }
  required(key: string): string {
    const v = this.raw[key];
    if (v === undefined) this.errors.push({ field: key, code: "required" });
    return v ?? "";
  }
  int(key: string): number | null {
    const v = this.raw[key];
    if (v === undefined) return null;
    if (!/^[0-9]{1,9}$/.test(v)) {
      this.errors.push({ field: key, code: "integer" });
      return null;
    }
    return Number(v);
  }
  /** A map pin from two columns: decimal degrees (comma or dot), both or neither, inside Moldova. */
  pin(latKey: string, lonKey: string): { lat: number; lon: number } | null {
    const lat = this.raw[latKey];
    const lon = this.raw[lonKey];
    if (lat === undefined && lon === undefined) return null;
    const value = (v: string | undefined) =>
      v !== undefined && /^-?[0-9]{1,3}([.,][0-9]{1,8})?$/.test(v)
        ? Number(v.replace(",", "."))
        : NaN;
    const point = { lat: value(lat), lon: value(lon) };
    if (Number.isNaN(point.lat) || Number.isNaN(point.lon)) {
      this.errors.push({ field: Number.isNaN(point.lat) ? latKey : lonKey, code: "coordinate" });
      return null;
    }
    if (!insideMoldova(point.lat, point.lon)) {
      this.errors.push({ field: latKey, code: "outside_moldova" });
      return null;
    }
    return point;
  }
  day(key: string, required = false): string | null {
    const v = required ? this.required(key) : this.raw[key];
    if (!v) return null;
    const day = parseDay(v);
    if (!day) this.errors.push({ field: key, code: "date" });
    return day ?? null;
  }
  choice<T extends string>(key: string, aliases: Record<string, T>, fallback?: T): T | null {
    const v = this.raw[key];
    if (v === undefined) {
      if (fallback === undefined) this.errors.push({ field: key, code: "required" });
      return fallback ?? null;
    }
    const found = aliases[fold(v)];
    if (!found) this.errors.push({ field: key, code: "invalid" });
    return found ?? null;
  }
}

const codes = <T extends string>(...values: T[]) =>
  Object.fromEntries(values.map((v) => [fold(v), v])) as Record<string, T>;

const BUILDING_TYPES = {
  ...codes("residential", "commercial"),
  rezidential: "residential",
  locativ: "residential",
  comercial: "commercial",
} as const;
const KINDS = codes(
  "passenger_elevator",
  "freight_elevator",
  "escalator",
  "lifting_platform",
  "other",
  "travelator",
);
const CONTRACT_KINDS = codes("servicing", "installation", "supply");
const IMPORT_IDLE_POLICIES = codes("pro_rata_calendar_days", "no_adjustment");

function parseClient(raw: Record<string, string>): ParsedRow<"clients"> {
  const key = raw.external_ref ?? null;
  const result = createClientSchema.safeParse({
    legalName: raw.legal_name ?? "",
    shortName: raw.short_name ?? null,
    legalForm: raw.legal_form ?? null,
    idno: raw.idno ?? null,
    vatPayerCode: raw.vat_payer_code ?? null,
    legalAddress: raw.legal_address ?? "",
    email: raw.email ?? null,
    phone: raw.phone ?? null,
    documentLocale: raw.document_locale?.toLowerCase(),
    externalRef: key,
    notes: raw.notes ?? null,
  });
  const errors = result.success ? [] : zodErrors(result.error.issues, raw);
  if (!key) errors.unshift({ field: "external_ref", code: "required" });
  if (errors.length > 0 || !result.success || !key) return { key, value: null, errors };
  return { key, value: { ...result.data, externalRef: key }, errors };
}

function parseBuilding(raw: Record<string, string>): ParsedRow<"buildings"> {
  const f = new Fields(raw);
  const key = f.required("external_ref");
  const clientRef = f.required("client_ref");
  const type = f.choice("type", BUILDING_TYPES);
  const pin = f.pin("latitude", "longitude");
  const result = createBuildingSchema.safeParse({
    clientId: PLACEHOLDER_ID,
    type: type ?? "residential",
    externalRef: key || null,
    name: raw.name ?? null,
    addressLine: raw.address_line ?? "",
    locality: raw.locality,
    district: raw.district ?? null,
    codeArea: raw.code_area,
  });
  const errors = [...f.errors, ...(result.success ? [] : zodErrors(result.error.issues, raw))];
  if (errors.length > 0 || !result.success) return { key: key || null, value: null, errors };
  const { clientId, ...rest } = result.data;
  void clientId; // the placeholder
  return { key, value: { ...rest, externalRef: key, clientRef, pin }, errors };
}

function parseElevator(raw: Record<string, string>): ParsedRow<"elevators"> {
  const f = new Fields(raw);
  const key = f.required("external_ref");
  const buildingRef = f.required("building_ref");
  const kind = f.choice("kind", KINDS, "passenger_elevator");
  const capacityKg = f.int("capacity_kg");
  const stops = f.int("stops");
  const commissionedOn = f.day("commissioned_on");
  const result = createElevatorSchema.safeParse({
    buildingId: PLACEHOLDER_ID,
    externalRef: key || null,
    kind: kind ?? "passenger_elevator",
    entrance: raw.entrance ?? null,
    registrationNo: raw.registration_no ?? null,
    manufacturer: raw.manufacturer ?? null,
    model: raw.model ?? null,
    serialNo: raw.serial_no ?? null,
    capacityKg,
    stops,
    commissionedOn,
  });
  const failed = new Set(f.errors.map((e) => e.field));
  const errors = [
    ...f.errors,
    ...(result.success ? [] : zodErrors(result.error.issues, raw)).filter(
      (e) => !failed.has(e.field),
    ),
  ];
  if (errors.length > 0 || !result.success) return { key: key || null, value: null, errors };
  const { buildingId, ...rest } = result.data;
  void buildingId; // the placeholder
  return { key, value: { ...rest, externalRef: key, buildingRef }, errors };
}

function parseContract(raw: Record<string, string>): ParsedRow<"contracts"> {
  const f = new Fields(raw);
  const number = f.required("number");
  const clientRef = f.required("client_ref");
  const kind = f.choice("kind", CONTRACT_KINDS, "servicing");
  const signedOn = f.day("signed_on", true);
  const validFrom = f.day("valid_from", true);
  const validUntil = f.day("valid_until");
  const terms = f.int("payment_terms_days");
  const policy =
    raw.idle_fee_policy === undefined ? null : f.choice("idle_fee_policy", IMPORT_IDLE_POLICIES);
  if (f.errors.length > 0) return { key: number || null, value: null, errors: f.errors };
  const result = createContractSchema.safeParse({
    clientId: PLACEHOLDER_ID,
    kind,
    number,
    signedOn,
    validFrom,
    validUntil,
    paymentTermsDays: terms ?? undefined,
    idleFeePolicy: policy ?? "pro_rata_calendar_days",
  });
  if (!result.success) {
    return {
      key: number,
      value: null,
      errors: zodErrors(result.error.issues, raw, {
        validUntil: "valid_until",
        paymentTermsDays: "payment_terms_days",
      }),
    };
  }
  const value: ContractRow = {
    number: result.data.number,
    clientRef,
    kind: result.data.kind,
    signedOn: result.data.signedOn,
    validFrom: result.data.validFrom,
    validUntil: result.data.validUntil,
    paymentTermsDays: result.data.paymentTermsDays,
    idleFeePolicy: policy,
  };
  return { key: number, value, errors: [] };
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

function parseUnit(raw: Record<string, string>): ParsedRow<"units"> {
  const f = new Fields(raw);
  const contractNumber = f.required("contract_number");
  const elevatorRef = f.required("elevator_ref");
  const coverageFrom = f.day("coverage_from", true);
  const coverageUntil = f.day("coverage_until");
  const key = contractNumber && elevatorRef ? `${contractNumber}|${elevatorRef}` : null;
  let monthlyFeeBani: bigint | null = null;
  if (raw.monthly_fee !== undefined) {
    monthlyFeeBani = parseMoney(raw.monthly_fee);
    if (monthlyFeeBani === null || monthlyFeeBani < 0n) {
      f.errors.push({ field: "monthly_fee", code: "money" });
    }
  }
  let feeFromMonth = coverageFrom?.slice(0, 7) ?? "";
  if (raw.fee_from_month !== undefined) {
    const text = raw.fee_from_month;
    const month = MONTH.test(text) ? text : parseDay(text)?.slice(0, 7);
    if (!month) f.errors.push({ field: "fee_from_month", code: "month" });
    else feeFromMonth = month;
  }
  if (coverageFrom && coverageUntil && coverageUntil < coverageFrom) {
    f.errors.push({ field: "coverage_until", code: "until_before_from" });
  }
  if (f.errors.length > 0) return { key, value: null, errors: f.errors };
  const check = attachElevatorSchema.safeParse({
    contractId: PLACEHOLDER_ID,
    elevatorId: PLACEHOLDER_ID,
    coverageFrom,
    coverageUntil,
  });
  if (!check.success) {
    return { key, value: null, errors: zodErrors(check.error.issues, raw) };
  }
  return {
    key,
    value: {
      contractNumber,
      elevatorRef,
      coverageFrom: coverageFrom!,
      coverageUntil,
      monthlyFeeBani: monthlyFeeBani,
      feeFromMonth,
    },
    errors: [],
  };
}

const PARSERS: { [S in SheetKey]: (raw: Record<string, string>) => ParsedRow<S> } = {
  clients: parseClient,
  buildings: parseBuilding,
  elevators: parseElevator,
  contracts: parseContract,
  units: parseUnit,
};

/** Checks one row on its own; references to other rows are checked by the planner. */
export function parseImportRow<S extends SheetKey>(
  sheet: S,
  raw: Record<string, string>,
): ParsedRow<S> {
  return PARSERS[sheet](raw);
}
