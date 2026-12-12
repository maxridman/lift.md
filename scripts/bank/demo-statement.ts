import { ibanCheckDigits } from "../../src/platform/iban";
import { type DemoRegister, demoIdno } from "../seed/demo-register";

/**
 * A synthetic FinComBank XML statement (M3 phase 8 demo) whose payers are
 * the fake demo register's clients (scripts/seed/demo-register.ts): some
 * quote their contract number, some only carry their IDNO, some pay half,
 * a few payers are unknown, and a few debits are ordinary expenses. No real
 * data: every name, IDNO, IBAN and id is generated, and the same input
 * always gives the same bytes (so a second upload is refused as a repeat).
 */
export interface DemoStatementOptions {
  /** The company's own account (IBAN_A); it must exist in Bank Accounts. */
  accountIban: string;
  /** First booking day, ISO (a Monday works best); five days are used. */
  from: string;
  /** The month the payments are for, e.g. "noiembrie 2026". */
  forMonth: string;
  /** Approved statements to pay exactly, quoting their number (rule 1). */
  quotes?: readonly { number: string; amountBani: bigint }[];
}

/** A valid Moldovan IBAN for a fake account number. */
export function demoIban(bank: string, n: number): string {
  const bban = `${bank}${String(n).padStart(20 - bank.length, "0")}`;
  return `MD${ibanCheckDigits("MD", bban)}${bban}`;
}

export const DEMO_OWN_IBAN = demoIban("FT", 777);

interface Row {
  credit: boolean;
  amountBani: bigint;
  name: string;
  idno: string;
  iban: string;
  bic: string;
  purpose: string;
}

const xmlAttr = (v: string) =>
  v
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

function addDays(iso: string, days: number): Date {
  const d = new Date(`${iso}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(iso) ||
    Number.isNaN(d.getTime()) ||
    d.toISOString().slice(0, 10) !== iso
  ) {
    throw new Error(`not a date: ${iso}`);
  }
  d.setUTCDate(d.getUTCDate() + days);
  return d;
}
const two = (n: number) => String(n).padStart(2, "0");
const yymmdd = (d: Date) =>
  `${two(d.getUTCFullYear() % 100)}${two(d.getUTCMonth() + 1)}${two(d.getUTCDate())}`;
const ddmmyyyy = (d: Date) =>
  `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;

/** The client's monthly total in bani: unit fees, plus 20% VAT for commercial clients. */
function monthlyBani(register: DemoRegister, clientRef: string): bigint {
  const contract = register.contracts.find((c) => c.client_ref === clientRef)!;
  const net = register.units
    .filter((u) => u.contract_number === contract.number)
    .reduce((sum, u) => sum + BigInt(String(u.monthly_fee).replace(".", "")), 0n);
  const client = register.clients.find((c) => c.external_ref === clientRef)!;
  return client.legal_form === "SRL" ? (net * 120n) / 100n : net;
}

export function demoStatementXml(register: DemoRegister, opts: DemoStatementOptions): string {
  if (register.clients.length < 21) throw new Error("the demo register is too small");
  const rows: Row[] = [];
  const client = (i: number) => register.clients[i]!;
  const contractOf = (ref: string) =>
    String(register.contracts.find((c) => c.client_ref === ref)!.number);
  const payer = (i: number) => ({
    name: String(client(i).legal_name),
    idno: String(client(i).idno),
    iban: demoIban("AG", 5000 + i),
    bic: "AGRNMD2X",
  });

  // Quote the contract: identified by contract number and IDNO.
  for (let i = 0; i < 10; i += 1) {
    const ref = String(client(i).external_ref);
    rows.push({
      credit: true,
      amountBani: monthlyBani(register, ref),
      ...payer(i),
      purpose: `Achitare deservire ascensoare cf. contract nr. ${contractOf(ref)} pentru ${opts.forMonth}`,
    });
  }
  // Only the payer's fiscal code identifies them.
  for (let i = 10; i < 18; i += 1) {
    rows.push({
      credit: true,
      amountBani: monthlyBani(register, String(client(i).external_ref)),
      ...payer(i),
      purpose: `Plata pentru servicii ${opts.forMonth}`,
    });
  }
  // Partial payments.
  for (let i = 18; i < 21; i += 1) {
    rows.push({
      credit: true,
      amountBani: monthlyBani(register, String(client(i).external_ref)) / 2n,
      ...payer(i),
      purpose: `Plata partiala, ${opts.forMonth}`,
    });
  }
  // Unknown payers (fiscal codes outside the register).
  for (let k = 1; k <= 3; k += 1) {
    rows.push({
      credit: true,
      amountBani: 150_000n * BigInt(k),
      name: `Necunoscut Demo ${k} SRL`,
      idno: demoIdno(9000 + k),
      iban: demoIban("MO", 9000 + k),
      bic: "MOBBMD22",
      purpose: k === 3 ? "Avans conform ofertei" : "Plata",
    });
  }
  // Exact payments quoting an approved statement number (rule 1 matches them).
  (opts.quotes ?? []).forEach((q, k) =>
    rows.push({
      credit: true,
      amountBani: q.amountBani,
      name: `Platitor Demo ${k + 1}`,
      idno: demoIdno(9200 + k),
      iban: demoIban("EX", 9200 + k),
      bic: "EXMMMD22",
      purpose: `Plata conform actului ${q.number}`,
    }),
  );
  // Ordinary expenses.
  const expenses: [bigint, string, string][] = [
    [2_500n, "Comision bancar", "Comision deservire cont"],
    [1_250_000n, "Demo Imobil Chirie SRL", "Chirie oficiu decembrie 2026"],
    [480_000n, "Demo Petrol SRL", "Combustibil conform facturii"],
    [930_000n, "Demo Piese Lift SRL", "Piese de schimb ascensoare"],
  ];
  expenses.forEach(([amountBani, name, purpose], k) =>
    rows.push({
      credit: false,
      amountBani,
      name,
      idno: demoIdno(9100 + k),
      iban: demoIban("VI", 9100 + k),
      bic: "VICBMD2X",
      purpose,
    }),
  );

  const first = addDays(opts.from, 0);
  const last = addDays(opts.from, 4);
  const lines = rows.map((r, n) => {
    const day = addDays(opts.from, n % 5);
    const attrs: Record<string, string> = {
      BIC_A: "FTMDMD2X",
      BIC_B: r.bic,
      CORRACCOUNTNO: r.iban,
      TRANSACTIONCODE: "001",
      DOCUMENTNO: String(7000 + n),
      CURRENCYID: "MDL",
      OPERATIONTYPE: r.credit ? "1" : "0",
      DOCUMENTDATE: yymmdd(day),
      AMOUNT: r.amountBani.toString(),
      POSTINGDATE: yymmdd(day),
      CORRFISCALCODE: r.idno,
      CORRSNAME: r.name,
      DETAILSOFPAYMENT: r.purpose,
      DOCUMENTID: `${yymmdd(first)}${String(n + 1).padStart(4, "0")}`,
      SUMMAEQ: r.amountBani.toString(),
      IBAN_A: opts.accountIban,
      IBAN_B: r.iban,
    };
    const text = Object.entries(attrs)
      .map(([k, v]) => `${k}="${xmlAttr(v)}"`)
      .join(" ");
    return `  <ROW ${text}/>`;
  });
  return [
    `<?xml version="1.0" encoding="utf-8"?>`,
    `<ROWDATA BEGINDATE="${ddmmyyyy(first)}" ENDDATE="${ddmmyyyy(last)}">`,
    ...lines,
    `</ROWDATA>`,
    "",
  ].join("\n");
}
