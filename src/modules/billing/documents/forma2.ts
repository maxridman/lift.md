import { formatDate, formatMonth } from "@/platform/dates";
import { escapeHtml } from "@/platform/html";
import { formatAmount, formatPercentBp } from "@/platform/money";

import { quarterMonths } from "../periods";

/*
 * The statement of works, "Forma 2" (Act de recepție a lucrărilor
 * îndeplinite), as self-contained HTML for the PDF renderer (M2 phase 8).
 * Pure: everything comes from the approved version (lines, totals, the
 * document snapshot); fonts arrive as ready CSS (`fontCss`) so nothing is
 * loaded. The content is lift.md's Forma 2 (parties, contract, the
 * building's address, one row per elevator, totals with the VAT line or the
 * exemption wording, signatures, the supplier's details); the look is the
 * Grey & Blue brand (ADR-050) after the approved mockup v1 (Max, 2026-12-14:
 * "a sexy looking SOW with branded logo"). The internal number is printed
 * small (OQ-22).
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
   * `servicing` (default): the act of a month or a quarter, a row per elevator. `milestone`
   * (M8, ADR-061): the act for a sales-contract payment milestone, one row of
   * installation work at the building's address.
   */
  variant?: "servicing" | "milestone";
  /** The building's address, printed for a milestone act. */
  siteAddress?: string;
  locale: "ro" | "ru";
  /** "YYYY-MM"; a quarter's last month when `quarterly`. */
  month: string;
  /** The act covers the calendar quarter that ends with `month` (ADR-113). */
  quarterly?: boolean;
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
  client: {
    legalName: string;
    idno?: string | null;
    vatPayerCode?: string | null;
    legalAddress?: string | null;
  };
  contract: { number: string; signedOn: string };
  elevators: readonly Forma2Elevator[];
  lines: readonly Forma2Line[];
  netBani: bigint;
  vatBani: bigint;
  totalBani: bigint;
  /** The VAT rate when VAT applies (one rate per statement), else null. */
  vatRateBp: number | null;
  /**
   * The net amount that carries VAT. Below `netBani` when the act mixes exempt service
   * with taxed parts (a residential building, ADR-122): both are then spelled out.
   */
  taxedNetBani: bigint;
  /** The exemption wording when no VAT applies, e.g. "Fără TVA (conform p.16 art.103 din CF RM)". */
  exemptionText: string | null;
  /** `@font-face` rules for the brand fonts (see `brandFontCss`); system fonts without. */
  fontCss?: string;
}

const TEXT = {
  ro: {
    form: "Forma 2",
    supplier: "Antreprenor",
    client: "Beneficiar",
    site: "Adresa construcției",
    manySites: (n: number) => `${n} adrese, vezi tabelul`,
    contract: (n: string, d: string) => `Nr. ${n} din ${d}`,
    contractLabel: "Conform contractului",
    elevatorsLabel: "Ascensoare",
    worksValue: "Întreținerea tehnică a ascensoarelor",
    title: "Act de recepție a lucrărilor îndeplinite",
    inMonth: (m: string) => `În luna ${m}`,
    inQuarter: (m: string) => `În lunile ${m}`,
    number: "Nr.",
    dated: "din",
    cols: [
      "#",
      "Adresa",
      "Nr. înreg.",
      "Capacitate",
      "Stații",
      "Anul fabr.",
      "Tip",
      "Zile",
      "Suma, lei",
    ],
    parts: "Piese de schimb",
    milestoneWorks: "Lucrări de instalare a ascensoarelor",
    milestoneCols: ["#", "Denumirea lucrărilor", "Cantitatea", "Suma, lei"],
    totalMilestone: "Total",
    lei: "lei",
    net: "Total fără TVA",
    vat: (rate: string) => `TVA ${rate}`,
    vatOf: (rate: string, net: string) => `TVA ${rate} din ${net} lei`,
    restExempt: (net: string) => `Restul de ${net} lei:`,
    total: "Total pe lună",
    totalQuarter: "Total pe trimestru",
    stamp: "L.Ș.",
    signature: "Semnătura",
    date: "data",
    idno: "IDNO",
    vatCode: "Cod TVA",
    address: "Adresa",
    office: "Oficiu",
    legal: "Adresa juridică",
    tel: "Tel.",
    generated: "Generat de platforma lift.md",
    page: ["pagina", "din"],
  },
  ru: {
    form: "Форма 2",
    supplier: "Подрядчик",
    client: "Заказчик",
    site: "Адрес объекта",
    manySites: (n: number) => `Адресов: ${n}, см. таблицу`,
    contract: (n: string, d: string) => `№ ${n} от ${d}`,
    contractLabel: "Согласно договору",
    elevatorsLabel: "Лифты",
    worksValue: "Техническое обслуживание лифтов",
    title: "Акт приёмки выполненных работ",
    inMonth: (m: string) => `За ${m}`,
    inQuarter: (m: string) => `За ${m}`,
    number: "№",
    dated: "от",
    cols: [
      "#",
      "Адрес",
      "Рег. №",
      "Грузо&shy;подъёмность",
      "Остановки",
      "Год выпуска",
      "Тип",
      "Дни",
      "Сумма, лей",
    ],
    parts: "Запасные части",
    milestoneWorks: "Монтаж лифтов",
    milestoneCols: ["#", "Наименование работ", "Количество", "Сумма, лей"],
    totalMilestone: "Итого",
    lei: "лей",
    net: "Итого без НДС",
    vat: (rate: string) => `НДС ${rate}`,
    vatOf: (rate: string, net: string) => `НДС ${rate} с ${net} лей`,
    restExempt: (net: string) => `Остальные ${net} лей:`,
    total: "Итого за месяц",
    totalQuarter: "Итого за квартал",
    stamp: "М.П.",
    signature: "Подпись",
    date: "дата",
    idno: "IDNO",
    vatCode: "Код НДС",
    address: "Адрес",
    office: "Офис",
    legal: "Юридический адрес",
    tel: "Тел.",
    generated: "Создано платформой lift.md",
    page: ["стр.", "из"],
  },
} as const;

type Text = (typeof TEXT)[keyof typeof TEXT];

const e = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? "" : escapeHtml(String(v));

/**
 * A CSS string literal for the page footer (`@page` margin boxes take text
 * only through `content`). Escapes quotes, backslashes and `<` so a value
 * can't end the string or the `<style>` element; newlines become `\A`.
 */
const cssString = (v: string) =>
  `"${v.replace(/[\\"<>\r]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `).replace(/\n/g, "\\A ")}"`;

/** More distinct addresses than this are summed up in the strip (the table lists them). */
const MAX_SITES = 3;

/** Brand colours (ADR-050), kept equal to src/ui/theme/brand.css. */
const C = {
  blue: "#1f4fb8",
  blueOnDark: "#9eb8ff",
  steel: "#2b2f36",
  ink: "#16181c",
  muted: "#5d636d",
  subtle: "#8a9099",
  line: "#d9dad6",
  zebra: "#f4f4f2",
  onDarkMuted: "#aeb3bb",
} as const;

/** The CRM word mark with the company name spread under it (as on lift.md). */
function logo(): string {
  const company = [..."AugusteLIFT"].map((c) => `<span>${c}</span>`).join("");
  return `<div class="logo" aria-label="lift.md, AugusteLIFT"><div class="word">lift<span>.md</span></div><div class="company">${company}</div></div>`;
}

function kv(label: string, value: string | null | undefined): string {
  return value ? `<div class="kv"><span>${label}</span><b>${e(value)}</b></div>` : "";
}

function partyCards(doc: Forma2Document, t: Text): string {
  const s = doc.supplier;
  const c = doc.client;
  return `<section class="parties">
  <div class="card">
    <div class="eyebrow">${t.supplier}</div>
    <div class="party">${e(s.legalName)}</div>
    ${kv(t.idno, s.idno)}${kv(t.vatCode, s.vatCode)}${kv(t.office, s.officeAddress)}${kv(t.tel, s.phone)}
  </div>
  <div class="card">
    <div class="eyebrow">${t.client}</div>
    <div class="party">${e(c.legalName)}</div>
    ${kv(t.idno, c.idno)}${kv(t.vatCode, c.vatPayerCode)}${kv(t.address, c.legalAddress)}
  </div>
</section>`;
}

function serviceRow(t: Text, l: Forma2Line, i: number, el?: Forma2Elevator): string {
  if (l.kind === "service_fee" && el) {
    const days =
      l.billableDays !== null && l.daysInMonth !== null && l.billableDays !== l.daysInMonth
        ? `${l.billableDays}/${l.daysInMonth}`
        : "";
    return `<tr>
  <td class="n">${i}</td><td>${e(el.address)}</td><td class="c strong">${e(el.registrationNo)}</td>
  <td class="c">${el.capacityKg ? `${e(el.capacityKg)} kg` : ""}</td><td class="c">${e(el.stops)}</td>
  <td class="c">${e(el.commissionedOn?.slice(0, 4))}</td>
  <td class="c">${e([el.manufacturer, el.model].filter(Boolean).join(" "))}</td>
  <td class="c${days ? " cut" : ""}">${e(days)}</td><td class="r">${formatAmount(l.netBani)}</td>
</tr>`;
  }
  const label = l.kind === "spare_part" ? `${t.parts}: ${l.description}` : l.description;
  return `<tr>
  <td class="n">${i}</td><td colspan="6">${e(label)}</td>
  <td class="c">${e(`${l.quantity} ${l.unit}`)}</td><td class="r">${formatAmount(l.netBani)}</td>
</tr>`;
}

/** "În luna martie 2027", or "În lunile ianuarie, februarie, martie 2027". */
function periodText(doc: Forma2Document, t: Text): string {
  const name = (m: string) => formatMonth(m, doc.locale).toLocaleLowerCase(doc.locale);
  if (!doc.quarterly) return t.inMonth(name(doc.month));
  const [first, second, last] = quarterMonths(doc.month);
  const bare = (m: string) => name(m).replace(/\s*\d{4}$/, "");
  return t.inQuarter(`${bare(first)}, ${bare(second)}, ${name(last)}`);
}

function totals(doc: Forma2Document, t: Text, milestone: boolean): string {
  const taxed = doc.vatRateBp !== null && doc.vatBani > 0n;
  const mixed = taxed && doc.taxedNetBani < doc.netBani;
  const rate = formatPercentBp(doc.vatRateBp ?? 0);
  const vatLabel = mixed ? t.vatOf(rate, formatAmount(doc.taxedNetBani)) : t.vat(rate);
  const vat = taxed
    ? `<div class="row"><span>${vatLabel}</span><b>${formatAmount(doc.vatBani)} ${t.lei}</b></div>`
    : "";
  const exemptPart = mixed ? `${t.restExempt(formatAmount(doc.netBani - doc.taxedNetBani))} ` : "";
  const exemption =
    taxed && !mixed ? "" : `<div class="exempt">${exemptPart}${e(doc.exemptionText)}</div>`;
  return `<section class="totals">
  <div class="row"><span>${t.net}</span><b>${formatAmount(doc.netBani)} ${t.lei}</b></div>
  ${vat}
  <div class="grand"><span>${milestone ? t.totalMilestone : doc.quarterly ? t.totalQuarter : t.total}</span><b>${formatAmount(doc.totalBani)} ${t.lei}</b></div>
  ${exemption}
</section>`;
}

interface Footer {
  left: string;
  right: string;
  page: readonly [string, string];
}

/*
 * The footer lives in the page's bottom margin boxes, so it repeats on every
 * page, never covers the table and never spills onto an extra page (the old
 * fixed footer did). Continuation pages get a top margin; the first page's
 * header band bleeds to the edge.
 */
function pageCss(f: Footer): string {
  const box = `font-family: "Inter Variable", "Noto Sans", sans-serif; font-size: 6.8pt; line-height: 1.5; color: ${C.muted}; white-space: pre; vertical-align: top; padding-top: 3mm; border-top: 0.25mm solid ${C.line};`;
  return `@page {
  size: A4; margin: 12mm 0 18mm 0;
  @bottom-left { content: ${cssString(f.left)}; text-align: left; margin-left: 14mm; ${box} }
  @bottom-right { content: ${cssString(`${f.right}\n`)} ${cssString(`${f.page[0]} `)} counter(page) ${cssString(` ${f.page[1]} `)} counter(pages); text-align: right; margin-right: 14mm; ${box} }
}
@page :first { margin-top: 0; }`;
}

function styles(fontCss: string, footer: Footer): string {
  return `${fontCss}
${pageCss(footer)}
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font-family: "Inter Variable", "Noto Sans", "DejaVu Sans", Arial, sans-serif; font-size: 9pt; line-height: 1.45; color: ${C.ink}; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.wrap { padding: 0 14mm; }
header.band { background: ${C.steel}; color: #fff; padding: 9mm 14mm 8mm; display: flex; justify-content: space-between; align-items: center; }
.accent { height: 1.6mm; background: ${C.blue}; }
.logo { display: inline-grid; line-height: 1; }
.logo .word { font: 700 25pt/1 "Space Grotesk", "Inter Variable", sans-serif; letter-spacing: -0.03em; color: #fff; }
.logo .word span { color: ${C.blueOnDark}; }
.logo .company { display: flex; justify-content: space-between; margin-top: 1.4mm; padding: 0 0.3mm 0 0.6mm; font: 600 7.5pt/1 "Inter Variable", sans-serif; color: ${C.onDarkMuted}; }
.supplier-head { text-align: right; font-size: 8pt; line-height: 1.55; color: ${C.onDarkMuted}; }
.supplier-head b { color: #fff; font-size: 9pt; }
.title-row { display: flex; justify-content: space-between; align-items: flex-end; margin: 9mm 0 6mm; }
.eyebrow { font-size: 7pt; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: ${C.muted}; }
h1 { font: 700 20pt/1.15 "Space Grotesk", "Inter Variable", sans-serif; letter-spacing: -0.01em; margin: 1.5mm 0 3mm; }
.pill { display: inline-block; background: ${C.blue}; color: #fff; font-weight: 600; font-size: 10pt; padding: 1.2mm 3.5mm; border-radius: 1.5mm; }
.docno { text-align: right; font-size: 8pt; color: ${C.muted}; line-height: 1.6; }
.docno b { display: block; font: 700 11pt/1.3 "Space Grotesk", "Inter Variable", sans-serif; color: ${C.ink}; }
.parties { display: flex; gap: 5mm; margin-bottom: 4mm; }
.card { flex: 1; border: 0.3mm solid ${C.line}; border-radius: 2mm; padding: 4mm 5mm; }
.party { font: 700 11pt/1.3 "Space Grotesk", "Inter Variable", sans-serif; margin: 1.2mm 0 2mm; }
.kv { display: flex; gap: 3mm; font-size: 8.5pt; }
.kv span { min-width: 18mm; color: ${C.muted}; }
.kv b { font-weight: 500; }
.strip { display: flex; border: 0.3mm solid ${C.line}; border-radius: 2mm; margin-bottom: 6mm; }
.strip > div { padding: 3mm 5mm; border-left: 0.3mm solid ${C.line}; }
.strip > div:first-child { border-left: 0; }
.strip .grow { flex: 1; }
.strip b { display: block; font-size: 10pt; margin-top: 0.8mm; }
table { width: 100%; border-collapse: collapse; }
thead th { background: ${C.steel}; color: #fff; font-size: 7.5pt; font-weight: 600; text-align: center; padding: 2.4mm 1.6mm; }
thead th:last-child { text-align: right; }
thead th.l { text-align: left; }
tbody td { padding: 2.4mm 1.6mm; border-bottom: 0.25mm solid ${C.line}; vertical-align: top; }
tbody tr:nth-child(even) td { background: ${C.zebra}; }
tr { break-inside: avoid; }
thead { display: table-header-group; }
.n { color: ${C.subtle}; width: 6mm; text-align: center; }
.c { text-align: center; }
.r { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.strong { font-weight: 700; }
.cut { color: ${C.blue}; font-weight: 700; }
.totals { width: 82mm; margin: 5mm 0 0 auto; break-inside: avoid; }
.totals .row { display: flex; justify-content: space-between; padding: 1.8mm 1mm; border-bottom: 0.25mm solid ${C.line}; font-size: 9.5pt; }
.totals .row b { font-weight: 600; font-variant-numeric: tabular-nums; }
.grand { display: flex; justify-content: space-between; align-items: center; background: ${C.blue}; color: #fff; border-radius: 2mm; padding: 3.5mm 4mm; margin-top: 2.5mm; }
.grand span { font-size: 10pt; font-weight: 500; }
.grand b { font: 700 15pt/1 "Space Grotesk", "Inter Variable", sans-serif; font-variant-numeric: tabular-nums; }
.exempt { text-align: right; font-size: 8pt; color: ${C.muted}; margin-top: 1.8mm; }
.sign { display: flex; gap: 12mm; margin-top: 14mm; break-inside: avoid; }
.sign > div { flex: 1; }
.sign .who { font-size: 10pt; font-weight: 600; margin-top: 1.5mm; min-height: 5mm; }
.sign .line { border-bottom: 0.35mm solid ${C.ink}; height: 16mm; }
.sign .under { font-size: 7.5pt; color: ${C.muted}; margin-top: 1.5mm; }
`;
}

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
  const elevatorCount = doc.lines.filter((l) => l.kind === "service_fee" && l.elevatorId).length;

  const rows = doc.lines
    .map((l, i) =>
      milestone
        ? `<tr>
  <td class="n">${i + 1}</td><td>${e(l.description)}</td><td class="c">${e(`${l.quantity} ${l.unit}`)}</td><td class="r">${formatAmount(l.netBani)}</td>
</tr>`
        : serviceRow(t, l, i + 1, l.elevatorId ? elevators.get(l.elevatorId) : undefined),
    )
    .join("\n");

  const cols = milestone ? t.milestoneCols : t.cols;
  const s = doc.supplier;
  const headContact = [
    `${t.idno} ${e(s.idno)}${s.vatCode ? ` · ${t.vatCode} ${e(s.vatCode)}` : ""}`,
    e(s.officeAddress),
    [s.phone ? `${t.tel} ${e(s.phone)}` : "", e(s.email)].filter(Boolean).join(" · "),
  ].filter(Boolean);
  const footer: Footer = {
    left: [
      `${s.legalName} · ${t.legal}: ${s.legalAddress}`,
      [`${t.idno} ${s.idno}`, s.phone ? `${t.tel} ${s.phone}` : "", s.email, s.website]
        .filter(Boolean)
        .join(" · "),
    ].join("\n"),
    right: `${t.generated} · ${doc.number} · v${doc.versionNo}`,
    page: t.page,
  };

  return `<!doctype html>
<html lang="${doc.locale === "ru" ? "ru" : "ro"}">
<head>
<meta charset="utf-8">
<title>${e(doc.number)}</title>
<style>${styles(doc.fontCss ?? "", footer)}</style>
</head>
<body>
<header class="band">
  ${logo()}
  <div class="supplier-head"><b>${e(s.legalName)}</b><br>${headContact.join("<br>")}</div>
</header>
<div class="accent"></div>
<main class="wrap">
  <section class="title-row">
    <div>
      <div class="eyebrow">${t.form} · ${milestone ? t.milestoneWorks : t.worksValue}</div>
      <h1>${t.title}</h1>
      ${milestone ? "" : `<span class="pill">${e(periodText(doc, t))}</span>`}
    </div>
    <div class="docno"><b>${t.number} ${e(doc.number)}</b>${t.dated} ${formatDate(doc.issueDate)}</div>
  </section>
  ${partyCards(doc, t)}
  <section class="strip">
    <div><div class="eyebrow">${t.contractLabel}</div><b>${e(t.contract(doc.contract.number, formatDate(doc.contract.signedOn)))}</b></div>
    <div class="grow"><div class="eyebrow">${t.site}</div><b>${sites.length > MAX_SITES ? t.manySites(sites.length) : sites.map((x) => e(x)).join("; ")}</b></div>
    ${milestone ? "" : `<div><div class="eyebrow">${t.elevatorsLabel}</div><b>${elevatorCount}</b></div>`}
  </section>
  <table>
    <thead><tr>${cols.map((c, i) => `<th${i === 1 ? ' class="l"' : ""}>${c}</th>`).join("")}</tr></thead>
    <tbody>
${rows}
    </tbody>
  </table>
  ${totals(doc, t, milestone)}
  <section class="sign">
    <div><div class="eyebrow">${t.supplier}</div><div class="who">${e(s.signerName)}</div><div class="line"></div><div class="under">${t.signature} · ${t.stamp} · ${t.date} ${formatDate(doc.issueDate)}</div></div>
    <div><div class="eyebrow">${t.client}</div><div class="who">${e(doc.client.legalName)}</div><div class="line"></div><div class="under">${t.signature} · ${t.stamp} · ${t.date}</div></div>
  </section>
</main>
</body>
</html>
`;
}
