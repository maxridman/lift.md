/**
 * Module boundaries in SQL (docs/ARCHITECTURE.md 4.1 rule 6, ADR-060): a
 * migration statement may read (FROM or JOIN) tables of one module schema
 * only. Other modules are read through their published `v_public_*` views,
 * which are exempt. The few older trigger checks that read another module on
 * purpose are listed in ALLOWED with the decision that made them.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const MODULE_SCHEMAS = new Set([
  "audit",
  "bank",
  "billing",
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = path.resolve(import.meta.dirname, "../drizzle");
  const problems = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((f) => checkMigration(f, readFileSync(path.join(dir, f), "utf8")));
  if (problems.length > 0) {
    console.error(`Cross-module SQL reads:\n${problems.map((p) => `- ${p}`).join("\n")}`);
    process.exit(1);
  }
  console.log("SQL module boundaries hold.");
}
