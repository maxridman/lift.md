import { XMLParser } from "fast-xml-parser";

import { ibanCheckDigits } from "@/platform/iban";

/*
 * Turns a real FinComBank XML statement export into a fixture with the same
 * shape and none of the real data (M3 phase 2, docs/TESTING.md): IBANs,
 * IDNOs, names, bank line ids, document numbers and amounts are replaced
 * consistently (the same real value always gets the same fake one), and the
 * payment purpose keeps only common words, dates and e-Factura series, with
 * every other word replaced by "x" and every number by a fake of the same
 * length. A leak check refuses output that still holds any real identifier.
 * Runs locally only (`pnpm bank:anonymize <in.xml> <out.xml>`); a person
 * reviews the output before it is committed.
 */

/** Common payment words kept as written (everything else becomes "x"). */
const KEEP = new Set(
  `a achitare aascensoarelor ascensor ascensoare ascensoarelor ascensorului avans baza bancii
   chirie comision cont conf conform contract contractului de deservire deservirea din e energie
   electrica f fara ff factura facturii facturilor in inclusiv intretinere intretinerea invoice
   lei luna lift lifturi mdl mijloacelor moldovenesti n noiembrie decembrie octombrie nr p pe
   pentru plata platii prestate reparatie salariu servicii si tarifelor tehnica transferul tva u
   usd achitarea serviciilor lunii ebo ebn sw cod fiscal`.split(/\s+/),
);
/** Attributes this script knows; any other with a value stops it (it might carry real data). */
const KNOWN = new Set([
  "BIC_A",
  "ACCOUNTNO",
  "BIC_B",
  "CORRACCOUNTNO",
  "CORRTREZACCOUNTNO",
  "TRANSACTIONCODE",
  "DOCUMENTNO",
  "CURRENCYID",
  "OPERATIONTYPE",
  "DOCUMENTDATE",
  "AMOUNT",
  "POSTINGDATE",
  "CORRFISCALCODE",
  "CORRSNAME",
  "DETAILSOFPAYMENT",
  "SNAME",
  "FISCALCODE",
  "SUMMAEQ",
  "TREZACCOUNTNO",
  "SUBDIVISIONCODE",
  "CORRSUBDIVISIONCODE",
  "DOCUMENTID",
  "IBAN_A",
  "IBAN_B",
  "LEI_A",
  "LEI_B",
]);
/** A generic FinComBank BIC for our own side. */
const OUR_BIC = "FTMDMD2X";
const LEGAL_FORMS = new Set(["SRL", "SA", "II", "IM", "IS", "AO", "ICS", "SC", "GT", "CC"]);

export interface Rng {
  next(): number;
}

/** A small seeded generator (mulberry32) so a test can pin the output. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return {
    next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

const IDNO_WEIGHTS = [7, 3, 1] as const;

export function anonymizeFincombankXml(text: string, rng: Rng): string {
  const digit = () => String(Math.floor(rng.next() * 10));
  const digits = (n: number, firstNonZero = false) =>
    Array.from({ length: n }, (_, i) =>
      firstNonZero && i === 0 ? String(1 + Math.floor(rng.next() * 9)) : digit(),
    ).join("");
  const memo = new Map<string, string>();
  const once = (kind: string, real: string, make: () => string) => {
    const key = `${kind}:${real}`;
    let fake = memo.get(key);
    if (fake === undefined) {
      fake = make();
      memo.set(key, fake);
    }
    return fake;
  };

  const fakeIban = (real: string) =>
    once("iban", real, () => {
      const bank = /^MD\d{2}([A-Z]{2})/.exec(real)?.[1] ?? "XX";
      const bban = `${bank}${digits(18)}`;
      return `MD${ibanCheckDigits("MD", bban)}${bban}`;
    });
  const fakeIdno = (real: string) =>
    once("idno", real, () => {
      const head = real.slice(0, 2) + digits(10);
      let sum = 0;
      for (let i = 0; i < 12; i += 1) sum += Number(head[i]) * IDNO_WEIGHTS[i % 3]!;
      return head + String(sum % 10);
    });
  const fakeDigits = (kind: string, real: string) =>
    once(kind, real, () => digits(real.length, real.length > 1 && real[0] !== "0"));
  let names = 0;
  const fakeName = (real: string) =>
    once("name", real.trim().toUpperCase(), () => {
      names += 1;
      const last =
        real
          .trim()
          .split(/[\s.,"]+/)
          .pop()
          ?.toUpperCase() ?? "";
      return `CONTRAGENT ${String(names).padStart(2, "0")}${LEGAL_FORMS.has(last) ? ` ${last}` : ""}`;
    });
  const fakeAccount = (real: string) =>
    /^MD\d{2}[A-Z0-9]{20}$/.test(real)
      ? fakeIban(real)
      : real.replace(/\d+/g, (d) => fakeDigits("acct", d));
  const fakePurpose = (real: string) =>
    real
      .split(/(\d{1,2}[.-]\d{1,2}[.-]\d{2,4}|[A-Za-z]+\d+|\d+|[^\W\d_]+)/u)
      .map((part) => {
        const date = /^(\d{1,2})([.-]\d{1,2}[.-]\d{2,4})$/.exec(part);
        if (date) {
          // Same format, a different day: a date can still point at one payment.
          const day = once("day", part, () => String(1 + Math.floor(rng.next() * 28)));
          return day.padStart(date[1]!.length, "0") + date[2]!;
        }
        const series = /^([A-Za-z]+)(\d+)$/.exec(part);
        if (series) {
          const prefix = /^EB[A-Z]$/i.test(series[1]!) ? series[1]! : "x";
          return prefix + fakeDigits("ref", series[2]!);
        }
        if (/^\d+$/.test(part)) return fakeDigits("num", part);
        if (/^[^\W\d_]+$/u.test(part)) return KEEP.has(part.toLowerCase()) ? part : "x";
        return part;
      })
      .join("");

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "",
    parseAttributeValue: false,
    isArray: (name) => name === "ROW",
  });
  const doc = parser.parse(text) as {
    ROWDATA: { BEGINDATE: string; ENDDATE: string; ROW: Record<string, string>[] };
  };
  const real = new Set<string>();
  const rows = doc.ROWDATA.ROW.map((row) => {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) {
      if (!KNOWN.has(key)) {
        if (String(value).trim() !== "") throw new Error(`unknown attribute ${key} has a value`);
        continue;
      }
      let v = String(value);
      switch (key) {
        case "BIC_A":
          v = v ? OUR_BIC : v;
          break;
        case "LEI_A":
        case "LEI_B":
          v = v ? "x" : v;
          break;
        case "IBAN_A":
        case "IBAN_B":
          if (v) real.add(v);
          v = v ? fakeIban(v) : v;
          break;
        case "ACCOUNTNO":
        case "CORRACCOUNTNO":
        case "CORRTREZACCOUNTNO":
        case "TREZACCOUNTNO":
          if (v.replace(/\D/g, "").length >= 6) real.add(v);
          v = v ? fakeAccount(v) : v;
          break;
        case "FISCALCODE":
        case "CORRFISCALCODE":
          if (v) real.add(v);
          v = /^\d{13}$/.test(v) ? fakeIdno(v) : v.replace(/\d+/g, (d) => fakeDigits("code", d));
          break;
        case "SNAME":
        case "CORRSNAME":
          for (const w of v.split(/[\s.,"]+/))
            if (w.length >= 4 && !LEGAL_FORMS.has(w)) real.add(w);
          v = v ? fakeName(v) : v;
          break;
        case "DOCUMENTID":
          real.add(v);
          v = fakeDigits("docid", v);
          break;
        case "DOCUMENTNO":
          v = fakeDigits("docno", v);
          break;
        case "AMOUNT":
        case "SUMMAEQ":
          v = once("amount", `${row.DOCUMENTID}`, () => digits(value.length, true));
          break;
        case "DETAILSOFPAYMENT":
          for (const w of v.match(/[^\W\d_]{4,}/gu) ?? [])
            if (!KEEP.has(w.toLowerCase())) real.add(w);
          for (const n of v.match(/\d{5,}/g) ?? []) real.add(n);
          v = fakePurpose(v);
          break;
        default:
          break;
      }
      out[key] = v;
    }
    return out;
  });

  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const lines = [
    '<?xml version="1.0" encoding="windows-1251"?>',
    `<ROWDATA BEGINDATE="${esc(doc.ROWDATA.BEGINDATE)}" ENDDATE="${esc(doc.ROWDATA.ENDDATE)}">`,
    ...rows.map(
      (r) =>
        `  <ROW ${Object.entries(r)
          .map(([k, v]) => `${k}="${esc(v)}"`)
          .join(" ")}/>`,
    ),
    "</ROWDATA>",
    "",
  ];
  // Plain ASCII only, so the declared windows-1251 can never mis-encode.
  const output = lines.join("\n").replace(/[^\x09\x0a\x20-\x7e]/g, "?");
  // Whole tokens, not substrings: a real "TRANS" must not flag "transferul".
  const tokens = new Set(output.toUpperCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  for (const value of real) {
    for (const token of value.toUpperCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
      if (token.length >= 4 && !KEEP.has(token.toLowerCase()) && tokens.has(token)) {
        throw new Error(
          `leak check: a real value of length ${token.length} is still in the output`,
        );
      }
    }
  }
  return output;
}
