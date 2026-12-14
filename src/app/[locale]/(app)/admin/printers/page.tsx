import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listPrinters, listPrintJobs } from "@/modules/printing";
import { PrintersScreen } from "@/modules/printing/ui/printers-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";
import { newId } from "@/platform/ids";

import {
  addDemoPrinterAction,
  addPrinterAction,
  cancelPrintJobAction,
  rotatePrinterSecretAction,
  testPrintAction,
  updatePrinterAction,
} from "./actions";

export const dynamic = "force-dynamic";

/** Administration, Printers (printing.printers.manage, ADR-071). */
export default async function PrintersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "printing.printers.manage")) notFound();
  const db = getDb();
  const [printers, jobs] = await Promise.all([
    listPrinters(db, actor),
    listPrintJobs(db, actor, { limit: 20 }),
  ]);
  return (
    <PrintersScreen
      printers={printers}
      jobs={jobs}
      setupUrl={serverEnv().PRINT_GATEWAY_PUBLIC_URL ?? null}
      actions={{
        add: addPrinterAction,
        addDemo: addDemoPrinterAction,
        update: updatePrinterAction,
        rotate: rotatePrinterSecretAction,
        testPrint: testPrintAction,
        cancel: cancelPrintJobAction,
      }}
    />
  );
}
