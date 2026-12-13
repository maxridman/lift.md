import { listSuppliers } from "@/modules/procurement";
import { SuppliersScreen } from "@/modules/procurement/ui/suppliers-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";

import { procurementReader } from "../_lib";
import { archiveSupplierAction, createSupplierAction, updateSupplierAction } from "../actions";

export const dynamic = "force-dynamic";

/** Procurement: suppliers (procurement.read; changes need procurement.manage). */
export default async function SuppliersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const actor = await procurementReader(locale);
  const suppliers = await listSuppliers(getDb(), actor, { includeArchived: true, limit: 500 });
  return (
    <SuppliersScreen
      suppliers={suppliers.map((s) => ({
        id: s.id,
        name: s.name,
        idno: s.idno,
        phone: s.phone,
        email: s.email,
        note: s.note,
        version: s.version,
        archived: s.archivedAt !== null,
      }))}
      canManage={can(actor, "procurement.manage")}
      actions={{
        create: createSupplierAction,
        update: updateSupplierAction,
        archive: archiveSupplierAction,
      }}
    />
  );
}
