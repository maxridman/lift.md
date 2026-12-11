/*
 * Deterministic preview data (no real client data): a seeded PRNG builds the
 * same ~40 clients and ~72 elevators in Chișinău and Bălți on every run.
 * "Today" is fixed so screenshots are stable.
 */
import { previewMarker } from "../marker";
import type {
  City,
  PreviewClient,
  PreviewElevator,
  PreviewIdlePeriod,
  PreviewPartRequest,
  PreviewStatement,
  PreviewVisit,
} from "./types";

export { previewMarker };
export const PREVIEW_TODAY = "2026-12-11";

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rnd = mulberry32(20261211);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
const int = (min: number, max: number) => min + Math.floor(rnd() * (max - min + 1));
const pad = (n: number, w: number) => n.toString().padStart(w, "0");
const digits = (n: number) => Array.from({ length: n }, () => int(0, 9)).join("");

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const STREETS: Record<City, readonly string[]> = {
  chisinau: [
    "bd. Ștefan cel Mare și Sfânt",
    "str. Ismail",
    "bd. Dacia",
    "str. Alba Iulia",
    "bd. Moscova",
    "str. Calea Ieșilor",
    "str. Mihai Viteazul",
    "bd. Traian",
    "str. Nicolae Zelinski",
    "bd. Mircea cel Bătrân",
    "str. Vasile Alecsandri",
  ],
  balti: [
    "str. Independenței",
    "str. Ștefan cel Mare",
    "str. Decebal",
    "str. Kiev",
    "str. Bulgară",
    "str. Strîi",
  ],
};

const PEOPLE = [
  "Ion Popescu",
  "Natalia Cebotari",
  "Vasile Rotari",
  "Олег Кузнецов",
  "Tatiana Munteanu",
  "Галина Петренко",
  "Dumitru Bivol",
  "Svetlana Gherman",
  "Igor Sîrbu",
  "Анна Сидоренко",
  "Mihai Turcanu",
];
const TECHNICIANS = [
  "Pavel Grosu",
  "Nicolae Ciobanu",
  "Алексей Морозов",
  "Ruslan Cojocaru",
  "Vitalie Lupu",
];
const BANKS = ["MAIB", "Moldindconbank", "Victoriabank", "OTP Bank", "FinComBank"];
const MAKERS: readonly [string, readonly string[]][] = [
  ["OTIS", ["Gen2 Comfort", "GeN2 Life"]],
  ["KONE", ["MonoSpace 500", "EcoSpace"]],
  ["Schindler", ["3300", "5500"]],
  ["Mogilevliftmash", ["ПП-0411", "ПП-0611"]],
  ["Liftmontaj", ["LM-630"]],
];

const ASSOCIATIONS = [
  "ACC nr. 112",
  "ASCP „Dacia-47”",
  "ASCP „Speranța”",
  "Asociația de Coproprietari în Condominiu „Botanica Nord” nr. 1043",
  "ТСЖ „Север”",
  "ASCP „Ismail 86”",
  "ASCP „Traian-23/4”",
  "ACC nr. 271",
  "ASCP „Moscova Center”",
  "ASCP „Bălți-Nord”",
  "ТСЖ „Победа-7”",
  "ASCP „Alba Iulia 75/1”",
  "ACC nr. 309",
  "ASCP „Zelinski”",
  "ASCP „Viteazul 14”",
  "ASCP „Independenței 32”",
];
const COMPANIES = [
  "Apă Termo Grup SRL",
  "Basconslux SRL",
  "Exfactor Grup SRL",
  "Lagmar Construct SRL",
  "Dansicons SRL",
  "Business Center „Panorama” SRL",
  "Galleria Moldova Retail SRL",
  "ООО „Север-Строй Инвест”",
  "Hotel „Codru” SRL",
  "Clinica Medicală „Sănătate Plus” SRL",
  "Arena Chișinău Management SRL",
  "Shopping MallDova Facility Services SRL",
];
const INSTITUTIONS = [
  "IMSP Spitalul Clinic Municipal nr. 1",
  "Universitatea de Stat din Moldova",
  "IP Agenția Servicii Publice, filiala Bălți",
  "Primăria municipiului Bălți",
  "Liceul Teoretic „Mihai Eminescu”",
];

function iban(): string {
  return `MD${pad(int(10, 99), 2)}${pick(["AG", "ML", "VI", "MO", "FT"])}${digits(18)}`;
}

function buildClients(): PreviewClient[] {
  const names: [string, PreviewClient["kind"]][] = [
    ...ASSOCIATIONS.map((n) => [n, "ascp"] as [string, PreviewClient["kind"]]),
    ...COMPANIES.map((n) => [n, "srl"] as [string, PreviewClient["kind"]]),
    ...INSTITUTIONS.map((n) => [n, "ip"] as [string, PreviewClient["kind"]]),
  ];
  return names.map(([name, kind], i) => {
    const city: City = /Bălți|Balti|Север|Победа/.test(name) || i % 5 === 4 ? "balti" : "chisinau";
    const residential = kind === "ascp";
    const elevatorCount = residential ? int(1, 4) : kind === "srl" ? int(1, 6) : int(2, 5);
    const perElevator = residential ? int(55, 90) * 1000 : int(120, 260) * 1000;
    const monthlyFeeBani = elevatorCount * perElevator;
    const debtRoll = rnd();
    const outstandingBani =
      debtRoll < 0.45 ? 0 : debtRoll < 0.8 ? monthlyFeeBani : monthlyFeeBani * int(2, 4);
    const overdueBani = outstandingBani > monthlyFeeBani ? outstandingBani - monthlyFeeBani : 0;
    const contact = pick(PEOPLE);
    return {
      id: `cl-${pad(i + 1, 3)}`,
      name,
      kind,
      idno: `100${digits(10)}`,
      iban: iban(),
      bank: pick(BANKS),
      city,
      address: `${pick(STREETS[city])} ${int(1, 180)}${pick(["", "", "/1", "/2", "A"])}`,
      contactName: contact,
      phone: `+373 ${pick(["69", "79", "68", "22", "231"])} ${digits(3)} ${digits(3)}`,
      email: `office${i + 1}@example.md`,
      buildingType: residential ? "residential" : "commercial",
      elevatorCount,
      monthlyFeeBani,
      outstandingBani,
      overdueBani,
      contractStatus: i === 7 ? "draft" : i === 21 ? "terminated" : "active",
      contractNo: `LS-${pad(int(100, 999), 3)}/${int(2018, 2026)}`,
      contractFrom: `${int(2018, 2025)}-${pad(int(1, 12), 2)}-01`,
      createdAt: addDays(PREVIEW_TODAY, -int(30, 1500)),
    };
  });
}

export const clients: PreviewClient[] = buildClients();

function buildElevators(): PreviewElevator[] {
  const out: PreviewElevator[] = [];
  let n = 1;
  for (const c of clients) {
    const street = c.address;
    for (let e = 0; e < c.elevatorCount; e += 1) {
      const [manufacturer, models] = pick(MAKERS);
      const statusRoll = rnd();
      const status =
        c.contractStatus === "terminated"
          ? "decommissioned"
          : statusRoll < 0.12
            ? "idle"
            : "active";
      const last = addDays(PREVIEW_TODAY, -int(1, 34));
      out.push({
        id: `el-${pad(n, 4)}`,
        code: `${c.city === "balti" ? "BL" : "CH"}-${pad(1000 + n * 7, 4)}`,
        clientId: c.id,
        clientName: c.name,
        city: c.city,
        address: street,
        entrance: e + 1,
        buildingType: c.buildingType,
        manufacturer,
        model: pick(models),
        capacityKg: pick([320, 400, 630, 1000]),
        stops: int(5, 16),
        year: int(1978, 2025),
        status,
        monthlyFeeBani: Math.round(c.monthlyFeeBani / c.elevatorCount),
        lastServiceAt: last,
        nextServiceAt: addDays(last, 30),
        technician: pick(TECHNICIANS),
        idleDaysThisMonth: status === "idle" ? int(2, 11) : rnd() < 0.15 ? int(1, 3) : 0,
      });
      n += 1;
    }
  }
  return out;
}

export const elevators: PreviewElevator[] = buildElevators();

const REASONS: PreviewIdlePeriod["reason"][] = ["repair", "parts", "power", "client", "inspection"];

export const idlePeriods: PreviewIdlePeriod[] = elevators
  .filter((e) => e.idleDaysThisMonth > 0)
  .map((e, i) => {
    const from = addDays(PREVIEW_TODAY, -e.idleDaysThisMonth);
    const ongoing = e.status === "idle";
    const days = e.idleDaysThisMonth;
    return {
      id: `ip-${pad(i + 1, 3)}`,
      elevatorId: e.id,
      elevatorCode: e.code,
      address: `${e.address}, sc. ${e.entrance}`,
      clientName: e.clientName,
      from,
      to: ongoing ? null : addDays(from, days),
      reason: pick(REASONS),
      status: i % 3 === 0 ? "confirmed" : i % 7 === 6 ? "rejected" : "reported",
      reportedBy: e.technician,
      reportedAt: `${from}T0${int(7, 9)}:${pad(int(0, 59), 2)}:00Z`,
      feeImpactBani: -Math.round((e.monthlyFeeBani * days) / 31),
    };
  });

const VISIT_NOTES = [
  "Întreținere lunară, fără observații.",
  "Reglat ușile cabinei, înlocuit role.",
  "Блокировка дверей шахты, отрегулирован замок.",
  "Verificare frâne și cabluri de tracțiune.",
  "Persoană blocată în cabină, eliberată în 25 min.",
  "Замена кнопки вызова на 7 этаже.",
];

export const visits: PreviewVisit[] = elevators.flatMap((e, i) =>
  Array.from({ length: 4 }, (_, k) => ({
    id: `v-${e.id}-${k}`,
    elevatorId: e.id,
    elevatorCode: e.code,
    address: e.address,
    at: `${addDays(e.lastServiceAt, -k * 30)}T${pad(int(8, 17), 2)}:${pad(int(0, 59), 2)}:00Z`,
    kind: k === 0 && i % 9 === 0 ? "emergency" : k === 1 && i % 4 === 0 ? "repair" : "maintenance",
    technician: e.technician,
    note: pick(VISIT_NOTES),
  })),
);

const PARTS = [
  "Contactor LC1D25 (Schneider)",
  "Rolă ușă cabină Ø 62",
  "Кнопка вызова ПКЛ-32",
  "Cablu de tracțiune 10 mm, 40 m",
  "Placă de control ușă KONE KM603",
  "Senzor fotocelulă perdea",
];

export const partRequests: PreviewPartRequest[] = elevators
  .filter((_, i) => i % 6 === 2)
  .map((e, i) => ({
    id: `pr-${pad(i + 1, 3)}`,
    elevatorId: e.id,
    elevatorCode: e.code,
    part: pick(PARTS),
    qty: int(1, 4),
    status: i % 3 === 0 ? "approved" : i % 5 === 4 ? "rejected" : "requested",
    unitPriceBani: i % 3 === 0 ? int(400, 9000) * 100 : null,
    requestedBy: e.technician,
    requestedAt: `${addDays(PREVIEW_TODAY, -int(0, 20))}T10:00:00Z`,
  }));

const PERIODS = ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11"] as const;

export const statements: PreviewStatement[] = clients
  .filter((c) => c.contractStatus !== "draft")
  .flatMap((c, ci) =>
    PERIODS.map((period, pi) => {
      const net = c.monthlyFeeBani;
      const vat = c.buildingType === "commercial" ? Math.round(net * 0.2) : 0;
      const total = net + vat;
      const latest = pi === PERIODS.length - 1;
      const owesOld =
        c.overdueBani > 0 &&
        pi >= PERIODS.length - 1 - Math.round(c.overdueBani / c.monthlyFeeBani);
      const paid = latest ? (c.outstandingBani === 0 ? total : 0) : owesOld ? 0 : total;
      const payment: PreviewStatement["payment"] =
        paid >= total ? "paid" : paid > 0 ? "partial" : latest ? "unpaid" : "overdue";
      const status: PreviewStatement["status"] =
        latest && ci % 6 === 1
          ? "approved"
          : latest && ci % 11 === 3
            ? "rejected"
            : latest && ci % 4 === 2
              ? "uploaded"
              : "delivered";
      const notSent = status === "approved" || status === "rejected";
      return {
        id: `st-${c.id}-${period}`,
        number: `LM-${period.replace("-", "")}-${pad(ci + 1, 3)}`,
        clientId: c.id,
        clientName: c.name,
        period,
        issueDate: `${period}-28`,
        dueDate: addDays(`${period}-28`, 15),
        netBani: net,
        vatBani: vat,
        totalBani: total,
        paidBani: notSent ? 0 : paid,
        status,
        payment: notSent ? "unpaid" : latest && ci % 13 === 5 ? "partial" : payment,
        efactura:
          status === "approved"
            ? "pending"
            : status === "uploaded"
              ? "draft_created"
              : status === "rejected"
                ? "rejected"
                : "signed",
        version: status === "rejected" ? 2 : 1,
      };
    }),
  );

/** Monthly totals for dashboard charts (12 months, bani). */
export const monthlyFinance = [
  "2026-01",
  "2026-02",
  "2026-03",
  "2026-04",
  "2026-05",
  "2026-06",
  "2026-07",
  "2026-08",
  "2026-09",
  "2026-10",
  "2026-11",
  "2026-12",
].map((month, i) => {
  const billed = 52_000_000 + i * 650_000 + Math.round(Math.sin(i) * 1_500_000);
  const collected = Math.round(billed * (0.86 + ((i * 7) % 10) / 100));
  const idleDays = 40 + ((i * 13) % 37);
  return { month, billed, collected: i === 11 ? Math.round(billed * 0.41) : collected, idleDays };
});
