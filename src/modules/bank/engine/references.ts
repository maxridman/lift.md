/*
 * References a client writes in the payment purpose (ADR-057). Pure. From the
 * FinComBank exports: e-Factura numbers ("EBO478701672", "Nr.EBO 472403310",
 * "EBN346798197"), our statement numbers (SW-YYYY-NNNNN), contract numbers
 * ("Contract Nr.456", "CONTRACT NR 2953", "договор № 12", upper-cased) and
 * "f/n", "б/н", "fără număr" (no invoice number).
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
  // e-Factura series of the "EB?" family seen in client payments (EBO, EBN).
  const efactura = [...text.matchAll(/(?<!\p{L})(EB\p{L})\s?(\d{5,12})(?!\d)/giu)].map((m) =>
    efacturaKey(m[1]!, m[2]!),
  );
  const statements = [...text.matchAll(/(?<!\p{L})SW[-\s]?(\d{4})[-\s](\d{1,6})(?!\d)/giu)].map(
    (m) => statementKey(`SW-${m[1]}-${m[2]}`),
  );
  const contracts = [
    ...text.matchAll(
      /(?<!\p{L})(?:contract(?:ului|ul)?|договор(?:а|у)?)(?!\p{L})\s*(?:nr\.?|№)?\s*([\p{L}\d][\p{L}\d/-]{0,29})/giu,
    ),
  ]
    .map((m) => m[1]!.toUpperCase())
    .filter((n) => /\d/.test(n));
  return {
    efactura: unique(efactura),
    statements: unique(statements),
    contracts: unique(contracts),
    noNumber:
      /(?<!\p{L})(?:f\s?\/\s?n|б\s?\/\s?н)(?!\p{L})|f[aă]r[aă]\s+num[aă]r|без\s+номера/iu.test(
        text,
      ),
  };
}
