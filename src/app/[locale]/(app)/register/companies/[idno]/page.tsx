import { notFound } from "next/navigation";

import { companyLookup } from "@/composition";
import { getRegisterCompany } from "@/modules/register";
import { CompanyDetailScreen } from "@/modules/register/ui/company-detail-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { orNotFound, registerReader } from "../../_lib";

export const dynamic = "force-dynamic";

/**
 * One company from Company Search (ADR-062): the state register's details,
 * founders included (register.read and companydir.read; otherwise, or for an
 * IDNO that isn't in the register copy, a 404). "Add as Client" needs
 * register.client.write; `?add=1` (a search row's "Add as Client") opens its form.
 */
export default async function CompanyPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; idno: string }>;
  searchParams: Promise<{ add?: string }>;
}) {
  const { locale, idno } = await params;
  const { add } = await searchParams;
  const actor = await registerReader(locale);
  if (!can(actor, "companydir.read")) notFound();
  const view = await orNotFound(getRegisterCompany(getDb(), actor, { idno }, { companyLookup }));
  if (!view) notFound();
  return (
    <CompanyDetailScreen
      view={view}
      canAdd={can(actor, "register.client.write")}
      startAdding={add === "1"}
    />
  );
}
