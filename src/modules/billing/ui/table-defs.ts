import { defineTableState } from "@/ui";

/*
 * URL state of the billing lists (M2 phase 7). A month holds a few hundred
 * statements at most, so the review loads them all and filters on the
 * server page; nothing pages or sorts.
 */
export const periodTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [50],
  defaultPageSize: 50,
});

export const REVIEW_FILTERS = ["warnings", "no_vat_rule", "flagged", "changed"] as const;
export type ReviewFilter = (typeof REVIEW_FILTERS)[number];

export const reviewTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: { show: "single" },
  pageSizes: [1000],
  defaultPageSize: 1000,
});

/** Statement lines and VAT rules: one short list each. */
export const plainTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [1000],
  defaultPageSize: 1000,
});

/** Payments (M2 phase 11): the latest 200, newest first. */
export const paymentTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [200],
  defaultPageSize: 200,
});

/** Receivables: one row per client, filtered by status on the page. */
export const receivableTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: { status: "single" },
  pageSizes: [1000],
  defaultPageSize: 1000,
});

/** Open Items (CRM revision 1, remark 9): filtered by type and issue date on the page. */
export const openItemTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: { type: "single", department: "single", issued: "dateRange" },
  pageSizes: [2000],
  defaultPageSize: 2000,
});

/** Receivable types: a short managed list. */
export const receivableTypeTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [200],
  defaultPageSize: 200,
});

/** Due date deferrals: requests first, then up to 200 decided ones (ADR-085). */
export const deferralTableDef = defineTableState({
  sortable: [],
  defaultSort: [],
  filters: {},
  pageSizes: [200],
  defaultPageSize: 200,
});
