import { XMLBuilder } from "fast-xml-parser";

import { toDecimalLei } from "@/platform/money";

/**
 * The e-Factura invoice document (ADR-054), pure. Built from the official
 * SFS integration guides (semi-automated, 2025; fully automated, 2020):
 * `Documents/Document/SupplierInfo` with the supplier, buyer and
 * `Merchandises/Row` lines, and `AdditionalInformation/id` carrying our
 * invoice id, which `SearchInvoices` finds again as `APIeInvoiceId`. That id
 * is what lets a retry check first whether an earlier attempt already made
 * the draft. SFS publishes no XSD; `invoice.xsd` next to this file is our
 * stand-in, to be replaced by the official one at the test-server spike.
 * Exempt-VAT codes stay data (OQ-04).
 */
export interface EFacturaParty {
  idno: string;
  title: string;
  address: string;
  /** IBAN and bank name, when known. */
  account?: { iban: string; bankName: string | null } | null;
}

export interface EFacturaRow {
  code: string;
  name: string;
  unit: string;
  /** Decimal text with up to 3 places, for example "1" or "2.500". */
  quantity: string;
  unitPriceBani: bigint;
  netBani: bigint;
  /** The TVA attribute as e-Factura expects it: a rate such as "20" or an exempt code. */
  tva: string;
  vatBani: bigint;
  totalBani: bigint;
}

export interface EFacturaInvoice {
  /** Our invoice id, echoed back by SearchInvoices as APIeInvoiceId. */
  externalId: string;
  /** YYYY-MM-DD. */
  deliveryDate: string;
  supplier: EFacturaParty;
  buyer: EFacturaParty;
  rows: readonly EFacturaRow[];
}

/** e-Factura accepts at most this many invoices per PostInvoices call (our batch size). */
export const EFACTURA_BATCH = 20;

/** Legal entity (guide: TaxpayerType 1). Every lift.md client is a company. */
const LEGAL_ENTITY = "1";

const builder = new XMLBuilder({
  attributeNamePrefix: "@_",
  ignoreAttributes: false,
  format: true,
  indentBy: "  ",
  suppressEmptyNode: true,
  processEntities: true,
});

/** Characters XML 1.0 forbids (control codes) would make the whole batch unreadable. */
const NOT_XML = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;
const clean = (value: string) => value.replace(NOT_XML, "");

function party(p: EFacturaParty) {
  return {
    "@_IDNO": p.idno,
    "@_Title": clean(p.title),
    "@_Address": clean(p.address),
    "@_TaxpayerType": LEGAL_ENTITY,
    ...(p.account
      ? {
          BankAccount: {
            "@_Account": clean(p.account.iban),
            ...(p.account.bankName ? { "@_BranchTitle": clean(p.account.bankName) } : {}),
          },
        }
      : {}),
  };
}

const QUANTITY = /^(?:0|[1-9]\d{0,8})(?:\.\d{1,3})?$/;

/** Why an invoice can't be written; checked before anything is sent or exported. */
export function invoiceProblems(invoice: EFacturaInvoice): string[] {
  const problems: string[] = [];
  if (!/^\d{13}$/.test(invoice.supplier.idno)) problems.push("supplier_idno");
  if (!/^\d{13}$/.test(invoice.buyer.idno)) problems.push("buyer_idno");
  if (invoice.rows.length === 0) problems.push("no_rows");
  for (const row of invoice.rows) {
    if (!QUANTITY.test(row.quantity) || Number(row.quantity) <= 0) problems.push("quantity");
    if (row.netBani <= 0n || row.vatBani < 0n || row.totalBani !== row.netBani + row.vatBani) {
      problems.push("amounts");
    }
    if (row.tva.length === 0) problems.push("tva");
  }
  return [...new Set(problems)];
}

/** The XML body of PostInvoices (and of the manual export) for up to a batch of invoices. */
export function buildInvoicesXml(invoices: readonly EFacturaInvoice[]): string {
  if (invoices.length === 0) throw new Error("no invoices to write");
  for (const invoice of invoices) {
    const problems = invoiceProblems(invoice);
    if (problems.length > 0) {
      throw new Error(`invoice ${invoice.externalId} is not writable: ${problems.join(", ")}`);
    }
  }
  const documents = invoices.map((invoice) => ({
    SupplierInfo: {
      DeliveryDate: invoice.deliveryDate,
      Supplier: party(invoice.supplier),
      Buyer: party(invoice.buyer),
      Merchandises: {
        Row: invoice.rows.map((row) => ({
          "@_Code": clean(row.code),
          "@_Name": clean(row.name),
          "@_UnitOfMeasure": clean(row.unit),
          "@_Quantity": row.quantity,
          "@_UnitPriceWithoutTVA": toDecimalLei(row.unitPriceBani),
          "@_TotalPriceWithoutTVA": toDecimalLei(row.netBani),
          "@_TVA": row.tva,
          "@_TotalTVA": toDecimalLei(row.vatBani),
          "@_TotalPrice": toDecimalLei(row.totalBani),
        })),
      },
    },
    AdditionalInformation: { id: invoice.externalId },
  }));
  const body = builder.build({ Documents: { Document: documents } }) as string;
  return `<?xml version="1.0" encoding="utf-8"?>\n${body}`;
}
