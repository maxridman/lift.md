import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { sql } from "drizzle-orm";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import {
  approveStatements,
  generatePeriod,
  issueInvoices,
  listMonthInvoices,
  markInvoicesExported,
  recordPayment,
} from "../../../src/modules/billing";
import { importRegisterFile, sha256File } from "../../../src/modules/companydir/service/sync";
import { createRole } from "../../../src/modules/identity";
import { saveNewsPost } from "../../../src/modules/news";
import { createElevator } from "../../../src/modules/register";
import { createClientTemplate } from "../../../src/modules/notifications";
import { approvePayroll, generatePayroll, listPayrollMonths } from "../../../src/modules/payroll";
import { addPrinter } from "../../../src/modules/printing";
import { assignCrew, assignVisit, getRosterWeek } from "../../../src/modules/roster";
import { approveSparePart, confirmIdlePeriod } from "../../../src/modules/servicing";
import { submitSuggestion } from "../../../src/modules/suggestions";
import { createTask } from "../../../src/modules/tasks";
import { systemActor, type UserActor } from "../../../src/platform/actor";
import { ibanCheckDigits } from "../../../src/platform/iban";
import { newId } from "../../../src/platform/ids";
import { syntheticCompany, writeAspWorkbook } from "../../factories/asp-register";
import { importWorkbook, registerFixture } from "../../factories/register-import";
import { approvedOffer, submittedOffer } from "../../factories/sales";
import {
  deps,
  seedBillableContract,
  seedFieldReports,
  seedServicedElevator,
  withActor,
} from "./register-db";

/**
 * Records the on-screen guides need and the demo data does not have, written
 * through the modules' services so they look like the real ones. Two old
 * months are billed for it: one waits for its invoices, one can be closed.
 */
export const MONTH_TO_INVOICE = "2026-03";
/** Before the demo contracts start: a month with a contract that is due and not billed can't close. */
export const MONTH_TO_CLOSE = "2025-12";
export const MONTH_WITH_DRAFTS = "2026-04";
export const PAYROLL_APPROVED = "2026-09";
export const PAYROLL_CALCULATED = "2026-10";

export interface GuideRecords {
  /** An elevator out of service with a confirmed stop. */
  stoppedCode: string;
  /** An elevator with a stop a technician reported. */
  reportedCode: string;
  /** A file named after a contract without one. */
  contractFile: string;
  tag: string;
  /** A valid account number nobody has. */
  iban: string;
  /** A register file without errors. */
  workbook: Buffer;
}

export async function seedGuideRecords(email: string, tag: string): Promise<GuideRecords> {
  const stopped = await seedServicedElevator(email, `${tag}S`);
  const stop = await seedFieldReports(email, stopped.elevatorId);
  const reported = await seedServicedElevator(email, `${tag}R`);
  await seedFieldReports(email, reported.elevatorId);
  await seedBillableContract(email, `${tag}B`, 40_000, MONTH_TO_CLOSE);
  await withActor(email, async (db, actor) => {
    // No contract covers it yet.
    await createElevator(db, actor, { buildingId: stopped.buildingId, entrance: "3" });
    await confirmIdlePeriod(db, actor, { idlePeriodId: stop.idleId }, deps);
    // Approved without a price: the accountant's queue.
    await approveSparePart(
      db,
      actor,
      {
        sparePartId: stop.partId,
        unitPriceBani: null,
        orderThroughProcurement: false,
      },
      deps,
    );
    await billOldMonths(db, actor, `${tag}B/B-1`);
    await submitSuggestion(db, actor, {
      kind: "feature",
      title: `Ghid ${tag}`,
      proposalText: "Pentru proba ghidurilor.",
    });
    await saveNewsPost(db, actor, {
      kind: "event",
      titleRo: `Ghid ${tag}`,
      bodyRo: "Pentru proba ghidurilor.",
      action: "propose",
    });
    await addPrinter(db, actor, { name: `Ghid ${tag}`, serial: `GHID-${tag}` });
    await createClientTemplate(db, actor, {
      name: `Ghid ${tag}`,
      purpose: "debtor_reminder",
      channel: "sms",
      bodyRo: "Suma {amount}",
      bodyRu: "Сумма {amount}",
    });
    await createRole(db, actor, {
      names: { ro: `Ghid ${tag}`, ru: `Ghid ${tag}`, en: `Ghid ${tag}` },
      sessionClass: "field",
      permissions: [],
    });
    await calculatePayroll(db, actor);
    await planRoster(db, actor, stopped.elevatorId);
    await seedOffers(db, actor);
    const mailboxId = newId();
    await db.execute(sql`
      INSERT INTO mail.mailbox (id, kind, address, connected_by, status)
      VALUES (${mailboxId}, 'shared', ${`ghid-${tag}@lift.md`}, ${actor.userId}, 'active')`);
    await db.execute(sql`
      INSERT INTO mail.inbox_member (mailbox_id, user_id, added_by)
      VALUES (${mailboxId}, ${actor.userId}, ${actor.userId})`);
    await createTask(db, actor, { title: `Ghid ${tag}`, assigneeId: actor.userId });
    // The demo's tenders are real old ones: one of them is open again.
    await db.execute(sql`
      UPDATE tenders.tender SET open_until = now() + interval '30 days'
      WHERE id = (SELECT id FROM tenders.tender WHERE decision = 'suggested' ORDER BY id LIMIT 1)`);
    await importCompany(db, tag);
  });
  const bban = `FT${tag.replace(/\D/g, "").padStart(18, "0").slice(-18)}`;
  return {
    stoppedCode: stopped.internalCode,
    reportedCode: reported.internalCode,
    tag,
    iban: `MD${ibanCheckDigits("MD", bban)}${bban}`,
    workbook: Buffer.from(await importWorkbook(registerFixture(`${tag}I`, 1, 1))),
    contractFile: `${tag}B_B-1 - contract.pdf`,
  };
}

async function billOldMonths(db: NodePgDatabase, actor: UserActor, contractNumber: string) {
  const { rows } = await db.execute<{ id: string; client_id: string }>(
    sql`SELECT id, client_id FROM register.contract WHERE number = ${contractNumber}`,
  );
  const contract = rows[0]!;
  for (const month of [MONTH_TO_CLOSE, MONTH_TO_INVOICE]) {
    await generatePeriod(db, actor, { month, contractIds: [contract.id] });
    await approveStatements(db, actor, { month });
  }
  await generatePeriod(db, actor, { month: MONTH_WITH_DRAFTS, contractIds: [contract.id] });
  await issueInvoices(db, actor, { month: MONTH_TO_CLOSE });
  const { invoices } = await listMonthInvoices(
    db,
    actor,
    { month: MONTH_TO_CLOSE },
    { mode: "fake" },
  );
  // An earlier run on this database has exported its own.
  const invoiceIds = invoices.filter((i) => i.status === "approved").map((i) => i.id);
  await markInvoicesExported(db, actor, { month: MONTH_TO_CLOSE, invoiceIds });
  const today = new Date().toISOString().slice(0, 10);
  const payment = { clientId: contract.client_id, receivedOn: today, method: "cash" as const };
  // The newest payment comes first in the list: one part spent on a statement, one part left.
  await recordPayment(db, actor, { ...payment, amountBani: 10_000 });
  await recordPayment(db, actor, { ...payment, amountBani: 10_000, allocate: "none" });
}

/** One payroll month approved, the next one calculated and waiting for approval. */
async function calculatePayroll(db: NodePgDatabase, actor: UserActor) {
  // The demo has an employee without a bank account, which stops an approval.
  await db.execute(sql`
    UPDATE payroll.employee SET iban = (SELECT max(iban) FROM payroll.employee) WHERE iban IS NULL`);
  const months = await listPayrollMonths(db, actor);
  const status = (m: string) => months.find((x) => x.month.startsWith(m))?.status;
  for (const month of [PAYROLL_APPROVED, PAYROLL_CALCULATED]) {
    if (!status(month) || status(month) === "draft")
      await generatePayroll(db, actor, { month: `${month}-01` });
  }
  const waiting = (await listPayrollMonths(db, actor)).find(
    (m) => m.month.startsWith(PAYROLL_APPROVED) && m.status === "draft",
  );
  if (waiting)
    await approvePayroll(db, actor, { month: `${PAYROLL_APPROVED}-01`, version: waiting.version });
}

async function planRoster(db: NodePgDatabase, actor: UserActor, elevatorId: string) {
  // The demo's own technicians and installers.
  const first = async (team: "maintenance" | "installation") =>
    (await getRosterWeek(db, actor, { team })).people[0]!.id;
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Chisinau" });
  await assignVisit(db, actor, { personId: await first("maintenance"), elevatorId, day });
  // One crew entry a day is enough: a second one for the same project is refused.
  const crews = (await getRosterWeek(db, actor, { team: "installation" })).entries;
  if (crews.some((e) => e.status === "planned" && e.endOn >= day)) return;
  const { rows } = await db.execute<{ id: string }>(
    sql`SELECT id FROM projects.project WHERE status = 'active' ORDER BY number LIMIT 1`,
  );
  await assignCrew(db, actor, {
    projectId: rows[0]!.id,
    personIds: [await first("installation")],
    startOn: day,
    endOn: day,
  });
}

async function seedOffers(db: NodePgDatabase, actor: UserActor) {
  const actors = { admin: actor, seller: actor, approver: actor };
  // demoIdno takes five digits.
  const n = Date.now() % 90_000;
  await submittedOffer(db, actors, { n, now: new Date() });
  await approvedOffer(db, actors, { n: n + 1, now: new Date() });
}

/** One made-up company of the state register that is not a client yet. */
async function importCompany(db: NodePgDatabase, tag: string) {
  const { rows } = await db.execute<{ d: string | null }>(sql`
    SELECT to_char(max(snapshot_date) + 1, 'DD.MM.YYYY') AS d
    FROM companydir.snapshot WHERE outcome = 'applied'`);
  const snapshotDate = rows[0]?.d ?? "01.01.2027";
  const dir = mkdtempSync(join(tmpdir(), "guides-asp-"));
  try {
    const path = join(dir, `${snapshotDate}.xlsx`);
    const first = Date.now() % 9_000_000;
    const companies = Array.from({ length: 41 }, (_, i) => syntheticCompany(first + i));
    await writeAspWorkbook(path, { rows: companies, snapshotDate });
    const report = await importRegisterFile(
      db,
      systemActor("worker:companydir", ["companydir.sync"], { requestId: newId() }),
      { path, sha256: sha256File(readFileSync(path)), source: null },
      { maxRowChangePct: 100 },
    );
    if (report.outcome !== "applied")
      throw new Error(`company for ${tag}: ${report.outcome} ${report.rejectReason ?? ""}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
