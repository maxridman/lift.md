/*
 * Bulk upload of contract files (contract-files plan, item 3). Pure, no I/O.
 *
 * Each file name starts with the contract number, then " - " and anything
 * (`708 - APC Ismail 5.pdf`). A file name cannot hold "/", so "_" stands for
 * it (`526_2 - ....pdf` is contract 526/2). Spaces around "/" and letter case
 * are ignored, as in the November acts ("261 /2"). A PDF whose name holds
 * "semnat" or "signed" becomes the contract's signed copy when the contract
 * has none yet and no earlier file of the batch claimed it. A number that two
 * contracts share once spaces and case are ignored is never matched.
 */

export type ContractFileMatch =
  | "matched"
  | "already_attached"
  | "unknown_number"
  | "ambiguous_number"
  | "no_number"
  | "duplicate_in_batch";

export interface ContractFileTarget {
  contractId: string;
  number: string;
  /** Original names of the contract's live files. */
  fileNames: readonly string[];
  hasSignedCopy: boolean;
}

export interface ContractFilePlanRow {
  /** Position in the dropped list. */
  index: number;
  name: string;
  status: ContractFileMatch;
  /** The number read from the name, as written there; null without one. */
  number: string | null;
  contractId: string | null;
  signedCopy: boolean;
}

export interface ContractFilePlan {
  rows: ContractFilePlanRow[];
  /** Distinct contracts that get at least one file. */
  contracts: number;
}

const SEPARATOR = " - ";
/** "semnat", "signed", "подписан", but not "nesemnat", "unsigned" or "неподписан". */
const SIGNED = /(?<!ne|un|не)(semnat|signed|подписан)/i;

/** The comparison key of a contract number: no spaces around "/", lower case. */
export function contractNumberKey(raw: string): string {
  return raw
    .trim()
    .replace(/\s*\/\s*/g, "/")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

/**
 * The contract number a file name starts with, or null. Before " - " any
 * number counts ("DEMO_S-0002 - ..."); a name without " - " counts only when
 * it starts with a digit ("820.pdf"), so "Contract nou.pdf" has none.
 */
export function numberFromFileName(name: string): string | null {
  const stem = name.replace(/\.[^.]*$/, "");
  const cut = stem.indexOf(SEPARATOR);
  const head = (cut === -1 ? stem : stem.slice(0, cut))
    .replace(/_/g, "/")
    .replace(/\s*\/\s*/g, "/")
    .trim();
  if (!head || /\s/.test(head)) return null;
  return cut === -1 && !/^\d/.test(head) ? null : head;
}

function isPdf(name: string): boolean {
  return /\.pdf$/i.test(name);
}

export function planContractFileUpload(
  names: readonly string[],
  contracts: readonly ContractFileTarget[],
): ContractFilePlan {
  const byNumber = new Map<string, ContractFileTarget>();
  const ambiguous = new Set<string>();
  for (const c of contracts) {
    const key = contractNumberKey(c.number);
    if (byNumber.has(key)) ambiguous.add(key);
    else byNumber.set(key, c);
  }
  const seen = new Set<string>();
  const signedTaken = new Set(contracts.filter((c) => c.hasSignedCopy).map((c) => c.contractId));
  const touched = new Set<string>();

  const rows = names.map((name, index): ContractFilePlanRow => {
    const number = numberFromFileName(name);
    const base = { index, name, number, contractId: null, signedCopy: false };
    if (number === null) return { ...base, status: "no_number" };
    if (ambiguous.has(contractNumberKey(number))) return { ...base, status: "ambiguous_number" };
    const target = byNumber.get(contractNumberKey(number));
    if (!target) return { ...base, status: "unknown_number" };
    const withTarget = { ...base, contractId: target.contractId };
    const lower = name.toLowerCase();
    if (target.fileNames.some((f) => f.toLowerCase() === lower)) {
      return { ...withTarget, status: "already_attached" };
    }
    const key = `${target.contractId}\u0000${lower}`;
    if (seen.has(key)) return { ...withTarget, status: "duplicate_in_batch" };
    seen.add(key);
    touched.add(target.contractId);
    const signedCopy = isPdf(name) && SIGNED.test(name) && !signedTaken.has(target.contractId);
    if (signedCopy) signedTaken.add(target.contractId);
    return { ...withTarget, status: "matched", signedCopy };
  });

  return { rows, contracts: touched.size };
}
