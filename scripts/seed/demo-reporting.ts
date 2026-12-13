/**
 * Demo bank data for the management overview (M7 phase 8): after the register
 * is loaded, `db:seed` adds the demo bank account, imports a synthetic
 * FinComBank statement dated in the previous month (scripts/bank/demo-statement.ts),
 * runs matching and gives the four expense lines a category, then refreshes
 * the overview, so its creditors, spending and forecast cards have something
 * to show. Runs once: when the demo account exists it changes nothing.
 * Everything goes through the real services (authorized, validated,
 * audited); all names are made up.
 */
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import {
  assignCategory,
  commitBankImport,
  createBankAccount,
  ingestBankImport,
  listBankAccounts,
  listBankTransactions,
  listExpenseCategories,
  requestBankImportCommit,
  runMatching,
  startBankImport,
  type StatementFileParser,
} from "../../src/modules/bank";
import type { ObjectStorage } from "../../src/modules/documents";
import { refreshReports } from "../../src/modules/reporting";
import type { ActorContext } from "../../src/platform/actor";
import { previousMonth, todayInChisinau } from "../../src/platform/dates";
import { DEMO_OWN_IBAN, demoStatementXml } from "../bank/demo-statement";
import type { DemoRegister } from "./demo-register";

/** The demo statement's expense lines and the category each one gets. */
const EXPENSE_CATEGORY: Record<string, string> = {
  "Comision bancar": "bank_fees",
  "Demo Imobil Chirie SRL": "rent_utilities",
  "Demo Petrol SRL": "transport_fuel",
  "Demo Piese Lift SRL": "suppliers",
};

export interface DemoReportingResult {
  skipped: boolean;
  lines: number;
  categorized: number;
  month: string;
}

export async function seedDemoReporting(
  db: NodePgDatabase,
  actor: ActorContext,
  deps: {
    storage: ObjectStorage;
    parsers: readonly StatementFileParser[];
    register: DemoRegister;
    today?: string;
  },
): Promise<DemoReportingResult> {
  const today = deps.today ?? todayInChisinau(new Date());
  const month = previousMonth(today.slice(0, 7));
  const accounts = await listBankAccounts(db, actor);
  if (accounts.some((a) => a.iban === DEMO_OWN_IBAN)) {
    return { skipped: true, lines: 0, categorized: 0, month };
  }
  await createBankAccount(db, actor, {
    iban: DEMO_OWN_IBAN,
    label: "Demo: Cont curent",
    bankBic: "FTMDMD2X",
  });
  const xml = demoStatementXml(deps.register, {
    accountIban: DEMO_OWN_IBAN,
    from: `${month}-07`,
    forMonth: month,
  });
  const { importId } = await startBankImport(db, actor, deps.storage, {
    originalName: `demo-statement-${month}.xml`,
    bytes: new TextEncoder().encode(xml),
  });
  const parsed = await ingestBankImport(db, actor, deps.storage, deps.parsers, { importId });
  if (parsed !== "parsed") throw new Error(`demo statement ended as ${parsed}`);
  await requestBankImportCommit(db, actor, { importId });
  const committed = await commitBankImport(db, actor, deps.storage, deps.parsers, { importId });
  if (committed !== "committed") throw new Error(`demo statement commit ended as ${committed}`);
  await runMatching(db, actor, { importId }, { auto: actor });

  const categories = new Map(
    (await listExpenseCategories(db, actor)).map((c) => [c.code, c.id] as const),
  );
  const { rows } = await listBankTransactions(db, actor, { tab: "debits", month });
  let categorized = 0;
  for (const row of rows) {
    const code = EXPENSE_CATEGORY[row.counterpartyName ?? ""];
    const categoryId = code ? categories.get(code) : undefined;
    if (!categoryId || row.categoryId) continue;
    await assignCategory(db, actor, { transactionId: row.id, categoryId, remember: true });
    categorized += 1;
  }
  await refreshReports(db, actor, { trigger: "manual" });
  return { skipped: false, lines: xml.split("<ROW ").length - 1, categorized, month };
}
