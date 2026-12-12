import { notFound } from "next/navigation";

import { efacturaMode } from "@/composition";
import { getEFacturaSettings } from "@/modules/billing";
import { EFacturaSettingsScreen } from "@/modules/billing/ui/efactura-settings-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { billingReader } from "../../_lib";
import { saveEFacturaSettingsAction } from "../../actions";

export const dynamic = "force-dynamic";

/** Billing settings: the e-Factura API user (admin.integrations.manage). */
export default async function EFacturaSettingsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const actor = await billingReader(locale);
  if (!can(actor, "admin.integrations.manage")) notFound();
  const settings = await getEFacturaSettings(getDb(), actor, { mode: efacturaMode() });
  return <EFacturaSettingsScreen settings={settings} save={saveEFacturaSettingsAction} />;
}
