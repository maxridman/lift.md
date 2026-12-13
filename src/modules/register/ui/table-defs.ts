import { defineTableState } from "@/ui";

/*
 * URL state of the register lists, shared by the server pages (which fetch
 * the page the URL names) and the screens (which write the URL). The lists
 * are keyset-paged in one fixed order (name, internal code), so no column
 * sorts; search and filters run on the server.
 */
export const clientTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: { archived: "boolean" },
  pageSizes: [25, 50, 100, 200],
  defaultPageSize: 50,
});

export const elevatorTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: { status: "single" },
  pageSizes: [25, 50, 100, 200],
  defaultPageSize: 50,
});

/** Recent imports: one fixed page, newest first. */
export const importBatchTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [20],
  defaultPageSize: 20,
});

/** Rows of one import: errors only by default (`only=all` shows every row). */
export const importRowTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: { only: "single" },
  pageSizes: [100, 200],
  defaultPageSize: 100,
});

/** Company Search: the server's ranked hits for `q`, one page of up to 20. */
export const companySearchTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [20],
  defaultPageSize: 20,
});
