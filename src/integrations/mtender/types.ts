/**
 * The shapes the adapter serves. They match the tenders module's
 * `TenderFeed` port structurally, so this folder doesn't import the module
 * (boundaries); the composition root checks the match at compile time.
 */
export interface ChangedPage {
  ids: readonly { ocid: string; changedAt: string }[];
  next: string;
}

export interface TenderFeed {
  readonly source: "mtender";
  listChanged(cursor: string): Promise<ChangedPage>;
  getProcess(ocid: string): Promise<unknown>;
}
