import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import {
  attachElevatorToContract,
  createBuilding,
  createClient,
  createContract,
  createElevator,
  rotateQrTag,
} from "../../../src/modules/register";
import { PERMISSION_CODES, type UserActor } from "../../../src/platform/actor";
import { newId } from "../../../src/platform/ids";
import { testIdno } from "../../factories/register-import";
import { openPeriods } from "../../factories/billing";

/**
 * Register data for the QR e2e specs, written through the register services
 * as the given user (so audit rows and sticker tokens are real).
 */
async function withActor<T>(
  email: string,
  work: (db: NodePgDatabase, actor: UserActor) => Promise<T>,
) {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  try {
    const db: NodePgDatabase = drizzle(pool);
    const { rows } = await db.execute<{ id: string }>(
      sql`SELECT id FROM identity."user" WHERE email = ${email}`,
    );
    const actor: UserActor = {
      kind: "user",
      userId: rows[0]!.id,
      role: "global_admin",
      permissions: new Set(PERMISSION_CODES),
      requestId: newId(),
    };
    return await work(db, actor);
  } finally {
    await pool.end();
  }
}

export async function seedServicedElevator(email: string, tag: string) {
  return withActor(email, async (db, actor) => {
    const { id: clientId } = await createClient(db, actor, {
      legalName: `Asociația ${tag}`,
      legalAddress: "str. Dacia 7, Chișinău",
      idno: testIdno(),
    });
    const { id: buildingId } = await createBuilding(db, actor, {
      clientId,
      type: "residential",
      addressLine: `str. Dacia 7 ${tag}`,
    });
    const { id: elevatorId, internalCode } = await createElevator(db, actor, {
      buildingId,
      entrance: "2",
    });
    const { id: contractId } = await createContract(db, actor, {
      clientId,
      number: `${tag}/S-1`,
      signedOn: "2026-01-10",
      validFrom: "2026-01-01",
      idleFeePolicy: "pro_rata_calendar_days",
    });
    await attachElevatorToContract(
      db,
      actor,
      {
        contractId,
        elevatorId,
        coverageFrom: "2026-01-01",
      },
      openPeriods,
    );
    return { elevatorId, internalCode, token: await liveToken(db, elevatorId) };
  });
}

async function liveToken(db: NodePgDatabase, elevatorId: string): Promise<string> {
  const { rows } = await db.execute<{ token: string }>(sql`
    SELECT token FROM register.elevator_qr_tag WHERE elevator_id = ${elevatorId} AND revoked_at IS NULL`);
  return rows[0]!.token;
}

export async function rotateSticker(email: string, elevatorId: string): Promise<string> {
  return withActor(email, async (db, actor) => {
    const { rows } = await db.execute<{ id: string }>(sql`
      SELECT id FROM register.elevator_qr_tag WHERE elevator_id = ${elevatorId} AND revoked_at IS NULL`);
    await rotateQrTag(db, actor, { elevatorId, tagId: rows[0]!.id, reason: "e2e sticker damaged" });
    return liveToken(db, elevatorId);
  });
}

export async function scanCount(elevatorId: string): Promise<number> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  try {
    const { rows } = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM servicing.qr_scan WHERE elevator_id = $1",
      [elevatorId],
    );
    return rows[0]!.n;
  } finally {
    await pool.end();
  }
}
