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
  setMonthlyFee,
} from "../../../src/modules/register";
import { getCompanyProfile, isLockedFrom, saveCompanyProfile } from "../../../src/modules/billing";
import { recordIdlePeriod, recordSparePart } from "../../../src/modules/servicing";
import { PERMISSION_CODES, type UserActor } from "../../../src/platform/actor";
import { newId } from "../../../src/platform/ids";
import { testIdno } from "../../factories/register-import";
import { openPeriods } from "../../factories/billing";

/**
 * Register data for the QR e2e specs, written through the register services
 * as the given user (so audit rows and sticker tokens are real).
 */
export async function withActor<T>(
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

/** Statements can be approved only with the company's own details: made-up ones, unless saved. */
export async function ensureCompanyProfile(email: string) {
  return withActor(email, async (db, actor) => {
    if (await getCompanyProfile(db, actor)) return;
    await saveCompanyProfile(db, actor, {
      legalName: "Demo Lift SRL",
      idno: testIdno(),
      officeAddress: "str. Demo 1, Chișinău",
      legalAddress: "str. Demo 1, Chișinău",
      signerName: "Demo Director",
    });
  });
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
    return { buildingId, elevatorId, internalCode, token: await liveToken(db, elevatorId) };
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

export const deps = { periodLock: { isLockedFrom } };

/** A reported stop and a requested part, as a technician's phone would leave them. */
export async function seedFieldReports(email: string, elevatorId: string) {
  return withActor(email, async (db, actor) => {
    const idle = await recordIdlePeriod(
      db,
      actor,
      {
        elevatorId,
        from: new Date().toISOString().slice(0, 10),
        reason: "breakdown",
        note: "Ușa nu se închide",
      },
      deps,
    );
    const part = await recordSparePart(
      db,
      actor,
      {
        elevatorId,
        installedOn: new Date().toISOString().slice(0, 10),
        partName: "Contactor ușă",
        quantity: "2",
      },
      deps,
    );
    return { idleId: idle.id, partId: part.id };
  });
}

/** A residential client with one elevator under contract and a monthly fee from `fromMonth` on, to bill. */
export async function seedBillableContract(
  email: string,
  tag: string,
  feeBani: number,
  fromMonth = "2026-01",
) {
  return withActor(email, async (db, actor) => {
    const { id: clientId } = await createClient(db, actor, {
      legalName: `Asociația ${tag}`,
      legalAddress: "str. Ismail 12, Chișinău",
      idno: testIdno(),
    });
    const { id: buildingId } = await createBuilding(db, actor, {
      clientId,
      type: "residential",
      addressLine: `str. Ismail 12 ${tag}`,
    });
    const { id: elevatorId, internalCode } = await createElevator(db, actor, {
      buildingId,
      entrance: "1",
    });
    const { id: contractId } = await createContract(db, actor, {
      clientId,
      number: `${tag}/B-1`,
      signedOn: "2026-01-10",
      validFrom: `${fromMonth}-01`,
      idleFeePolicy: "pro_rata_calendar_days",
    });
    const unit = await attachElevatorToContract(
      db,
      actor,
      { contractId, elevatorId, coverageFrom: `${fromMonth}-01` },
      openPeriods,
    );
    await setMonthlyFee(
      db,
      actor,
      { contractUnitId: unit.id, fromMonth, monthlyFeeBani: feeBani },
      openPeriods,
    );
    return {
      clientName: `Asociația ${tag}`,
      contractId,
      contractNumber: `${tag}/B-1`,
      internalCode,
    };
  });
}

/** A client with one building, for a new project's site. */
export async function seedProjectSite(email: string, tag: string) {
  return withActor(email, async (db, actor) => {
    const clientName = `Proiect ${tag} SRL`;
    const { id: clientId } = await createClient(db, actor, {
      legalName: clientName,
      legalAddress: "str. Ismail 1, Chișinău",
      idno: testIdno(),
    });
    await createBuilding(db, actor, {
      clientId,
      type: "commercial",
      addressLine: `bd. Moscova 5 ${tag}`,
    });
    return { clientName };
  });
}

/** A client with one servicing contract and no files, for the contract files spec (ADR-101). */
export async function seedContractForFiles(email: string, tag: string) {
  return withActor(email, async (db, actor) => {
    const { id: clientId } = await createClient(db, actor, {
      legalName: `Asociația ${tag}`,
      legalAddress: "str. Ismail 5, Chișinău",
      idno: testIdno(),
    });
    const number = `${tag}/F-1`;
    const { id: contractId } = await createContract(db, actor, {
      clientId,
      number,
      signedOn: "2026-01-10",
      validFrom: "2026-01-01",
      idleFeePolicy: "pro_rata_calendar_days",
    });
    return { contractId, number, clientName: `Asociația ${tag}` };
  });
}
