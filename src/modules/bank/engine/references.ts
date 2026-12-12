/*
 * References a client writes in the payment purpose (ADR-057). Pure. From the
 * FinComBank exports: e-Factura numbers ("EBO478701672", "Nr.EBO 472403310",
 * "EBN346798197"), our statement numbers (SW-YYYY-NNNNN), contract numbers
 * ("Contract Nr.456", "CONTRACT NR 2953") and "f/n" (no invoice number).
 */

export interface References {
  /** e-Factura series and number as `SERIA:digits` (leading zeros dropped). */
  efactura: string[];
  /** Our statement numbers, `SW-YYYY-NNNNN`. */
  statements: string[];
  /** Contract numbers as written. */
  contracts: string[];
  /** The client said there is no invoice number ("f/n", "fara numar"). */
  noNumber: boolean;
}

const unique = (values: string[]) => [...new Set(values)];

export function efacturaKey(seria: string, number: string): string {
  return `${seria.toUpperCase()}:${number.replace(/^0+(?=\d)/, "")}`;
}

export function statementKey(number: string): string {
  const m = /^SW-(\d{4})-(\d+)$/i.exec(number.trim());
  return m ? `SW-${m[1]}-${m[2]!.padStart(5, "0")}` : number.trim().toUpperCase();
}

export function extractReferences(purpose: string | undefined): References {
  const text = purpose ?? "";
  const efactura = [...text.matchAll(/(?<![A-Za-z])(E[A-Za-z]{2})\s?(\d{5,12})(?!\d)/g)].map((m) =>
    efacturaKey(m[1]!, m[2]!),
  );
  const statements = [...text.matchAll(/(?<![A-Za-z])SW[-\s]?(\d{4})[-\s](\d{1,6})(?!\d)/gi)].map(
    (m) => statementKey(`SW-${m[1]}-${m[2]}`),
  );
  const contracts = [
    ...text.matchAll(/contract(?:ului|ul)?\s*(?:nr\.?|№)?\s*([A-Za-z0-9][A-Za-z0-9/-]{0,29})/gi),
  ]
    .map((m) => m[1]!)
    .filter((n) => /\d/.test(n) && n.toLowerCase() !== "din");
  return {
    efactura: unique(efactura),
    statements: unique(statements),
    contracts: unique(contracts),
    noNumber: /(?<![A-Za-z])f\s?\/\s?n(?![A-Za-z])|fara\s+num[aă]r/i.test(text),
  };
}
