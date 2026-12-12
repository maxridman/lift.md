import { compare } from "./canonical";
import type { Bani, StatementLineDraft, StatementResult, VatTreatment } from "./types";

/**
 * One e-Factura invoice from a client's statements for a month (ADR-049).
 * Fee lines with the same unit price and VAT rule become one line with a
 * quantity (five lifts at one price: quantity 5); a lift billed a different
 * amount (stopped part of the month) gets its own line. Parts keep a line
 * each (they differ in name and unit, so ADR-049's grouping is narrowed to
 * fees). Lines at 0 lei stay on the statement but are left off the invoice
 * (a lift stopped all month). Amounts are sums of the statement lines, so
 * the invoice total is the sum of the statement totals by construction.
 */
export interface InvoiceStatement {
  statementId: string;
  result: StatementResult;
}

export interface InvoiceLineDraft {
  lineNo: number;
  kind: StatementLineDraft["kind"];
  description: string;
  quantity: string;
  unit: string;
  unitPriceBani: Bani;
  netBani: Bani;
  vatRuleId: string;
  vatTreatment: VatTreatment;
  vatRateBp: number;
  vatBani: Bani;
  totalBani: Bani;
  /** The statement lines it covers: statement id and line number. */
  sources: { statementId: string; lineNo: number }[];
}

export interface InvoiceDraft {
  lines: InvoiceLineDraft[];
  netBani: Bani;
  vatBani: Bani;
  totalBani: Bani;
  statementIds: string[];
}

export function buildInvoice(
  period: { year: number; month: number },
  statements: readonly InvoiceStatement[],
): InvoiceDraft {
  const ordered = [...statements].sort((a, b) => compare(a.statementId, b.statementId));
  if (new Set(ordered.map((s) => s.statementId)).size !== ordered.length) {
    throw new RangeError("a statement is on the invoice twice");
  }
  const fees = new Map<string, Omit<InvoiceLineDraft, "lineNo">>();
  const parts: Omit<InvoiceLineDraft, "lineNo">[] = [];
  const monthLabel = `${String(period.month).padStart(2, "0")}.${period.year}`;

  for (const { statementId, result } of ordered) {
    for (const line of result.lines) {
      if (line.vatRuleId === null || line.vatTreatment === null) {
        throw new RangeError(`statement ${statementId} line ${line.lineNo} has no VAT rule`);
      }
      if (line.netBani === 0n) continue;
      const source = { statementId, lineNo: line.lineNo };
      if (line.kind === "service_fee") {
        const key = `${line.unitPriceBani}|${line.vatRuleId}`;
        const group = fees.get(key);
        if (group) {
          group.quantity = String(BigInt(group.quantity) + 1n);
          group.netBani += line.netBani;
          group.vatBani += line.vatBani;
          group.totalBani += line.totalBani;
          group.sources.push(source);
        } else {
          fees.set(key, {
            kind: "service_fee",
            description: `Deservirea tehnică a ascensoarelor, ${monthLabel}`,
            quantity: "1",
            unit: line.unit,
            unitPriceBani: line.unitPriceBani,
            netBani: line.netBani,
            vatRuleId: line.vatRuleId,
            vatTreatment: line.vatTreatment,
            vatRateBp: line.vatRateBp,
            vatBani: line.vatBani,
            totalBani: line.totalBani,
            sources: [source],
          });
        }
      } else {
        parts.push({
          kind: "spare_part",
          description: line.description,
          quantity: line.quantity,
          unit: line.unit,
          unitPriceBani: line.unitPriceBani,
          netBani: line.netBani,
          vatRuleId: line.vatRuleId,
          vatTreatment: line.vatTreatment,
          vatRateBp: line.vatRateBp,
          vatBani: line.vatBani,
          totalBani: line.totalBani,
          sources: [source],
        });
      }
    }
  }

  const feeLines = [...fees.values()].sort(
    (a, b) =>
      (a.unitPriceBani < b.unitPriceBani ? 1 : a.unitPriceBani > b.unitPriceBani ? -1 : 0) ||
      compare(a.vatRuleId, b.vatRuleId),
  );
  const lines = [...feeLines, ...parts].map((l, i) => ({ ...l, lineNo: i + 1 }));
  const sum = (pick: (l: InvoiceLineDraft) => Bani) => lines.reduce((acc, l) => acc + pick(l), 0n);
  return {
    lines,
    netBani: sum((l) => l.netBani),
    vatBani: sum((l) => l.vatBani),
    totalBani: sum((l) => l.totalBani),
    statementIds: ordered.map((s) => s.statementId),
  };
}
