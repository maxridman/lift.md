/**
 * Loads the fake demo register (docs/TESTING.md section 8):
 *   pnpm db:seed [--as admin@example.com] [--scale 1..5]
 * It goes through the real XLSX import (dry run, then commit on the user's
 * behalf), so every row is validated and audited and every elevator gets a
 * QR sticker. Then last month gets confirmed stops, approved parts and
 * generated draft statements (scripts/seed/demo-month.ts), and three demo
 * projects with suppliers and purchase requests (scripts/seed/demo-projects.ts), demo
 * sales, demo bank lines and demo accounting (document contacts, a due
 * milestone, payroll; scripts/seed/demo-accounting.ts) and demo Telegram groups and
 * reports (scripts/seed/demo-telegram.ts), and demo tenders from the MTender
 * samples (scripts/seed/demo-tenders.ts). Running it again
 * changes nothing. Refused when NODE_ENV is
 * production. Needs a migrated database, object storage and one user with
 * register.import (by default the first Global Admin, from admin:create).
 */
import { parseArgs } from "node:util";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { periodLock, statementParsers, storageFromEnv, vatPolicy } from "../src/composition";
import { actorOnBehalfOf, createAuth, GLOBAL_ADMIN, listUsers } from "../src/modules/identity";
import {
  commitRegisterImport,
  getImportBatch,
  listImportRows,
  requestImportCommit,
  startRegisterImport,
  validateRegisterImport,
} from "../src/modules/register";
import { type PermissionCode, systemActor, type UserActor } from "../src/platform/actor";
import { createSecretBox, parseMasterKeys } from "../src/platform/crypto";
import { poolConfig } from "../src/platform/db";
import { parseServerEnv } from "../src/platform/env/env";
import { newId } from "../src/platform/ids";
import { writeWorkbook } from "../src/platform/spreadsheet";
import { seedDemoAccounting } from "./seed/demo-accounting";
import { seedDemoMonth } from "./seed/demo-month";
import { seedDemoProjects } from "./seed/demo-projects";
import { seedDemoReporting } from "./seed/demo-reporting";
import { seedDemoSales } from "./seed/demo-sales";
import { seedDemoTelegram } from "./seed/demo-telegram";
import { seedDemoCurrency } from "./seed/demo-currency";
import { seedDemoTenders } from "./seed/demo-tenders";
import { demoRegister, demoSheets } from "./seed/demo-register";

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { as: { type: "string" }, scale: { type: "string", default: "1" } },
  });
  const env = parseServerEnv(process.env);
  if (env.NODE_ENV === "production") throw new Error("db:seed never runs with NODE_ENV=production");

  const pool = new Pool(poolConfig(env.DATABASE_URL));
  const storage = storageFromEnv(env);
  try {
    const db = drizzle(pool);
    const requestId = newId();
    const lookup = systemActor("cli:db-seed", ["identity.user.manage"], { requestId });
    const users = (await listUsers(db, lookup)).filter((u) => u.status !== "deactivated");
    const user = values.as
      ? users.find((u) => u.email.toLowerCase() === values.as!.toLowerCase())
      : users.find((u) => u.role === GLOBAL_ADMIN);
    if (!user)
      throw new Error(values.as ? `no active user ${values.as}` : "run admin:create first");
    const actor = await actorOnBehalfOf(db, {
      userId: user.id,
      job: "seed",
      requestId,
      now: new Date(),
    });
    if (!actor?.permissions.has("register.import")) {
      throw new Error(`${user.email} lacks register.import`);
    }

    const register = demoRegister(Number(values.scale));
    const bytes = await writeWorkbook(demoSheets(register));
    const { batchId } = await startRegisterImport(db, actor, storage, {
      originalName: "demo-register.xlsx",
      bytes,
    });
    const worker = systemActor("worker:register.import", ["register.import"], { requestId });
    await validateRegisterImport(db, worker, storage, { batchId });
    const batch = await getImportBatch(db, actor, batchId);
    if (batch.status !== "validated" || (batch.errorCount ?? 0) > 0) {
      const { items } = await listImportRows(db, actor, { batchId, limit: 10 });
      for (const row of items) {
        console.error(`${row.sheet} row ${row.rowNo}: ${row.errors.map((e) => e.code).join(", ")}`);
      }
      throw new Error(`dry run ${batch.status} with ${batch.errorCount ?? 0} errors`);
    }
    const changes = Object.values(batch.summary).reduce(
      (n, s) => n + (s?.create ?? 0) + (s?.update ?? 0),
      0,
    );
    if (changes === 0) {
      console.log("The demo register is already loaded; nothing changed.");
    } else {
      await requestImportCommit(db, actor, { batchId });
      const outcome = await commitRegisterImport(db, actor, { batchId }, { periodLock });
      if (outcome !== "committed") throw new Error(`commit ended as ${outcome}`);
      console.log(
        `Demo register loaded as ${user.email}: ${register.clients.length} clients, ` +
          `${register.buildings.length} buildings, ${register.elevators.length} elevators.`,
      );
    }
    const month = await seedDemoMonth(db, actor);
    console.log(
      month.skipped
        ? `${month.month} already has statements; the demo month is left as it is.`
        : `Demo month ${month.month}: ${month.stops} confirmed stops, ${month.parts} approved parts, ` +
            `${month.statements} draft statements generated.`,
    );
    const projects = await seedDemoProjects(db, actor);
    console.log(
      projects.skipped
        ? "Demo projects already exist; left as they are."
        : `Demo projects: ${projects.projects} projects, ${projects.tasks} tasks, ` +
            `${projects.suppliers} suppliers, ${projects.requests} purchase requests.`,
    );
    // Uploaded files can only be attached by the person who uploaded them, so
    // the demo sales (a vendor specification PDF) run as the admin themselves,
    // with the same permissions the seed job was given.
    const person: UserActor = {
      kind: "user",
      userId: user.id,
      role: user.role,
      permissions: actor.permissions,
      requestId,
    };
    const sales = await seedDemoSales(db, person, { storage, vat: vatPolicy });
    console.log(
      sales.skipped
        ? "Demo sales already exist; left as they are."
        : `Demo sales: ${sales.opportunities} opportunities, ${sales.offers} offers (one approved).`,
    );
    const reporting = await seedDemoReporting(db, actor, {
      storage,
      parsers: statementParsers,
      register,
    });
    console.log(
      reporting.skipped
        ? "The demo bank account already exists; bank lines left as they are."
        : `Demo bank lines for ${reporting.month}: ${reporting.lines} lines, ` +
            `${reporting.categorized} expenses given a category; overview refreshed.`,
    );
    // Payroll codes are explicit-only (ADR-061): not a role default and not in
    // the Global Admin's set. The seed's own actor holds them in code, for the
    // demo employees and month only; no user is granted them.
    const payrollCodes: PermissionCode[] = ["payroll.read", "payroll.write", "payroll.approve"];
    const accountant: UserActor = {
      ...person,
      permissions: new Set([...person.permissions, ...payrollCodes]),
    };
    const accounting = await seedDemoAccounting(db, accountant);
    console.log(
      accounting.skipped
        ? "Demo accounting data already exists; left as it is."
        : `Demo accounting: ${accounting.contacts} document contacts, ` +
            `${accounting.milestonesDue} milestone made due, ${accounting.employees} employees, ` +
            `payroll ${accounting.month.slice(0, 7)} with ${accounting.lines} lines (draft).`,
    );
    if (accounting.payrollFrozen) {
      console.log("Payroll already has an approved or paid month; demo payroll left out.");
    }
    const currency = await seedDemoCurrency(db, person);
    console.log(
      currency.skipped
        ? "Exchange rates already exist; demo rates left out."
        : `Demo exchange rates: ${currency.days} days.`,
    );
    const tenders = await seedDemoTenders(db, actor);
    console.log(
      tenders.skipped
        ? "Tenders already exist; demo tenders left out."
        : `Demo tenders: ${tenders.kept} kept from the MTender samples, ` +
            `${tenders.participating} participating, ${tenders.declined} declined.`,
    );
    // Demo Telegram staff are real accounts (a set-password email each), so it needs the auth settings.
    if (env.APP_URL && env.BETTER_AUTH_SECRET && env.CREDENTIALS_MASTER_KEY) {
      const box = createSecretBox(parseMasterKeys(env.CREDENTIALS_MASTER_KEY));
      const auth = createAuth({ db, secret: env.BETTER_AUTH_SECRET, appUrl: env.APP_URL, box });
      const telegram = await seedDemoTelegram(db, person, {
        auth,
        box,
        appUrl: env.APP_URL,
        servicing: { periodLock },
      });
      console.log(
        telegram.skipped
          ? "Demo Telegram groups already exist; left as they are."
          : `Demo Telegram: 2 groups, 2 linked staff, ${telegram.reports} reports ` +
              `(${telegram.confirmed} confirmed, ${telegram.rejected} rejected, the rest waiting).`,
      );
    } else {
      console.log(
        "Demo Telegram left out: APP_URL, BETTER_AUTH_SECRET and CREDENTIALS_MASTER_KEY are needed.",
      );
    }
  } finally {
    storage.close();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(`db:seed failed: ${error instanceof Error ? error.message.split("\n")[0] : error}`);
  process.exit(1);
});
