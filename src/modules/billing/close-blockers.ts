/** What still keeps a month from closing (M2 phase 9); pure, safe for client components. */
export interface CloseBlockers {
  drafts: number;
  flagged: number;
  notSent: number;
  draftInvoices: number;
  invoicesNotSent: number;
}

export function closeBlocked(b: CloseBlockers): boolean {
  return b.drafts + b.flagged + b.notSent + b.draftInvoices + b.invoicesNotSent > 0;
}
