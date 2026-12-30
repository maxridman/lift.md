import { defineTableState, type QuerySpec, runQuery, type TableState } from "@/ui";

/*
 * URL state of the register lists, shared by the server pages (which load
 * the rows the URL names) and the screens (which write the URL). Clients
 * and elevators sort by any column (CRM revision 1): search and filters run
 * in SQL, then the page sorts and pages the matching rows in memory
 * (`runQuery` with the specs below).
 */
export const clientTableDef = defineTableState({
  sortable: [
    "name",
    "shortName",
    "idno",
    "buildings",
    "elevators",
    "agreement",
    "paperwork",
    "archived",
  ],
  defaultSort: [{ id: "name", desc: false }],
  filters: { archived: "boolean", agreement: "single", paperwork: "single" },
  pageSizes: [25, 50, 100, 200],
  defaultPageSize: 50,
});

export const elevatorTableDef = defineTableState({
  sortable: [
    "code",
    "serialNo",
    "address",
    "locality",
    "client",
    "kind",
    "type",
    "agreement",
    "contract",
    "fee",
    "status",
    "paperwork",
    "dispatcher",
    "ups",
  ],
  defaultSort: [{ id: "code", desc: false }],
  filters: {
    status: "single",
    agreement: "single",
    equipment: "single",
    paperwork: "single",
    dispatcher: "single",
    ups: "single",
  },
  pageSizes: [25, 50, 100, 200],
  defaultPageSize: 50,
});

/** Recent imports: one fixed page, newest first. */
export const importBatchTableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [20],
  defaultPageSize: 20,
});

/** Rows of one import: errors only by default (`only=all` shows every row). */
export const importRowTableDef = defineTableState({
  sortable: ["sheet", "row", "key", "outcome", "problems"],
  defaultSort: [],
  filters: { only: "single" },
  pageSizes: [100, 200],
  defaultPageSize: 100,
});

/** Register > Import > Contract files preview: every dropped file on one page (ADR-101). */
export const contractFilesPreviewTableDef = defineTableState({
  defaultSort: [],
  filters: { only: "single" },
  pageSizes: [2000],
  defaultPageSize: 2000,
});

/** Company Search: the server's ranked hits for `q`, one page of up to 20. */
export const companySearchTableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [20],
  defaultPageSize: 20,
});

/** Sort keys of the Clients table (search and filters already ran in SQL). */
export const clientSortSpec: QuerySpec<{
  id: string;
  legalName: string;
  shortName: string | null;
  idno: string | null;
  archived: boolean;
  buildingCount: number;
  elevatorCount: number;
  agreementKinds: string[];
  contractFileMissing: boolean;
  draftContract: boolean;
}> = {
  id: (c) => c.id,
  search: () => "",
  sort: {
    name: (c) => c.legalName,
    shortName: (c) => c.shortName,
    idno: (c) => c.idno,
    buildings: (c) => c.buildingCount,
    elevators: (c) => c.elevatorCount,
    agreement: (c) => agreementSortKey(c.agreementKinds),
    paperwork: paperworkSortKey,
    archived: (c) => c.archived,
  },
};

/** Sort keys of the Elevators table (search and filters already ran in SQL). */
export const elevatorSortSpec: QuerySpec<{
  id: string;
  internalCode: string;
  serialNo: string | null;
  dispatcherLink: boolean | null;
  dispatcherLinkType: string | null;
  ups: boolean | null;
  addressLine: string;
  entrance: string | null;
  locality: string;
  clientName: string;
  kind: string;
  buildingType: string;
  agreementKinds: string[];
  contractNumber: string | null;
  monthlyFeeBani: bigint | null;
  status: string;
  contractFileMissing: boolean;
  draftContract: boolean;
}> = {
  id: (e) => e.id,
  search: () => "",
  sort: {
    code: (e) => e.internalCode,
    serialNo: (e) => e.serialNo,
    address: (e) => `${e.addressLine} ${e.entrance ?? ""}`,
    locality: (e) => e.locality,
    client: (e) => e.clientName,
    kind: (e) => e.kind,
    type: (e) => e.buildingType,
    agreement: (e) => agreementSortKey(e.agreementKinds),
    contract: (e) => e.contractNumber,
    // Bani fit a double exactly up to 90 trillion lei.
    fee: (e) => (e.monthlyFeeBani === null ? null : Number(e.monthlyFeeBani)),
    status: (e) => e.status,
    paperwork: paperworkSortKey,
    // By type, then a link of no known type, then none; not known sorts last (null).
    dispatcher: (e) =>
      e.dispatcherLink === null ? null : e.dispatcherLink ? (e.dispatcherLinkType ?? "y") : "z",
    ups: (e) => (e.ups === null ? null : e.ups ? 0 : 1),
  },
};

/** Marked rows first, both marks before one; rows without a mark sort last (null). */
function paperworkSortKey(row: { contractFileMissing: boolean; draftContract: boolean }) {
  if (row.contractFileMissing) return row.draftContract ? 1 : 2;
  return row.draftContract ? 3 : null;
}

/** Maintenance before installation; rows with neither sort last (null). */
function agreementSortKey(kinds: readonly string[]): string | null {
  const shown = kinds.filter((k) => k === "servicing" || k === "installation");
  return shown.length
    ? shown.join(",").replace("servicing", "a").replace("installation", "b")
    : null;
}

/** Sort and page rows whose search and filters already ran in SQL. */
export function sortAndPage<T>(rows: readonly T[], state: TableState, spec: QuerySpec<T>) {
  return runQuery(rows, { ...state, q: "", filters: {} }, spec);
}
