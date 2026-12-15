import { sql } from "drizzle-orm";

import {
  advanceStage,
  createFakeCrew,
  createFakePrepayment,
  createProject,
  createTask,
} from "../../../src/modules/projects";
import { createBuilding, createClient } from "../../../src/modules/register";
import { testIdno } from "../../factories/register-import";
import { withActor } from "./register-db";

/**
 * Payroll data for the payroll e2e spec (M8 phase 7). Payroll months freeze
 * once approved, and salaries and the bonus rate can only start after the
 * last frozen month and the latest rate, so a re-run on the same database
 * works in the first month after everything earlier runs left behind.
 */
export async function nextPayrollMonth(email: string): Promise<string> {
  return withActor(email, async (db) => {
    const { rows } = await db.execute<{ latest: string | null }>(sql`
      SELECT greatest(
               (SELECT max(month) FROM payroll.payroll_month),
               (SELECT max(lower(effective)) FROM payroll.bonus_rate),
               (SELECT max(lower(effective)) FROM payroll.base_salary),
               date_trunc('month', now() AT TIME ZONE 'Europe/Chisinau')::date - 1
             )::text AS latest`);
    const latest = rows[0]?.latest ?? "2026-11-01";
    const [y, m] = latest.split("-").map(Number) as [number, number];
    return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
  });
}

/**
 * An installation project whose installation stage was completed on the
 * 15th of `month` (YYYY-MM), with an installation task assigned to
 * `assigneeEmail` (who must hold projects.task.work). Written through the
 * projects services as `email` (a Global Admin).
 */
export async function seedCompletedInstallation(
  email: string,
  assigneeEmail: string,
  tag: string,
  month: string,
): Promise<{ number: string }> {
  return withActor(email, async (db, actor) => {
    const { rows } = await db.execute<{ id: string }>(
      sql`SELECT id FROM identity."user" WHERE email = ${assigneeEmail}`,
    );
    const deps = { now: () => new Date(`${month}-15T09:00:00Z`) };
    const { id: clientId } = await createClient(db, actor, {
      legalName: `Salarii ${tag} SRL`,
      legalAddress: "str. Ismail 1, Chișinău",
      idno: testIdno(),
    });
    const { id: buildingId } = await createBuilding(db, actor, {
      clientId,
      type: "commercial",
      addressLine: `bd. Dacia 7 ${tag}`,
    });
    const project = await createProject(
      db,
      actor,
      { title: `Montare ${tag}`, clientId, buildingId },
      deps,
    );
    await createTask(
      db,
      actor,
      {
        projectId: project.id,
        stage: "installation",
        title: "Montaj",
        assigneeId: rows[0]!.id,
      },
      deps,
    );
    for (const from of ["configuration", "ordering", "procurement", "installation"] as const) {
      await advanceStage(
        db,
        actor,
        { id: project.id, from },
        { ...deps, prepayment: createFakePrepayment(), crew: createFakeCrew() },
      );
    }
    return { number: project.number };
  });
}
