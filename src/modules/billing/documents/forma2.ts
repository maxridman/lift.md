import { formatDate, formatMonth } from "@/platform/dates";
import { escapeHtml } from "@/platform/html";
import { formatAmount, formatPercentBp } from "@/platform/money";

/*
 * The statement of works, "Forma 2" (Act de recepție a lucrărilor
 * îndeplinite), as self-contained HTML for the PDF renderer (M2 phase 8).
 * Pure: everything comes from the approved version (lines, totals, the
 * document snapshot). The layout follows lift.md's current Forma 2: header
 * block, one row per elevator, totals with the VAT line or the exemption
 * wording, signatures, and the supplier's details in the footer. The
 * internal number is printed small in the footer (OQ-22).
 */

export interface Forma2Elevator {
  id: string;
  registrationNo: string | null;
  manufacturer: string | null;
  model: string | null;
  capacityKg: number | null;
  stops: number | null;
  commissionedOn: string | null;
  address: string;
}

export interface Forma2Line {
  kind: string;
  elevatorId: string | null;
  description: string;
  quantity: string;
  unit: string;
  netBani: bigint;
  billableDays: number | null;
  daysInMonth: number | null;
}

export interface Forma2Document {
  /**
   * `servicing` (default): the monthly act, a row per elevator. `milestone`
   * (M8, ADR-061): the act for a sales-contract payment milestone, one row of
   * installation work at the building's address.
   */
  variant?: "servicing" | "milestone";
  /** The building's address, printed for a milestone act. */
  siteAddress?: string;
  locale: "ro" | "ru";
  /** "YYYY-MM". */
  month: string;
  number: string;
  versionNo: number;
  issueDate: string;
  supplier: {
    legalName: string;
    idno: string;
    vatCode: string | null;
    officeAddress: string;
    legalAddress: string;
    phone: string | null;
    email: string | null;
    website: string | null;
    signerName: string;
  };
  client: { legalName: string };
  contract: { number: string; signedOn: string };
  elevators: readonly Forma2Elevator[];
  lines: readonly Forma2Line[];
  netBani: bigint;
  vatBani: bigint;
  totalBani: bigint;
  /** The VAT rate when VAT applies (one rate per statement), else null. */
  vatRateBp: number | null;
  /** The exemption wording when no VAT applies, e.g. "Fără TVA (conform p.16 art.103 din CF RM)". */
  exemptionText: string | null;
}

const TEXT = {
  ro: {
    form: "Forma 2",
    supplier: "ANTREPRENOR",
    client: "BENEFICIAR",
    site: "ADRESA CONSTRUCŢIEI",
    contract: (n: string, d: string) => `Nr. ${n} din ${d}`,
    contractLabel: "CONFORM CONTRACTULUI",
    works: "DENUMIREA LUCRĂRILOR",
    worksValue: "Întreţinerea tehnică a ascensoarelor",
    title: "ACT DE RECEPŢIE A LUCRĂRILOR ÎNDEPLINITE",
    inMonth: (m: string) => `În luna ${m}`,
    cols: [
      "Adresa",
      "Nr. înregistr. a utilajului",
      "Capacit. greutății",
      "Nr. stații",
      "Anul fabricării",
      "Tip",
      "Zile",
      "Suma, lei",
    ],
    parts: "Piese de schimb",
    milestoneWorks: "Lucrări de instalare a ascensoarelor",
    milestoneCols: ["Denumirea lucrărilor", "Cantitatea", "Suma, lei"],
    totalMilestone: "TOTAL",
    net: "TOTAL fără TVA",
    vat: (rate: string) => `TVA ${rate}`,
    total: "TOTAL pe lună",
    date: "DATA",
    stamp: "L.Ş.",
    idno: "IDNO",
    vatCode: "c.TVA",
    legal: "Adresa juridică",
    tel: "Tel.",
  },
  ru: {
    form: "Форма 2",
    supplier: "ПОДРЯДЧИК",
    client: "ЗАКАЗЧИК",
    site: "АДРЕС ОБЪЕКТА",
    contract: (n: string, d: string) => `№ ${n} от ${d}`,
    contractLabel: "СОГЛАСНО ДОГОВОРУ",
    works: "НАИМЕНОВАНИЕ РАБОТ",
    worksValue: "Техническое обслуживание лифтов",
    title: "АКТ ПРИЁМКИ ВЫПОЛНЕННЫХ РАБОТ",
    inMonth: (m: string) => `За ${m}`,
    cols: [
      "Адрес",
      "Рег. № оборудования",
      "Грузоподъём-ность",
      "Кол-во остановок",
      "Год выпуска",
      "Тип",
      "Дни",
      "Сумма, лей",
    ],
    parts: "Запасные части",
    milestoneWorks: "Монтаж лифтов",
    milestoneCols: ["Наименование работ", "Количество", "Сумма, лей"],
    totalMilestone: "ИТОГО",
    net: "ИТОГО без НДС",
    vat: (rate: string) => `НДС ${rate}`,
    total: "ИТОГО за месяц",
    date: "ДАТА",
    stamp: "М.П.",
    idno: "IDNO",
    vatCode: "код НДС",
    legal: "Юридический адрес",
    tel: "Тел.",
  },
} as const;

const e = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? "" : escapeHtml(String(v));

export function forma2Html(doc: Forma2Document): string {
  const t = TEXT[doc.locale];
  const milestone = doc.variant === "milestone";
  const elevators = new Map(doc.elevators.map((x) => [x.id, x]));
  const sites = milestone
    ? [doc.siteAddress ?? ""]
    : [
        ...new Set(
          doc.lines
            .map((l) => (l.elevatorId ? elevators.get(l.elevatorId)?.address : undefined))
            .filter(Boolean),
        ),
      ];
  const month = formatMonth(doc.month, doc.locale).toLocaleUpperCase(
    doc.locale === "ru" ? "ru" : "ro",
  );

  const rows = doc.lines
    .map((l) => {
      if (milestone) {
        return `<tr>
  <td>${e(l.description)}</td><td class="c">${e(`${l.quantity} ${l.unit}`)}</td><td class="r">${formatAmount(l.netBani)}</td>
</tr>`;
      }
      const el = l.elevatorId ? elevators.get(l.elevatorId) : undefined;
      if (l.kind === "service_fee" && el) {
        const days =
          l.billableDays !== null && l.daysInMonth !== null && l.billableDays !== l.daysInMonth
            ? `${l.billableDays}/${l.daysInMonth}`
            : "";
        return `<tr>
  <td>${e(el.address)}</td><td class="c">${e(el.registrationNo)}</td>
  <td class="c">${el.capacityKg ? `${e(el.capacityKg)} kg` : ""}</td><td class="c">${e(el.stops)}</td>
  <td class="c">${e(el.commissionedOn?.slice(0, 4))}</td>
  <td class="c">${e([el.manufacturer, el.model].filter(Boolean).join(" "))}</td>
  <td class="c">${e(days)}</td><td class="r">${formatAmount(l.netBani)}</td>
</tr>`;
      }
      return `<tr>
  <td colspan="6">${e(l.kind === "spare_part" ? `${t.parts}: ${l.description}` : l.description)}</td>
  <td class="c">${e(`${l.quantity} ${l.unit}`)}</td><td class="r">${formatAmount(l.netBani)}</td>
</tr>`;
    })
    .join("\n");

  const span = milestone ? 2 : 7;
  const cols = milestone ? t.milestoneCols : t.cols;
  const vatRow =
    doc.vatRateBp !== null && doc.vatBani > 0n
      ? `<tr class="sum"><td colspan="${span}" class="r">${t.vat(formatPercentBp(doc.vatRateBp))}</td><td class="r">${formatAmount(doc.vatBani)}</td></tr>`
      : `<tr class="sum"><td colspan="${span}" class="r">${e(doc.exemptionText)}</td><td class="r">—</td></tr>`;

  const s = doc.supplier;
  const footer = [
    `${e(s.legalName)}${s.vatCode ? `, ${t.vatCode} ${e(s.vatCode)}` : ""}, ${e(s.officeAddress)}. ${t.legal}: ${e(s.legalAddress)}`,
    [`${t.idno} ${e(s.idno)}`, s.phone ? `${t.tel} ${e(s.phone)}` : "", e(s.email), e(s.website)]
      .filter(Boolean)
      .join(" · "),
  ];

  return `<!doctype html>
<html lang="${doc.locale === "ru" ? "ru" : "ro"}">
<head>
<meta charset="utf-8">
<title>${e(doc.number)}</title>
<style>
@page { size: A4; margin: 14mm 12mm 18mm 12mm; }
* { box-sizing: border-box; }
body { font-family: "Noto Sans", "DejaVu Sans", Arial, sans-serif; font-size: 9.5pt; color: #000; margin: 0; }
.form { text-align: right; font-size: 9pt; }
.head { margin: 6mm 0 4mm; line-height: 1.5; }
.head b { display: inline-block; min-width: 52mm; }
h1 { text-align: center; font-size: 13pt; letter-spacing: 0.08em; margin: 6mm 0 1mm; }
.month { text-align: center; font-weight: 700; margin-bottom: 5mm; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 0.3mm solid #000; padding: 1.2mm 1.5mm; vertical-align: top; }
th { font-size: 8pt; font-weight: 700; text-align: center; }
.c { text-align: center; } .r { text-align: right; white-space: nowrap; }
.sum td { font-weight: 700; }
.sign { display: flex; justify-content: space-between; margin-top: 14mm; }
.sign div { width: 33%; } .sign .mid { text-align: center; } .sign .right { text-align: right; }
.stamp { margin-top: 10mm; font-size: 8pt; }
footer { position: fixed; bottom: -12mm; left: 0; right: 0; font-size: 7pt; text-align: center; color: #222; border-top: 0.2mm solid #000; padding-top: 1mm; }
.ref { font-size: 6.5pt; color: #444; }
</style>
</head>
<body>
<div class="form">${t.form}</div>
<div class="head">
  <div><b>${t.supplier}:</b> ${e(s.legalName)}</div>
  <div><b>${t.client}:</b> ${e(doc.client.legalName)}</div>
  <div><b>${t.site}:</b> ${sites.map((x) => e(x)).join("; ")}</div>
  <div><b>${t.contractLabel}:</b> ${e(t.contract(doc.contract.number, formatDate(doc.contract.signedOn)))}</div>
  <div><b>${t.works}:</b> ${milestone ? t.milestoneWorks : t.worksValue}</div>
</div>
<h1>${t.title}</h1>
${milestone ? "" : `<div class="month">${e(t.inMonth(month))}</div>`}
<table>
<thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead>
<tbody>
${rows}
<tr class="sum"><td colspan="${span}" class="r">${t.net}</td><td class="r">${formatAmount(doc.netBani)}</td></tr>
${vatRow}
<tr class="sum"><td colspan="${span}" class="r">${milestone ? t.totalMilestone : t.total}</td><td class="r">${formatAmount(doc.totalBani)}</td></tr>
</tbody>
</table>
<div class="sign">
  <div><b>${t.supplier}</b><br><br>${e(s.signerName)}<div class="stamp">${t.stamp}</div></div>
  <div class="mid"><b>${t.date}:</b><br><br>${formatDate(doc.issueDate)}</div>
  <div class="right"><b>${t.client}</b><br><br>&nbsp;<div class="stamp">${t.stamp}</div></div>
</div>
<footer>${footer.join("<br>")}<br><span class="ref">${e(doc.number)} · v${doc.versionNo}</span></footer>
</body>
</html>
`;
}
