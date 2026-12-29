"use client";

import { Archive, Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  ConfirmDialog,
  DataTable,
  type SortableColumn,
  defineTableState,
  PageHeader,
  SchemaFormDrawer,
  useActionRunner,
  useTableUrlState,
} from "@/ui";

import { createSupplierSchema, updateSupplierSchema } from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** What the screen shows of a supplier (serializable). */
export interface SupplierView {
  id: string;
  name: string;
  idno: string | null;
  phone: string | null;
  email: string | null;
  note: string | null;
  version: number;
  archived: boolean;
}

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [500],
  defaultPageSize: 500,
});

/**
 * Suppliers (M4 phase 7, ADR-058): who procurement orders from. Add, edit and
 * archive show only with procurement.manage; the service checks again.
 */
export function SuppliersScreen({
  suppliers,
  canManage,
  actions,
}: {
  suppliers: SupplierView[];
  canManage: boolean;
  actions: { create: Action; update: Action; archive: Action };
}) {
  const t = useTranslations("procurement.suppliers");
  const tn = useTranslations("nav");
  const run = useActionRunner();
  const [state, setState] = useTableUrlState(tableDef);
  const [editing, setEditing] = useState<SupplierView | "new" | null>(null);
  const [archiving, setArchiving] = useState<SupplierView | null>(null);

  const columns: SortableColumn<SupplierView>[] = [
    {
      id: "name",
      header: t("name"),
      card: "title",
      hideable: false,
      sortValue: (s) => s.name,
      cell: (s) => <span className="font-medium">{s.name}</span>,
    },
    {
      id: "idno",
      header: t("idno"),
      card: "subtitle",
      nowrap: true,
      sortValue: (s) => s.idno,
      cell: (s) => <span className="numeric">{s.idno ?? ""}</span>,
    },
    {
      id: "phone",
      header: t("phone"),
      nowrap: true,
      sortValue: (s) => s.phone,
      cell: (s) => s.phone ?? "",
    },
    { id: "email", header: t("email"), sortValue: (s) => s.email, cell: (s) => s.email ?? "" },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (s) => t(s.archived ? "archived" : "active"),
      cell: (s) =>
        s.archived ? (
          <Badge tone="neutral">{t("archived")}</Badge>
        ) : (
          <Badge tone="success">{t("active")}</Badge>
        ),
    },
    ...(canManage
      ? [
          {
            id: "actions",
            header: t("actions"),
            align: "end" as const,
            sortable: false as const,
            cell: (s: SupplierView) =>
              s.archived ? null : (
                <span className="flex justify-end gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    iconLeft={<Pencil />}
                    onClick={() => setEditing(s)}
                  >
                    {t("edit")}
                  </Button>
                  <Button
                    data-guide="suppliers.archive"
                    size="sm"
                    variant="ghost"
                    iconLeft={<Archive />}
                    onClick={() => setArchiving(s)}
                  >
                    {t("archive")}
                  </Button>
                </span>
              ),
          },
        ]
      : []),
  ];

  const fields = [
    { name: "name", label: t("name"), required: true },
    { name: "idno", label: t("idno") },
    { name: "phone", label: t("phone"), kind: "tel" as const },
    { name: "email", label: t("email"), kind: "email" as const },
    { name: "note", label: t("note"), kind: "textarea" as const },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupProcurement") }, { label: t("title") }]}
        actions={
          canManage ? (
            <Button
              data-guide="suppliers.new"
              variant="primary"
              iconLeft={<Plus />}
              onClick={() => setEditing("new")}
            >
              {t("new")}
            </Button>
          ) : null
        }
      />
      <DataTable
        tableId="procurement-suppliers"
        label={t("title")}
        columns={columns}
        rows={suppliers}
        getRowId={(s) => s.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty") }}
      />
      {editing === "new" ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setEditing(null)}
          formId="supplier"
          title={t("new")}
          schema={createSupplierSchema}
          defaults={{}}
          fields={fields}
          action={actions.create}
          success={t("created")}
        />
      ) : editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setEditing(null)}
          formId="supplier"
          title={t("editTitle", { name: editing.name })}
          schema={updateSupplierSchema}
          defaults={{
            id: editing.id,
            version: editing.version,
            name: editing.name,
            idno: editing.idno ?? "",
            phone: editing.phone ?? "",
            email: editing.email ?? "",
            note: editing.note ?? "",
          }}
          fields={fields}
          action={actions.update}
          success={t("saved")}
        />
      ) : null}
      <ConfirmDialog
        guideId="suppliers.archive-yes"
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={t("archiveTitle")}
        description={t("archiveDescription")}
        confirmLabel={t("archive")}
        tone="danger"
        onConfirm={async () => {
          if (!archiving) return;
          await run(() => actions.archive({ id: archiving.id }), t("archivedDone"));
          setArchiving(null);
        }}
      />
    </>
  );
}
