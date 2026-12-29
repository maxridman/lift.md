/** What still keeps a month from closing (M2 phase 9); pure, safe for client components. */
export interface CloseBlockers {
  drafts: number;
  flagged: number;
  notSent: number;
  draftInvoices: number;
  invoicesNotSent: number;
  /** Acts with edits not sent or not decided yet (ADR-114). */
  openEdits: number;
  /**
   * Contracts due this month without a statement, or the addresses of one that
   * lack theirs (ADR-115): closing would leave them unbilled (ADR-113).
   */
  notBilled: { contractId: string; number: string; address: string | null }[];
  /** Quarterly contracts with a stop or part of this month still to decide (ADR-113). */
  undecided: { contractId: string; number: string }[];
}

export function closeBlocked(b: CloseBlockers): boolean {
  return (
    b.drafts +
      b.flagged +
      b.notSent +
      b.draftInvoices +
      b.invoicesNotSent +
      b.openEdits +
      b.notBilled.length +
      b.undecided.length >
    0
  );
}
