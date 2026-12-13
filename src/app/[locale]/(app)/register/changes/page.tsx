import { notFound } from "next/navigation";

import { companyLookup } from "@/composition";
import { listClientRegisterChanges } from "@/modules/register";
import { RegisterChangesScreen } from "@/modules/register/ui/register-changes-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { registerReader } from "../_lib";

export const dynamic = "force-dynamic";

/**
 * Register Changes (ADR-062, plan step 7): our clients whose company status,
 * leaders or founders changed in the recent state-register snapshots.
 * companydir.watch (accounting and the Head of Servicing by default, open
 * question 2) and companydir.read; without them the page does not exist.
 */
export default async function RegisterChangesPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const actor = await registerReader((await params).locale);
  if (!can(actor, "companydir.watch") || !can(actor, "companydir.read")) notFound();
  const rows = await listClientRegisterChanges(getDb(), actor, {}, { companyLookup });
  return <RegisterChangesScreen rows={rows} />;
}
