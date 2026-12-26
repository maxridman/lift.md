/**
 * Module boundaries in SQL (docs/ARCHITECTURE.md 4.1 rule 6, ADR-060): a
 * migration statement may read (FROM or JOIN) tables of one module schema
 * only. Other modules are read through their published `v_public_*` views,
 * which are exempt. The few older trigger checks that read another module on
 * purpose are listed in ALLOWED with the decision that made them.
 *
 * In application code, the published views and the reporting views are read
 * only by `src/modules/reporting/db/`, behind the reporting permission checks
 * (the views run with their owner's rights, so the grant alone checks nothing).
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const MODULE_SCHEMAS = new Set([
  "audit",
  "bank",
  "billing",
  "companydir",
  "currency",
  "documents",
  "identity",
  "notifications",
  "platform",
  "procurement",
  "projects",
  "register",
  "reporting",
  "sales",
  "servicing",
]);

/** Migrations whose cross-schema reads were decided deliberately. */
export const ALLOWED: Record<string, string> = {
  "0033_projects_foundation.sql": "ADR-058: project site and assignee checks in triggers",
  "0034_procurement_foundation.sql": "ADR-058: request origin checks in triggers",
  "0035_sales_foundation.sql": "ADR-059: opportunity site and owner checks in triggers",
  "0037_projects_sales_link.sql": "ADR-059: project and sales contract link checks",
  "0081_sales_manual_contract.sql":
    "ADR-082: the sales contract guard (0037) rewritten for contracts made by hand",
};

const READ = /\b(?:FROM|JOIN)\s+"?([a-z_]+)"?\s*\.\s*"?([a-z_]+)"?/gi;

/** Schemas a statement reads, leaving out published views. */
export function schemasRead(statement: string): string[] {
  const code = statement.replace(/--[^\n]*/g, "");
  const found = new Set<string>();
  for (const m of code.matchAll(READ)) {
    const [schema, name] = [m[1]!.toLowerCase(), m[2]!.toLowerCase()];
    if (MODULE_SCHEMAS.has(schema) && !name.startsWith("v_public_")) found.add(schema);
  }
  return [...found].sort();
}

/** Problems in one migration file: statements that read more than one module. */
export function checkMigration(file: string, sql: string): string[] {
  if (file in ALLOWED) return [];
  return sql.split("--> statement-breakpoint").flatMap((statement, i) => {
    const schemas = schemasRead(statement);
    return schemas.length > 1
      ? [`${file}, statement ${i + 1}: reads ${schemas.join(", ")} (use their v_public_* views)`]
      : [];
  });
}

const REPORTING_READ = /\b(v_public_[a-z_]+|reporting\.(?:mv_[a-z_]+|refresh_all))\b/;
const REPORTING_DB = "src/modules/reporting/db/";

/** Problems in one source file (path relative to the repo root). */
export function checkSource(file: string, code: string): string[] {
  if (file.startsWith(REPORTING_DB) || /\.test\.tsx?$/.test(file)) return [];
  const hit = REPORTING_READ.exec(code);
  return hit
    ? [`${file}: reads ${hit[1]} (only ${REPORTING_DB} may, behind a permission check)`]
    : [];
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(e.name) ? [full] : [];
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = path.resolve(import.meta.dirname, "..");
  const dir = path.join(root, "drizzle");
  const problems = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((f) => checkMigration(f, readFileSync(path.join(dir, f), "utf8")))
    .concat(
      sourceFiles(path.join(root, "src")).flatMap((f) =>
        checkSource(path.relative(root, f), readFileSync(f, "utf8")),
      ),
    );
  if (problems.length > 0) {
    console.error(`Cross-module SQL reads:\n${problems.map((p) => `- ${p}`).join("\n")}`);
    process.exit(1);
  }
  console.log("SQL module boundaries hold.");
}
