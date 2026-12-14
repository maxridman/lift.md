import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, actingUser, authorize, can } from "@/platform/actor";
import { type Db, postgresError } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Conflict, Forbidden, NotFound } from "@/platform/problem";

import { insertPrinter, selectPrinter, selectPrinters, updatePrinterRow } from "../db/printing";
import {
  DEMO_STATES,
  type DemoState,
  type PrinterKind,
  type PrinterStatus,
} from "../engine/status";
import {
  demoSecret,
  hashSecret,
  MANAGE,
  newSecret,
  nowOf,
  type PrintingDeps,
  SEND,
} from "./common";

/**
 * Printers (ADR-072): an admin (`printing.printers.manage`) adds a Zebra by
 * its serial number and gets a one-time secret to type into the printer, or
 * adds the demo printer, which runs inside the worker and shows what it
 * printed. Everyone who may send stickers sees the list to pick one.
 */
export interface PrinterView {
  id: string;
  name: string;
  kind: PrinterKind;
  /** Null for people who may only send to printers. */
  serial: string | null;
  enabled: boolean;
  status: PrinterStatus;
  statusDetail: string | null;
  demoState: DemoState | null;
  lastSeenAt: string | null;
}

export async function listPrinters(db: Db, ctx: ActorContext): Promise<PrinterView[]> {
  if (!can(ctx, MANAGE) && !can(ctx, SEND)) throw new Forbidden(MANAGE);
  const rows = await selectPrinters(db);
  return rows
    .filter((r) => r.enabled || can(ctx, MANAGE))
    .map((r) => ({
      id: r.id,
      name: r.name,
      kind: r.kind as PrinterKind,
      // The serial is the printer's login name: only printer admins see it.
      serial: can(ctx, MANAGE) ? r.serial : null,
      enabled: r.enabled,
      status: r.status as PrinterStatus,
      statusDetail: r.statusDetail,
      demoState: (r.demoState as DemoState | null) ?? null,
      lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
    }));
}

const name = z.string().trim().min(1).max(100);

export const addPrinterSchema = z.object({
  name,
  /** As printed on the printer's configuration label. */
  serial: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9-]{4,40}$/)
    // DEMO- is kept for the demo printer, so a real one can't take its login.
    .refine((serial) => !serial.startsWith("DEMO-")),
});

function serialTaken(error: unknown): never {
  if (postgresError(error)?.code === "23505") throw new Conflict("printer_serial_taken");
  throw error;
}

/** Adds a Zebra printer; the secret comes back once and is stored hashed. */
export async function addPrinter(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof addPrinterSchema>,
  deps: PrintingDeps = {},
): Promise<{ id: string; serial: string; secret: string }> {
  authorize(ctx, MANAGE);
  const data = addPrinterSchema.parse(input);
  const by = actingUser(ctx, MANAGE);
  const id = newId();
  const secret = newSecret(deps);
  const now = nowOf(deps);
  await db
    .transaction(async (tx) => {
      await insertPrinter(tx, {
        id,
        name: data.name,
        kind: "zebra",
        serial: data.serial,
        secretHash: hashSecret(secret),
        createdBy: by,
        createdAt: now,
        updatedAt: now,
      });
      await recordAudit(tx, ctx, {
        action: "printing.printer.create",
        entityType: "printer",
        entityId: id,
        after: { name: data.name, serial: data.serial, kind: "zebra" },
      });
    })
    .catch(serialTaken);
  return { id, serial: data.serial, secret };
}

/** Adds the demo printer (one at most): a simulated Zebra inside the worker. */
export async function addDemoPrinter(
  db: Db,
  ctx: ActorContext,
  input: { name: string },
  deps: PrintingDeps,
): Promise<{ id: string }> {
  authorize(ctx, MANAGE);
  const printerName = name.parse(input.name);
  const by = actingUser(ctx, MANAGE);
  if (!deps.demoKey) throw new Error("demo printer key missing");
  const serial = "DEMO-ZD421T";
  const id = newId();
  const now = nowOf(deps);
  await db
    .transaction(async (tx) => {
      await insertPrinter(tx, {
        id,
        name: printerName,
        kind: "demo",
        serial,
        secretHash: hashSecret(demoSecret(deps.demoKey!, serial)),
        demoState: "ready",
        createdBy: by,
        createdAt: now,
        updatedAt: now,
      });
      await recordAudit(tx, ctx, {
        action: "printing.printer.create",
        entityType: "printer",
        entityId: id,
        after: { name: printerName, serial, kind: "demo" },
      });
    })
    .catch(serialTaken);
  return { id };
}

export const addDemoPrinterSchema = z.object({ name });
export const printerIdSchema = z.object({ id: z.uuid() });

export const updatePrinterSchema = z.object({
  id: z.uuid(),
  name: name.optional(),
  enabled: z.boolean().optional(),
  demoState: z.enum(DEMO_STATES).optional(),
});

/** Renames, disables or enables a printer, or sets what the demo printer pretends. */
export async function updatePrinter(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof updatePrinterSchema>,
  deps: PrintingDeps = {},
): Promise<void> {
  authorize(ctx, MANAGE);
  const { id, ...change } = updatePrinterSchema.parse(input);
  await db.transaction(async (tx) => {
    const row = await selectPrinter(tx, id, true);
    if (!row) throw new NotFound();
    if (change.demoState && row.kind !== "demo") throw new Conflict("not_demo_printer");
    const before = { name: row.name, enabled: row.enabled, demoState: row.demoState };
    const after = { ...before, ...change };
    await updatePrinterRow(tx, id, change, nowOf(deps));
    await recordAudit(tx, ctx, {
      action: change.enabled === false ? "printing.printer.disable" : "printing.printer.update",
      entityType: "printer",
      entityId: id,
      before,
      after,
    });
  });
}

/** A new secret for a Zebra (the old one stops working at its next login). */
export async function rotatePrinterSecret(
  db: Db,
  ctx: ActorContext,
  input: { id: string },
  deps: PrintingDeps = {},
): Promise<{ secret: string }> {
  authorize(ctx, MANAGE);
  const id = z.uuid().parse(input.id);
  const secret = newSecret(deps);
  await db.transaction(async (tx) => {
    const row = await selectPrinter(tx, id, true);
    if (!row) throw new NotFound();
    if (row.kind !== "zebra") throw new Conflict("not_zebra_printer");
    await updatePrinterRow(tx, id, { secretHash: hashSecret(secret) }, nowOf(deps));
    await recordAudit(tx, ctx, {
      action: "printing.printer.secret_rotated",
      entityType: "printer",
      entityId: id,
    });
  });
  return { secret };
}
