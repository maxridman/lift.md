/**
 * Which invoices may leave (ADR-054), pure, shared by the services and the
 * screen. Sending may retry a failed upload: the worker searches e-Factura
 * first. A manual export may not when an earlier post had no definite
 * answer, because the draft may already exist there.
 */
export interface OutgoingInvoice {
  status: string;
  lines: number;
  submission: { state: string; postedUnconfirmed: boolean } | null;
}

export function canSend(i: OutgoingInvoice): boolean {
  return (
    i.status === "approved" && i.lines > 0 && (!i.submission || i.submission.state === "failed")
  );
}

export function canExport(i: OutgoingInvoice): boolean {
  return canSend(i) && !i.submission?.postedUnconfirmed;
}
