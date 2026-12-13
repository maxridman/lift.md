import { formatDate } from "@/platform/dates";
import { escapeHtml } from "@/platform/html";
import { formatAmount, formatPercentBp } from "@/platform/money";

/*
 * A commercial offer as self-contained HTML for the PDF renderer (M6 phase 5,
 * ADR-059). Pure: everything comes from the frozen offer version, the client,
 * the building and the company's printed details. In the client's document
 * language (ro or ru).
 */
export interface OfferDocument {
  locale: "ro" | "ru";
  number: string;
  version: number;
  /** The day it was submitted (YYYY-MM-DD). */
  issueDate: string;
  validUntil: string | null;
  supplier: {
    legalName: string;
    idno: string;
    vatCode: string | null;
    officeAddress: string;
    legalAddress: string;
    phone: string | null;
    email: string | null;
    website: string | null;
    iban: string | null;
    bankName: string | null;
    signerName: string;
  };
  client: { legalName: string };
  site: string;
  title: string;
  lines: readonly {
    description: string;
    quantity: string;
    unit: string;
    unitPriceBani: bigint;
    netBani: bigint;
    vatBani: bigint;
  }[];
  netBani: bigint;
  vatBani: bigint;
  grossBani: bigint;
  /** The rate when VAT applies, else null (then `exemptionText`). */
  vatRateBp: number | null;
  exemptionText: string | null;
  notes: string | null;
}

const TEXT = {
  ro: {
    title: "OFERTĂ COMERCIALĂ",
    number: (n: string, v: number) => `Nr. ${n}${v > 1 ? ` (versiunea ${v})` : ""}`,
    date: "Data",
    valid: "Valabilă până la",
    supplier: "Furnizor",
    client: "Beneficiar",
    site: "Adresa obiectului",
    subject: "Obiectul ofertei",
    cols: [
      "Nr.",
      "Denumirea",
      "Cant.",
      "U.m.",
      "Preț unitar, lei",
      "Suma fără TVA, lei",
      "TVA, lei",
    ],
    net: "TOTAL fără TVA",
    vat: (rate: string) => `TVA ${rate}`,
    total: "TOTAL de plată",
    notes: "Mențiuni",
    sign: "Director",
    stamp: "L.Ş.",
    idno: "IDNO",
    vatCode: "c.TVA",
    legal: "Adresa juridică",
    bank: "Cont bancar",
    tel: "Tel.",
  },
  ru: {
    title: "КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ",
    number: (n: string, v: number) => `№ ${n}${v > 1 ? ` (версия ${v})` : ""}`,
    date: "Дата",
    valid: "Действительно до",
    supplier: "Поставщик",
    client: "Заказчик",
    site: "Адрес объекта",
    subject: "Предмет предложения",
    cols: ["№", "Наименование", "Кол-во", "Ед.", "Цена, лей", "Сумма без НДС, лей", "НДС, лей"],
    net: "ИТОГО без НДС",
    vat: (rate: string) => `НДС ${rate}`,
    total: "ИТОГО к оплате",
    notes: "Примечания",
    sign: "Директор",
    stamp: "М.П.",
    idno: "IDNO",
    vatCode: "код НДС",
    legal: "Юридический адрес",
    bank: "Банковский счёт",
    tel: "Тел.",
  },
} as const;

const e = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? "" : escapeHtml(String(v));

/** "2.500" -> "2,5"; "1.000" -> "1" (decimal comma in ro and ru, no trailing zeros). */
function quantity(q: string): string {
  const [whole, frac = ""] = q.split(".");
  const f = frac.replace(/0+$/, "");
  return f ? `${whole},${f}` : whole!;
}

export function offerHtml(doc: OfferDocument): string {
  const t = TEXT[doc.locale];
  const s = doc.supplier;
  const rows = doc.lines
    .map(
      (l, i) => `<tr>
  <td class="c">${i + 1}</td><td>${e(l.description)}</td>
  <td class="r">${e(quantity(l.quantity))}</td><td class="c">${e(l.unit)}</td>
  <td class="r">${formatAmount(l.unitPriceBani)}</td><td class="r">${formatAmount(l.netBani)}</td>
  <td class="r">${doc.vatRateBp === null ? "—" : formatAmount(l.vatBani)}</td>
</tr>`,
    )
    .join("\n");
  const vatRow =
    doc.vatRateBp !== null
      ? `<tr class="sum"><td colspan="6" class="r">${t.vat(formatPercentBp(doc.vatRateBp))}</td><td class="r">${formatAmount(doc.vatBani)}</td></tr>`
      : `<tr class="sum"><td colspan="6" class="r">${e(doc.exemptionText)}</td><td class="r">—</td></tr>`;
  const footer = [
    `${e(s.legalName)}${s.vatCode ? `, ${t.vatCode} ${e(s.vatCode)}` : ""}, ${e(s.officeAddress)}. ${t.legal}: ${e(s.legalAddress)}`,
    [
      `${t.idno} ${e(s.idno)}`,
      s.iban ? `${t.bank} ${e(s.iban)}${s.bankName ? ` (${e(s.bankName)})` : ""}` : "",
      s.phone ? `${t.tel} ${e(s.phone)}` : "",
      e(s.email),
      e(s.website),
    ]
      .filter(Boolean)
      .join(" · "),
  ];

  return `<!doctype html>
<html lang="${doc.locale}">
<head>
<meta charset="utf-8">
<title>${e(doc.number)}</title>
<style>
@page { size: A4; margin: 16mm 14mm 20mm 14mm; }
* { box-sizing: border-box; }
body { font-family: "Noto Sans", "DejaVu Sans", Arial, sans-serif; font-size: 9.5pt; color: #000; margin: 0; }
.top { display: flex; justify-content: space-between; align-items: flex-start; }
.brand { font-size: 14pt; font-weight: 700; }
.meta { text-align: right; line-height: 1.5; }
h1 { text-align: center; font-size: 14pt; letter-spacing: 0.06em; margin: 8mm 0 1mm; }
.no { text-align: center; font-weight: 700; margin-bottom: 6mm; }
.head { margin-bottom: 5mm; line-height: 1.6; }
.head b { display: inline-block; min-width: 42mm; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 0.3mm solid #000; padding: 1.4mm 1.6mm; vertical-align: top; }
th { font-size: 8pt; font-weight: 700; text-align: center; }
.c { text-align: center; } .r { text-align: right; white-space: nowrap; }
.sum td { font-weight: 700; }
.notes { margin-top: 6mm; white-space: pre-wrap; }
.sign { margin-top: 16mm; display: flex; justify-content: space-between; }
.stamp { margin-top: 8mm; font-size: 8pt; }
footer { position: fixed; bottom: -14mm; left: 0; right: 0; font-size: 7pt; text-align: center; color: #222; border-top: 0.2mm solid #000; padding-top: 1mm; }
</style>
</head>
<body>
<div class="top">
  <div class="brand">${e(s.legalName)}</div>
  <div class="meta">${t.date}: ${formatDate(doc.issueDate)}${doc.validUntil ? `<br>${t.valid}: ${formatDate(doc.validUntil)}` : ""}</div>
</div>
<h1>${t.title}</h1>
<div class="no">${e(t.number(doc.number, doc.version))}</div>
<div class="head">
  <div><b>${t.supplier}:</b> ${e(s.legalName)}</div>
  <div><b>${t.client}:</b> ${e(doc.client.legalName)}</div>
  <div><b>${t.site}:</b> ${e(doc.site)}</div>
  <div><b>${t.subject}:</b> ${e(doc.title)}</div>
</div>
<table>
<thead><tr>${t.cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead>
<tbody>
${rows}
<tr class="sum"><td colspan="6" class="r">${t.net}</td><td class="r">${formatAmount(doc.netBani)}</td></tr>
${vatRow}
<tr class="sum"><td colspan="6" class="r">${t.total}</td><td class="r">${formatAmount(doc.grossBani)}</td></tr>
</tbody>
</table>
${doc.notes ? `<div class="notes"><b>${t.notes}:</b> ${e(doc.notes)}</div>` : ""}
<div class="sign">
  <div><b>${t.sign}</b><br><br>${e(s.signerName)}<div class="stamp">${t.stamp}</div></div>
</div>
<footer>${footer.join("<br>")}</footer>
</body>
</html>
`;
}
