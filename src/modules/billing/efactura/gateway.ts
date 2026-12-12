/**
 * The e-Factura port (ADR-054, docs/ARCHITECTURE.md section 4.3). Adapters:
 * `src/integrations/efactura/soap.ts` (SFS SOAP service) and `fake.ts`
 * (in memory, scripted timeouts), which match it structurally (adapters
 * import no module). Only the worker calls it; a request never waits on
 * e-Factura.
 */

/** Invoice statuses as the SFS guide numbers them (InvoiceStatus). */
export const EFACTURA_STATUS = {
  draft: 0,
  signedBySupplier: 1,
  refusedByBuyer: 2,
  acceptedByBuyer: 3,
  cancelledBySupplier: 5,
  archived: 6,
  sentToBuyer: 7,
  signedByBuyer: 8,
  transported: 10,
} as const;

export interface EFacturaRef {
  seria: string;
  number: string;
}

export interface FoundInvoice extends EFacturaRef {
  /** Our invoice id, sent as AdditionalInformation/id. */
  externalId: string;
  status: number;
}

export type PostResult =
  /** e-Factura took the batch; which drafts exist is then checked by search. */
  | { accepted: true }
  /** e-Factura refused the batch (invalid XML, processing error): nothing was created. */
  | { accepted: false; message: string };

export interface EFacturaGateway {
  readonly mode: "soap" | "fake";
  /**
   * Posts unsigned drafts. Any throw means the outcome is unknown (timeout,
   * connection lost, a fault): the caller searches before trying again. Only
   * an explicit refusal says nothing was created.
   */
  post(xml: string, requestId: string): Promise<PostResult>;
  /** Finds drafts made from our invoice ids (SearchInvoices by APIeInvoiceId). */
  findByExternalIds(ids: readonly string[]): Promise<FoundInvoice[]>;
  /** Current status of each known invoice; an unknown reference is left out. */
  getStatuses(refs: readonly EFacturaRef[]): Promise<(EFacturaRef & { status: number })[]>;
}

/** API user settings, from `platform.integration_credential` (provider `efactura`). */
export interface EFacturaCredentials {
  username: string;
  password: string;
  endpoint: string;
}

/** Builds the adapter for a job: the fake ignores the credentials; SOAP needs them. */
export type EFacturaGatewayFactory = {
  readonly mode: "soap" | "fake";
  create(credentials: EFacturaCredentials | null): EFacturaGateway | null;
};
