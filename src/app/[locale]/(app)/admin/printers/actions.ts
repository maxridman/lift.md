"use server";

import { runAction } from "@/modules/identity";
import {
  addDemoPrinter,
  addDemoPrinterSchema,
  addPrinter,
  addPrinterSchema,
  cancelPrintJob,
  printerIdSchema,
  printJobIdSchema,
  rotatePrinterSecret,
  testPrint,
  testPrintSchema,
  updatePrinter,
  updatePrinterSchema,
} from "@/modules/printing";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";

/** Admin, Printers (ADR-071): printing.printers.manage; the services authorize. */
const PAGE = { revalidate: ["/[locale]/admin/printers"] } as const;

export async function addPrinterAction(raw: unknown) {
  return runAction(raw, addPrinterSchema, (ctx, i) => addPrinter(getDb(), ctx, i), {
    ...PAGE,
    name: "printing.addPrinter",
  });
}

export async function addDemoPrinterAction(raw: unknown) {
  return runAction(
    raw,
    addDemoPrinterSchema,
    (ctx, i) => addDemoPrinter(getDb(), ctx, i, { demoKey: serverEnv().BETTER_AUTH_SECRET }),
    { ...PAGE, name: "printing.addDemoPrinter" },
  );
}

export async function updatePrinterAction(raw: unknown) {
  return runAction(raw, updatePrinterSchema, (ctx, i) => updatePrinter(getDb(), ctx, i), {
    ...PAGE,
    name: "printing.updatePrinter",
  });
}

export async function rotatePrinterSecretAction(raw: unknown) {
  return runAction(raw, printerIdSchema, (ctx, i) => rotatePrinterSecret(getDb(), ctx, i), {
    ...PAGE,
    name: "printing.rotatePrinterSecret",
  });
}

export async function testPrintAction(raw: unknown) {
  return runAction(raw, testPrintSchema, (ctx, i) => testPrint(getDb(), ctx, i), {
    ...PAGE,
    name: "printing.testPrint",
  });
}

export async function cancelPrintJobAction(raw: unknown) {
  return runAction(raw, printJobIdSchema, (ctx, i) => cancelPrintJob(getDb(), ctx, i), {
    ...PAGE,
    name: "printing.cancelPrintJob",
  });
}
