/**
 * Parsers for one row of the ASP company register (sheet `Company`). Pure:
 * no I/O, no clock. A cell that doesn't parse never throws; it yields a
 * warning and the raw text is kept by the caller.
 */
import { checkIdno } from "@/platform/idno";

import { foldText } from "./normalize";

// ---------- headers and snapshot date ----------

/** The 11 columns of sheet `Company`, in file order. */
export const COMPANY_HEADERS = [
  "IDNO/ Cod fiscal",
  "Data înregistrării",
  "Denumirea completă",
  "Forma org./jurid.",
  "Adresa",
  "Codul unităţii administrativ-teritoriale (CUATM)",
  "Lista conducătorilor (cu indicarea rolurilor)",
  "Lista fondatorilor (cu indicarea cotei părţi în capitalul social %)",
  "Genuri de activitate nelicentiate",
  "Genuri de activitate licentiate",
  "Data lichidării",
] as const;

export type CompanyHeader = (typeof COMPANY_HEADERS)[number];

/** Header comparison ignores case, diacritics (ţ or ț) and spacing. */
function headerKey(text: string): string {
  return foldText(text).replace(/ /g, "");
}

/**
 * Maps header names to column indexes. Returns the missing headers, so the
 * import can reject a changed file before writing anything.
 */
export function mapHeaders(cells: readonly unknown[]): {
  index: Partial<Record<CompanyHeader, number>>;
  missing: CompanyHeader[];
} {
  const byKey = new Map<string, number>();
  cells.forEach((cell, i) => {
    if (typeof cell === "string") byKey.set(headerKey(cell), i);
  });
  const index: Partial<Record<CompanyHeader, number>> = {};
  const missing: CompanyHeader[] = [];
  for (const header of COMPANY_HEADERS) {
    const i = byKey.get(headerKey(header));
    if (i === undefined) missing.push(header);
    else index[header] = i;
  }
  return { index, missing };
}

/** "starea pînă la 07.12.2026" (row 1) becomes "2026-12-07"; else null. */
export function parseSnapshotTitle(title: unknown): string | null {
  if (typeof title !== "string") return null;
  const m = /(\d{2})\.(\d{2})\.(\d{4})/.exec(title);
  return m ? isoDate(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

// ---------- cells ----------

function isoDate(y: number, m: number, d: number): string | null {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return null;
  }
  return date.toISOString().slice(0, 10);
}

/** A register date: an Excel date (read as UTC midnight) or "dd.mm.yyyy". */
export function parseRegisterDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return isoDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  if (typeof value === "string") {
    const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\s*$/.exec(value);
    if (m) return isoDate(Number(m[3]), Number(m[2]), Number(m[1]));
    const iso = /^\s*(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  }
  return null;
}

/** Trimmed text of a cell, or null when empty. */
export function cellText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = (typeof value === "string" ? value : String(value)).trim();
  return text === "" ? null : text;
}

export type CompanyCode =
  | { kind: "idno"; idno: string; checkDigitOk: boolean }
  | { kind: "legacy"; code: string }
  | { kind: "none" };

/**
 * The IDNO cell is mostly a number, sometimes text. Thirteen digits is an
 * IDNO (a wrong check digit is kept and flagged: it is the state's data);
 * 1 to 12 digits is a legacy code; anything else is no code.
 */
export function parseCompanyCode(value: unknown): CompanyCode {
  let digits: string | null = null;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    digits = String(value);
  } else if (typeof value === "string") {
    const compact = value.replace(/\s+/g, "");
    if (/^\d+$/.test(compact)) digits = compact;
  }
  if (digits === null) return { kind: "none" };
  if (digits.length === 13) {
    return { kind: "idno", idno: digits, checkDigitOk: checkIdno(digits) === "ok" };
  }
  if (digits.length <= 12) return { kind: "legacy", code: digits };
  return { kind: "none" };
}

// ---------- leaders ----------

export type LeaderRole =
  | "administrator"
  | "liquidator"
  | "insolvency_administrator"
  | "provisional_administrator"
  | "other";

export interface Leader {
  name: string;
  role: LeaderRole;
  /** The role as written in the register, for display. */
  roleText: string;
}

function leaderRole(roleText: string): LeaderRole {
  const key = foldText(roleText);
  if (key === "administrator") return "administrator";
  if (key === "lichidator") return "liquidator";
  if (key.includes("insolvabilitate")) return "insolvency_administrator";
  if (key === "administrator provizoriu") return "provisional_administrator";
  return "other";
}

const MISSING_DATA = "datele lipsesc";

/**
 * `NAME [Role], NAME [Role]`. Entries without a closing bracket are left out
 * and reported, so one broken entry doesn't lose the others.
 */
export function parseLeaders(value: unknown): { leaders: Leader[]; unparsed: boolean } {
  const text = cellText(value);
  if (text === null || foldText(text) === MISSING_DATA) return { leaders: [], unparsed: false };
  const leaders: Leader[] = [];
  const re = /([^[\],]+?)\s*\[([^[\]]+)\]/g;
  let rest = text;
  for (const m of text.matchAll(re)) {
    const name = m[1]!.trim();
    const roleText = m[2]!.trim();
    rest = rest.replace(m[0], "");
    if (name === "" || foldText(name) === MISSING_DATA) continue;
    leaders.push({ name, role: leaderRole(roleText), roleText });
  }
  const leftover = /[\p{L}\p{N}]/u.test(rest);
  return { leaders, unparsed: leftover };
}

// ---------- founders ----------

export interface Founder {
  name: string;
  /** Share in basis points (50,00 % = 5000); integer, never a float. */
  shareBp: number | null;
}

/**
 * "12,5" or "12.50" percent to basis points, rounding half up on the third
 * decimal, using integers only.
 */
export function percentToBasisPoints(text: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d+))?$/.exec(text.trim());
  if (!m) return null;
  const frac = (m[2] ?? "").padEnd(3, "0");
  let bp = Number(m[1]) * 100 + Number(frac.slice(0, 2));
  if (Number(frac[2]) >= 5) bp += 1;
  return bp <= 10_000 ? bp : null;
}

/**
 * `NAME (50,00%), NAME (50,00%)`, or names only (`NAME, NAME`, most rows of
 * the real file). Some cells are long free text (collective associates,
 * nested lists); what doesn't match is reported as unparsed.
 */
export function parseFounders(value: unknown): { founders: Founder[]; unparsed: boolean } {
  const text = cellText(value);
  if (text === null || foldText(text) === MISSING_DATA) return { founders: [], unparsed: false };
  // Most rows list names only, without shares: "NAME, NAME".
  if (!/%\s*\)/.test(text)) {
    const names = text
      .split(",")
      .map((n) => n.trim())
      .filter((n) => n !== "");
    return {
      founders: names.map((name) => ({ name, shareBp: null })),
      unparsed: names.some((n) => /[;:()[\]]/.test(n)),
    };
  }
  const founders: Founder[] = [];
  const re = /([^,()]+?)\s*\(\s*(\d{1,3}(?:[.,]\d+)?)\s*%\s*\)/g;
  let rest = text;
  for (const m of text.matchAll(re)) {
    rest = rest.replace(m[0], "");
    const share = percentToBasisPoints(m[2]!);
    founders.push({ name: m[1]!.trim(), shareBp: share });
  }
  const leftover = /[\p{L}\p{N}]/u.test(rest);
  // A ";" or ":" in a name means a nested list swallowed into one entry.
  const suspect = founders.some((f) => f.shareBp === null || /[;:]/.test(f.name));
  // (A share cell that failed to parse is null here, unlike the names-only form above.)
  return { founders, unparsed: leftover || suspect };
}

// ---------- activities and status ----------

/** Comma- or semicolon-separated activity codes, trimmed, without repeats. */
export function parseCodeList(value: unknown): string[] {
  const text = cellText(value);
  if (text === null) return [];
  const codes = text
    .split(/[,;]/)
    .map((c) => c.trim())
    .filter((c) => c !== "");
  return [...new Set(codes)];
}

export type CompanyStatus = "active" | "in_liquidation" | "insolvent" | "liquidated";

/**
 * Derived from the register, in this order: a liquidation date, then an
 * insolvency or provisional administrator, then a liquidator. It is what the
 * register says, not a legal finding; the UI shows the raw role too.
 */
export function deriveStatus(
  liquidatedOn: string | null,
  leaders: readonly Leader[],
): CompanyStatus {
  if (liquidatedOn !== null) return "liquidated";
  const roles = new Set(leaders.map((l) => l.role));
  if (roles.has("insolvency_administrator") || roles.has("provisional_administrator")) {
    return "insolvent";
  }
  if (roles.has("liquidator")) return "in_liquidation";
  return "active";
}

// ---------- lookup sheets ----------

export interface ActivityCodeRow {
  licensed: boolean;
  code: string;
  /** CAEM version (1 or 2) for unlicensed activities; 0 for licensed ones. */
  version: number;
  name: string;
}

/**
 * Column positions of a lookup sheet from its header row. Unlicensed:
 * `ID, Denumire, Cod CAEM, Versiunea CAEM`; licensed: `ID, Denumire`.
 * Companies cite unlicensed activities by CAEM code, licensed ones by ID.
 */
export function lookupColumns(
  header: readonly unknown[],
  licensed: boolean,
): { code: number; name: number; version: number | null } | null {
  const keys = header.map((h) => (typeof h === "string" ? foldText(h) : ""));
  const find = (test: (k: string) => boolean) => {
    const i = keys.findIndex(test);
    return i === -1 ? null : i;
  };
  const name = find((k) => k.startsWith("denumire"));
  const code = licensed ? find((k) => k === "id") : find((k) => k.startsWith("cod caem"));
  const version = licensed ? null : find((k) => k.startsWith("versiunea"));
  if (name === null || code === null) return null;
  return { code, name, version };
}

export function toActivityCode(
  cells: readonly unknown[],
  columns: { code: number; name: number; version: number | null },
  licensed: boolean,
): ActivityCodeRow | null {
  const code = cellText(cells[columns.code]);
  const name = cellText(cells[columns.name]);
  if (code === null || name === null) return null;
  const v = columns.version === null ? 0 : Number(cells[columns.version]);
  return { licensed, code, version: Number.isInteger(v) ? v : 0, name };
}
