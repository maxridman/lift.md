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
