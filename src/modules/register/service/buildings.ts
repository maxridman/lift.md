import type { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit } from "@/platform/outbox";
import { Conflict, NotFound, ValidationFailed } from "@/platform/problem";

import {
  insertBuilding,
  insertElevator,
  selectBuilding,
  selectCodeAreaFor,
  selectCodeAreas,
  selectElevator,
  takeElevatorNo,
  updateBuildingRow,
  updateElevatorRow,
} from "../db/register";
import { elevatorCode } from "../engine/elevator-code";
import {
  createBuildingSchema,
  type createClientWithBuildingSchema,
  createElevatorSchema,
  setBuildingTypeSchema,
  updateBuildingSchema,
  updateElevatorSchema,
} from "../schemas";
import { type ClientWriteResult, createClient, liveClient } from "./clients";
import { addressMoved } from "../engine/location";
import { issueTagInTx } from "./qr";
import { actingUserId, type Deps, mapConflicts, nowOf } from "./common";

/**
 * Buildings and elevators (docs/DATABASE.md section 3). A building's type
 * (residential or commercial) decides VAT, so it is set at creation and then
 * changed only by setBuildingType, which needs `register.building.set_type`
 * and a reason. Each building gets a company-wide number and a code area, and
 * each elevator the code "BO 1234 P 2" at creation (ADR-094), never changed.
 */
const BUILDING = "register.building.write" satisfies PermissionCode;
const CLIENT = "register.client.write" satisfies PermissionCode;
const SET_TYPE = "register.building.set_type" satisfies PermissionCode;
const ELEVATOR = "register.elevator.write" satisfies PermissionCode;

/** The code areas a building can be put in (BO Botanica, DU Durlești...), by code. */
export async function listCodeAreas(
  db: DbExecutor,
  ctx: ActorContext,
): Promise<{ code: string; name: string }[]> {
  authorize(ctx, "register.read");
  return selectCodeAreas(db);
}

/** The chosen area if it exists, else the one the locality falls in. */
async function codeAreaOf(
  db: DbExecutor,
  chosen: string | undefined,
  locality: string,
): Promise<string> {
  if (chosen === undefined) return selectCodeAreaFor(db, locality);
  const known = await selectCodeAreas(db);
  if (!known.some((a) => a.code === chosen)) {
    throw new ValidationFailed([{ path: "codeArea", code: "unknown_code_area" }]);
  }
  return chosen;
}

export async function createBuilding(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof createBuildingSchema>,
  deps: Deps = {},
): Promise<{ id: string }> {
  authorize(ctx, BUILDING);
  const data = createBuildingSchema.parse(input);
  const by = actingUserId(ctx, BUILDING);
  const id = newId();
  const now = nowOf(deps);
  await mapConflicts(() =>
    db.transaction(async (tx) => {
      await liveClient(tx, data.clientId);
      const codeArea = await codeAreaOf(tx, data.codeArea, data.locality);
      await insertBuilding(tx, {
        id,
        ...data,
        codeArea,
        createdAt: now,
        updatedAt: now,
        createdBy: by,
        updatedBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "register.building.create",
        entityType: "building",
        entityId: id,
        after: { ...data, codeArea },
      });
    }),
  );
  return { id };
}

/**
 * A new client and its first building in one transaction (Sales > Qualify,
 * Max 2026-12-14): register.client.write and register.building.write. Each
 * part audits as if made on its own, so the history reads the same.
 */
export async function createClientWithBuilding(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createClientWithBuildingSchema>,
  deps: Deps = {},
): Promise<ClientWriteResult & { buildingId: string }> {
  authorize(ctx, CLIENT);
  authorize(ctx, BUILDING);
  const { type, name, addressLine, locality, district, codeArea } = input;
  const client = {
    legalName: input.legalName,
    shortName: input.shortName,
    legalForm: input.legalForm,
    idno: input.idno,
    vatPayerCode: input.vatPayerCode,
    legalAddress: input.legalAddress,
    email: input.email,
    phone: input.phone,
    documentLocale: input.documentLocale,
    externalRef: input.externalRef,
    notes: input.notes,
    administrator: input.administrator,
  };
  return db.transaction(async (tx) => {
    const created = await createClient(tx, ctx, client, deps);
    const building = await createBuilding(
      tx,
      ctx,
      { clientId: created.id, type, name, addressLine, locality, district, codeArea },
      deps,
    );
    return { ...created, buildingId: building.id };
  });
}

export async function updateBuilding(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateBuildingSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, BUILDING);
  const { buildingId, ...data } = updateBuildingSchema.parse(input);
  const by = actingUserId(ctx, BUILDING);
  await db.transaction(async (tx) => {
    const before = await selectBuilding(tx, buildingId, true);
    if (!before || before.archivedAt) throw new NotFound();
    // A new address puts a confirmed pin back to "not checked" (grey) until someone looks (ADR-071).
    const recheck = before.locationCheckedAt !== null && addressMoved(before, data);
    // A new area only changes the codes of elevators added later; printed codes stay.
    if (data.codeArea !== undefined) await codeAreaOf(tx, data.codeArea, data.locality);
    await updateBuildingRow(tx, buildingId, {
      ...data,
      ...(recheck ? { locationCheckedAt: null, locationCheckedBy: null } : {}),
      updatedAt: nowOf(deps),
      updatedBy: by,
    });
    await recordAudit(tx, ctx, {
      action: "register.building.update",
      entityType: "building",
      entityId: buildingId,
      before: {
        name: before.name,
        addressLine: before.addressLine,
        locality: before.locality,
        district: before.district,
        codeArea: before.codeArea,
      },
      after: { ...data, ...(recheck ? { locationChecked: false } : {}) },
    });
  });
}

/** Residential or commercial; decides VAT on the building's fees, so it needs its own permission. */
export async function setBuildingType(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setBuildingTypeSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, SET_TYPE);
  const { buildingId, type, reason } = setBuildingTypeSchema.parse(input);
  const by = actingUserId(ctx, SET_TYPE);
  await db.transaction(async (tx) => {
    const before = await selectBuilding(tx, buildingId, true);
    if (!before || before.archivedAt) throw new NotFound();
    if (before.type === type) throw new Conflict("unchanged");
    await updateBuildingRow(tx, buildingId, { type, updatedAt: nowOf(deps), updatedBy: by });
    await recordAudit(tx, ctx, {
      action: "register.building.set_type",
      entityType: "building",
      entityId: buildingId,
      before: { type: before.type },
      after: { type, reason },
    });
    await emit(tx, ctx, {
      type: "register.building.type_changed.v1",
      aggregateType: "building",
      aggregateId: buildingId,
      payload: { buildingId, from: before.type, to: type },
    });
  });
}

export async function createElevator(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof createElevatorSchema>,
  deps: Deps = {},
): Promise<{ id: string; internalCode: string }> {
  authorize(ctx, ELEVATOR);
  const data = createElevatorSchema.parse(input);
  const by = actingUserId(ctx, ELEVATOR);
  const id = newId();
  const now = nowOf(deps);
  return mapConflicts(() =>
    db.transaction(async (tx) => {
      const parent = await selectBuilding(tx, data.buildingId, true);
      if (!parent || parent.archivedAt) throw new NotFound();
      const internalCode = elevatorCode({
        ...(await takeElevatorNo(tx, data.buildingId)),
        kind: data.kind,
      });
      await insertElevator(tx, {
        id,
        internalCode,
        ...data,
        createdAt: now,
        updatedAt: now,
        createdBy: by,
        updatedBy: by,
      });
      await recordAudit(tx, ctx, {
        action: "register.elevator.create",
        entityType: "elevator",
        entityId: id,
        after: { internalCode, ...data },
      });
      // Every elevator gets its sticker token at once (docs/ARCHITECTURE.md section 6).
      await issueTagInTx(tx, ctx, id, by, now);
      return { id, internalCode };
    }),
  );
}

export async function updateElevator(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updateElevatorSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, ELEVATOR);
  const { elevatorId, ...data } = updateElevatorSchema.parse(input);
  const by = actingUserId(ctx, ELEVATOR);
  await db.transaction(async (tx) => {
    const before = await selectElevator(tx, elevatorId, true);
    if (!before || before.archivedAt) throw new NotFound();
    await updateElevatorRow(tx, elevatorId, { ...data, updatedAt: nowOf(deps), updatedBy: by });
    await recordAudit(tx, ctx, {
      action: "register.elevator.update",
      entityType: "elevator",
      entityId: elevatorId,
      before: {
        kind: before.kind,
        status: before.status,
        entrance: before.entrance,
        registrationNo: before.registrationNo,
        manufacturer: before.manufacturer,
        model: before.model,
        serialNo: before.serialNo,
        capacityKg: before.capacityKg,
        stops: before.stops,
        commissionedOn: before.commissionedOn,
      },
      after: { ...data },
    });
  });
}
