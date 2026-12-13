import { notFound } from "next/navigation";

import { listOffersAwaitingApproval } from "@/modules/sales";
import { ApprovalsScreen } from "@/modules/sales/ui/approvals-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { salesNames, salesReader } from "../_lib";

export const dynamic = "force-dynamic";

/** Offers waiting for a decision (sales.offer.approve). */
export default async function ApprovalsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await salesReader(locale);
  if (!can(actor, "sales.offer.approve")) notFound();
  const [offers, names] = await Promise.all([
    listOffersAwaitingApproval(getDb(), actor),
    salesNames(actor),
  ]);
  return (
    <ApprovalsScreen
      offers={offers.map((o) => ({
        id: o.id,
        number: o.number,
        version: o.version,
        opportunityId: o.opportunityId,
        opportunityNumber: o.opportunityNumber,
        title: o.title,
        grossBani: o.grossBani,
        submittedAt: o.submittedAt?.toISOString() ?? null,
        submittedBy: o.submittedBy ? (names.get(o.submittedBy) ?? null) : null,
      }))}
    />
  );
}
