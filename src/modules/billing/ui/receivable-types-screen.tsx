"use client";

import { Pencil, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  DataTable,
  type SortableColumn,
  PageHeader,
  SchemaFormDrawer,
  useTableUrlState,
} from "@/ui";

import type { ReceivableTypeRow } from "../db/receivables";
import { createReceivableTypeSchema, updateReceivableTypeSchema } from "../schemas";
import { typeLabel } from "./receivable-type-label";
import { receivableTypeTableDef } from "./table-defs";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * Receivable types (CRM revision 1, remarks 9 and 10, ADR-074): the one list
 * a receivable or a payment can be against. The Accountant and the Admin
 * (`billing.receivable_type.manage`) add, rename and archive types; the five
 * built-in ones keep their translated names unless renamed. Never deleted.
 */
export function ReceivableTypesScreen({
  types,
  canManage,
  create,
  update,
}: {
  types: readonly ReceivableTypeRow[];
  canManage: boolean;
  create: Action;
  update: Action;
}) {
  const t = useTranslations("billing.typesSettings");
  const tt = useTranslations("billing.receivableTypes");
  const locale = useLocale();
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(receivableTypeTableDef);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ReceivableTypeRow | null>(null);
  const rows = types.toSorted((a, b) => typeLabel(tt, a).localeCompare(typeLabel(tt, b), locale));

  const columns: SortableColumn<ReceivableTypeRow>[] = [
    {
      id: "name",
      header: t("name"),
      hideable: false,
      card: "title",
      sortValue: (r) => typeLabel(tt, r),
      cell: (r) => (
        <span className="flex items-center gap-2 font-medium">
          {typeLabel(tt, r)}
          {r.code ? <Badge tone="neutral">{t("builtin")}</Badge> : null}
        </span>
      ),
    },
    {
      id: "status",
      header: t("status"),
      card: "badge",
      sortValue: (r) => t(r.archivedAt ? "archived" : "active"),
      cell: (r) =>
        r.archivedAt ? (
          <Badge tone="neutral">{t("archived")}</Badge>
        ) : (
          <Badge tone="success">{t("active")}</Badge>
        ),
    },
    {
      id: "actions",
      header: t("edit"),
      hideable: false,
      sortable: false,
      cell: (r) =>
        canManage ? (
          <Button variant="ghost" size="sm" iconLeft={<Pencil />} onClick={() => setEditing(r)}>
            {t("edit")}
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("title") }]}
        actions={
          canManage ? (
            <Button
              data-guide="receivable-types.new"
              variant="primary"
              iconLeft={<Plus />}
              onClick={() => setAdding(true)}
            >
              {t("add")}
            </Button>
          ) : null
        }
      />
      <DataTable
        tableId="billing-receivable-types"
        label={t("title")}
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("empty") }}
      />
      {adding ? (
        <SchemaFormDrawer
          open
          onOpenChange={setAdding}
          formId="add-receivable-type"
          title={t("add")}
          schema={createReceivableTypeSchema}
          defaults={{ name: "" }}
          fields={[{ name: "name", label: t("name"), required: true }]}
          action={create}
          success={t("saved")}
        />
      ) : null}
      {editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setEditing(null)}
          formId="edit-receivable-type"
          title={t("editTitle")}
          schema={updateReceivableTypeSchema}
          defaults={{
            typeId: editing.id,
            name: editing.name,
            archived: editing.archivedAt !== null,
          }}
          fields={[
            { name: "name", label: t("name"), required: true },
            { name: "archived", label: t("archive"), kind: "checkbox" },
          ]}
          action={update}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
