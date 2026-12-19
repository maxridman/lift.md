/**
 * Port of the tenders module (ADR-095, docs/ARCHITECTURE.md section 4.3).
 * The MTender adapter lives in src/integrations/mtender; an e-Achiziții
 * adapter can be added beside it when that system publishes an API.
 */
import type { TenderSource } from "./engine/tenders";

export interface ChangedPage {
  /** Process ids changed after the cursor, oldest first. */
  ids: readonly { ocid: string; changedAt: string }[];
  /** The cursor to ask with next; the same as given when nothing changed. */
  next: string;
}

export interface TenderFeed {
  readonly source: TenderSource;
  /** One page of the change feed after `cursor` (an ISO time). Empty `ids`: up to date. */
  listChanged(cursor: string): Promise<ChangedPage>;
  /** One process as published (the record package JSON). Throws when it can't be read. */
  getProcess(ocid: string): Promise<unknown>;
}
