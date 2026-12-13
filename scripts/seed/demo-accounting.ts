/**
 * Demo accounting data (M8 phase 8): after the register and the demo sales
 * are loaded, `db:seed` adds what the M8 screens need to show something:
 *   - "Demo:" contacts that receive documents, for two demo clients (the
 *     won sales contract's client and one more), so "Send to clients" has
 *     recipients;
 *   - the won demo sales contract registered, with its signing milestone due,
 *     so /billing/milestones has one statement ready to issue;
 *   - five "Demo:" payroll employees with dated base salaries and fake IBANs
 *     (one without an IBAN, to show the warning; one starting mid-month), a
 *     bonus rate per installation, and a generated draft payroll month for
 *     the previous month with a leave line and a withholding line.
 * Each part runs once: existing "Demo:" contacts, a registered demo contract,
 * existing "Demo:" employees, an existing bonus rate or an existing month
 * leave that part as it is. Everything goes through the real services
 * (authorized, validated, audited); all names and IBANs are made up.
 *
 * Payroll codes are explicit-only (ADR-061): the caller passes a UserActor
 * that holds them in code; no user is granted them by the seed.
 */
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import {
  addPayrollLine,
  createEmployee,
  generatePayroll,
  getPayrollMonth,
  listBonusRates,
  listEmployees,
  listPayrollMonths,
  setBaseSalary,
  setBonusRate,
} from "../../src/modules/payroll";
import { addContact, getClient, listClients } from "../../src/modules/register";
import {
  CONTRACT_REGISTERED,
  listSalesContracts,
  markMilestonesDueFor,
  registerContract,
} from "../../src/modules/sales";
import type { UserActor } from "../../src/platform/actor";
import { previousMonth, todayInChisinau } from "../../src/platform/dates";
import { ibanCheckDigits } from "../../src/platform/iban";
import { newId } from "../../src/platform/ids";

export const DEMO_ACCOUNTING_PREFIX = "Demo:";

/** The register number the demo installation contract gets on registration. */
export const DEMO_INSTALLATION_CONTRACT = "DEMO/I-0001";

/**
 * A made-up Moldovan IBAN with valid check digits: "MD", two digits, then
 * "DEMO" and sixteen digits (matches ^MD[0-9]{2}[A-Z0-9]{20}$).
 */
export function demoEmployeeIban(n: number): string {
  const bban = `DEMO${String(n).padStart(16, "0")}`;
  return `MD${ibanCheckDigits("MD", bban)}${bban}`;
}

interface DemoEmployee {
  name: string;
  position: string;
  iban: string | null;
  /** "mid" starts on the 16th of the payroll month. */
  employedFrom: string | "mid";
  salaries: { amountBani: bigint; from: string | "month" | "mid" }[];
}

const EMPLOYEES: DemoEmployee[] = [
  {
    name: `${DEMO_ACCOUNTING_PREFIX} Ion Popescu`,
    position: "Montator",
    iban: demoEmployeeIban(1),
    employedFrom: "2024-03-01",
    // A raise from the payroll month: two dated salaries.
    salaries: [
      { amountBani: 1_500_000n, from: "2024-03-01" },
      { amountBani: 1_650_000n, from: "month" },
    ],
  },
  {
    name: `${DEMO_ACCOUNTING_PREFIX} Elena Rusu`,
    position: "Contabil",
    iban: demoEmployeeIban(2),
    employedFrom: "2023-09-01",
    salaries: [{ amountBani: 1_400_000n, from: "2023-09-01" }],
  },
  {
    name: `${DEMO_ACCOUNTING_PREFIX} Victor Ceban`,
    position: "Montator",
    iban: demoEmployeeIban(3),
    employedFrom: "2025-02-01",
    salaries: [{ amountBani: 1_300_000n, from: "2025-02-01" }],
  },
  {
    // No IBAN: the month shows the NO_IBAN warning for this person.
    name: `${DEMO_ACCOUNTING_PREFIX} Ana Lungu`,
    position: "Dispecer",
    iban: null,
    employedFrom: "2025-06-01",
    salaries: [{ amountBani: 1_100_000n, from: "2025-06-01" }],
  },
  {
    // Starts mid-month: the base salary is pro rata by calendar days.
    name: `${DEMO_ACCOUNTING_PREFIX} Sergiu Moraru`,
    position: "Montator ucenic",
    iban: demoEmployeeIban(5),
    employedFrom: "mid",
    salaries: [{ amountBani: 1_000_000n, from: "mid" }],
  },
];

const BONUS_RATE_BANI = 200_000n;

export interface DemoAccountingResult {
  skipped: boolean;
  contacts: number;
  milestonesDue: number;
  employees: number;
  bonusRates: number;
  /** The payroll month (YYYY-MM-01). */
  month: string;
  /** Payroll already has an approved or paid month: demo payroll was left out. */
  payrollFrozen: boolean;
  /** Computed plus manual lines added to the month by this run. */
  lines: number;
}

export async function seedDemoAccounting(
  db: NodePgDatabase,
  actor: UserActor,
  now: Date = new Date(),
): Promise<DemoAccountingResult> {
  const today = todayInChisinau(now);
  const month = `${previousMonth(today.slice(0, 7))}-01`;
  const contracts = (await listSalesContracts(db, actor)).filter((c) =>
    c.title.startsWith(DEMO_ACCOUNTING_PREFIX),
  );
  const won = contracts.find((c) => c.status !== "cancelled");

  const contacts = await seedContacts(db, actor, won?.clientId ?? null);
  const milestonesDue =
    won?.status === "awaiting_registration"
      ? await registerDemoContract(db, actor, won.id, now)
      : 0;
  // Salaries and the bonus rate can't start inside an approved or paid month:
  // on a database that already has one, demo payroll is left out entirely
  // rather than half-made (a later run would then skip it as existing).
  const payrollFrozen = (await listPayrollMonths(db, actor)).some((m) => m.status !== "draft");
  const { employees, ids } = payrollFrozen
    ? { employees: 0, ids: new Map<string, string>() }
    : await seedEmployees(db, actor, month);
  const bonusRates = payrollFrozen ? 0 : await seedBonusRate(db, actor, month);
  const lines = payrollFrozen ? 0 : await seedMonth(db, actor, month, ids);
  return {
    payrollFrozen,
    skipped: contacts + milestonesDue + employees + bonusRates + lines === 0,
    contacts,
    milestonesDue,
    employees,
    bonusRates,
    month,
    lines,
  };
}

/** Document recipients for the won contract's client and one more demo client. */
async function seedContacts(
  db: NodePgDatabase,
  actor: UserActor,
  wonClientId: string | null,
): Promise<number> {
  const { items } = await listClients(db, actor, { q: "Demo", limit: 20 });
  const other = items.find((c) => c.id !== wonClientId);
  const targets = [
    wonClientId && {
      clientId: wonClientId,
      fullName: `${DEMO_ACCOUNTING_PREFIX} Natalia Contabil`,
      position: "Contabil-șef",
      email: "demo.contabil@example.com",
    },
    other && {
      clientId: other.id,
      fullName: `${DEMO_ACCOUNTING_PREFIX} Andrei Administrator`,
      position: "Administrator",
      email: "demo.administrator@example.com",
    },
  ].filter((t) => !!t);
  let added = 0;
  for (const target of targets) {
    const client = await getClient(db, actor, target.clientId);
    if (client.contacts.some((c) => c.fullName.startsWith(DEMO_ACCOUNTING_PREFIX))) continue;
    await addContact(db, actor, { ...target, receivesDocuments: true });
    added += 1;
  }
  return added;
}

/**
 * Legal registers the won demo contract and its signing milestone becomes
 * due right away, as the `sales.milestones-due` job would make it. When the
 * worker later handles the registration event it finds nothing left to mark.
 */
async function registerDemoContract(
  db: NodePgDatabase,
  actor: UserActor,
  contractId: string,
  now: Date,
): Promise<number> {
  await registerContract(
    db,
    actor,
    {
      id: contractId,
      kind: "installation",
      number: DEMO_INSTALLATION_CONTRACT,
      signedOn: todayInChisinau(now),
      paymentTermsDays: 15,
    },
    { now: () => now },
  );
  const outcome = await markMilestonesDueFor(db, actor, {
    eventId: newId(),
    type: CONTRACT_REGISTERED,
    payload: { contractId },
    at: now,
  });
  return outcome === "marked" ? 1 : 0;
}

async function seedEmployees(
  db: NodePgDatabase,
  actor: UserActor,
  month: string,
): Promise<{ employees: number; ids: Map<string, string> }> {
  const existing = (await listEmployees(db, actor, { includeArchived: true })).filter((e) =>
    e.name.startsWith(DEMO_ACCOUNTING_PREFIX),
  );
  const ids = new Map(existing.map((e) => [e.name, e.id]));
  if (existing.length > 0) return { employees: 0, ids };
  const mid = `${month.slice(0, 7)}-16`;
  const day = (d: string) => (d === "mid" ? mid : d === "month" ? month : d);
  for (const person of EMPLOYEES) {
    const { id } = await createEmployee(db, actor, {
      name: person.name,
      position: person.position,
      iban: person.iban,
      employedFrom: day(person.employedFrom),
    });
    for (const salary of person.salaries) {
      await setBaseSalary(db, actor, {
        employeeId: id,
        amountBani: salary.amountBani,
        from: day(salary.from),
      });
    }
    ids.set(person.name, id);
  }
  return { employees: EMPLOYEES.length, ids };
}

async function seedBonusRate(db: NodePgDatabase, actor: UserActor, month: string): Promise<number> {
  if ((await listBonusRates(db, actor)).length > 0) return 0;
  await setBonusRate(db, actor, { amountBani: BONUS_RATE_BANI, from: month });
  return 1;
}

/** The previous month, generated as a draft, with a leave line and a withholding line. */
async function seedMonth(
  db: NodePgDatabase,
  actor: UserActor,
  month: string,
  ids: ReadonlyMap<string, string>,
): Promise<number> {
  const view = await getPayrollMonth(db, actor, { month });
  if (view.record !== null) return 0;
  const elena = ids.get(EMPLOYEES[1]!.name);
  const ion = ids.get(EMPLOYEES[0]!.name);
  if (!elena || !ion) return 0;
  const { lines } = await generatePayroll(db, actor, { month });
  await addPayrollLine(db, actor, {
    kind: "leave",
    month,
    employeeId: elena,
    amountBani: 300_000n,
    days: 5,
    note: `${DEMO_ACCOUNTING_PREFIX} concediu anual`,
  });
  await addPayrollLine(db, actor, {
    kind: "withholding",
    subkind: "income_tax",
    month,
    employeeId: ion,
    amountBani: 180_000n,
    note: `${DEMO_ACCOUNTING_PREFIX} impozit pe venit`,
  });
  return lines + 2;
}
