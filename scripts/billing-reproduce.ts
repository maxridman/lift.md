/**
 * Recomputes stored statement versions with the billing engine and compares
 * them with what was saved (M2 phase 12, docs/TESTING.md section 3):
 *   pnpm billing:reproduce [--month 2026-11]
 * Read only, safe on any database. Exits 1 when a version differs, so a
 * deploy or a parallel-run check can stop on it.
 */
import { parseArgs } from "node:util";

import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import { reproduceStatements } from "../src/modules/billing";
import { systemActor } from "../src/platform/actor";
import { poolConfig } from "../src/platform/db";
import { newId } from "../src/platform/ids";

async function main(): Promise<number> {
  const { values } = parseArgs({ options: { month: { type: "string" } } });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const pool = new Pool(poolConfig(url));
  try {
    const actor = systemActor("cli:billing-reproduce", ["billing.read"], { requestId: newId() });
    const { checked, mismatches } = await reproduceStatements(drizzle(pool), actor, {
      month: values.month,
    });
    for (const m of mismatches) {
      console.error(
        `${m.month} statement ${m.statementId} v${m.versionNo} (${m.status}): ${m.reason}` +
          (m.detail ? ` - ${m.detail}` : ""),
      );
    }
    console.log(
      `${checked} statement versions checked${values.month ? ` for ${values.month}` : ""}; ` +
        `${mismatches.length} differ.`,
    );
    return mismatches.length === 0 ? 0 : 1;
  } finally {
    await pool.end();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      `billing:reproduce failed: ${error instanceof Error ? error.message.split("\n")[0] : error}`,
    );
    process.exit(2);
  },
);
