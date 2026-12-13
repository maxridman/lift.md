import type { XmlSource } from "../db/efactura";
import { type EFacturaInvoice, invoiceProblems } from "./xml";

/**
 * From an invoice and the parties frozen into its statements at approval to
 * the e-Factura document (pure). The TVA attribute is the VAT rule's
 * `efactura_vat_code` when the accountant set one; otherwise the rate in
 * percent, and "-" for exempt lines until the spike confirms the code (OQ-04).
 */
const ROW_CODE: Record<string, string> = {
  service_fee: "DT",
  spare_part: "PS",
  manual: "LS",
  // Installation work billed from a sales-contract milestone (M8); confirmed with the OQ-04 spike.
  project_work: "LM",
};

export function vatAttribute(line: {
  vatCode: string | null;
  vatTreatment: string;
  vatRateBp: number;
}): string {
  if (line.vatCode) return line.vatCode;
  if (line.vatTreatment === "exempt") return "-";
  const whole = Math.trunc(line.vatRateBp / 100);
  const rest = line.vatRateBp % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, "0").replace(/0$/, "")}`;
}

/** "1.000" -> "1", "2.500" -> "2.5": the shortest exact decimal. */
function quantityText(value: string): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}

export function toEFacturaInvoice(source: XmlSource): EFacturaInvoice {
  const supplier = source.document?.supplier ?? {};
  const client = source.document?.client ?? {};
  return {
    externalId: source.id,
    deliveryDate: source.issueDate ?? "",
    supplier: {
      idno: supplier.idno ?? "",
      title: supplier.legalName ?? "",
      address: supplier.legalAddress ?? "",
      account: supplier.iban ? { iban: supplier.iban, bankName: supplier.bankName ?? null } : null,
    },
    buyer: {
      idno: client.idno ?? "",
      title: client.legalName ?? "",
      address: client.legalAddress ?? "",
      account: null,
    },
    rows: source.lines.map((l) => ({
      code: ROW_CODE[l.kind] ?? "LS",
      name: l.description,
      unit: l.unit,
      quantity: quantityText(l.quantity),
      unitPriceBani: l.unitPriceBani,
      netBani: l.netBani,
      tva: vatAttribute(l),
      vatBani: l.vatBani,
      totalBani: l.totalBani,
    })),
  };
}

/** Problems that keep an invoice out of e-Factura, adding a missing delivery date. */
export function mappingProblems(invoice: EFacturaInvoice): string[] {
  const problems = invoiceProblems(invoice);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(invoice.deliveryDate)) problems.push("delivery_date");
  if (!invoice.supplier.title || !invoice.supplier.address) problems.push("supplier_details");
  if (!invoice.buyer.title || !invoice.buyer.address) problems.push("buyer_details");
  return problems;
}
