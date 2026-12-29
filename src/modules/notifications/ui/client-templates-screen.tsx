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
  defineTableState,
  type FieldSpec,
  PageHeader,
  SchemaFormDrawer,
  useTableUrlState,
} from "@/ui";

import type { ClientTemplateRow } from "../db/client-messages";
import {
  CLIENT_TEMPLATE_CHANNELS,
  CLIENT_TEMPLATE_FIELDS,
  CLIENT_TEMPLATE_PURPOSES,
  createClientTemplateSchema,
  updateClientTemplateSchema,
} from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const tableDef = defineTableState({
  defaultSort: [],
  filters: {},
  pageSizes: [200],
  defaultPageSize: 200,
});

/**
 * Client message templates (CRM revision 2 PR H2, ADR-086): the SMS and
 * email texts for debtor reminders, payment notices and stage notices, in
 * Romanian and Russian with `{fields}`. The Admin and the Accountant
 * (`notifications.template.manage`) edit them; senders only read them.
 * Archived, never deleted: the message log keeps pointing at them.
 */
export function ClientTemplatesScreen({
  templates,
  stages,
  canManage,
  create,
  update,
}: {
  templates: readonly ClientTemplateRow[];
  /** Project stage codes with their names, for stage notices. */
  stages: readonly { value: string; label: string }[];
  canManage: boolean;
  create: Action;
  update: Action;
}) {
  const t = useTranslations("notifications.clientTemplates");
  const tn = useTranslations("nav");
  const locale = useLocale();
  const [state, setState] = useTableUrlState(tableDef);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ClientTemplateRow | null>(null);
  const rows = templates.toSorted(
    (a, b) =>
      Number(a.archivedAt !== null) - Number(b.archivedAt !== null) ||
      a.name.localeCompare(b.name, locale),
  );
  const stageName = (code: string | null) =>
    code ? (stages.find((s) => s.value === code)?.label ?? code) : t("anyStage");

  const columns: SortableColumn<ClientTemplateRow>[] = [
    {
      id: "name",
      header: t("name"),
      hideable: false,
      card: "title",
      sortValue: (r) => r.name,
      cell: (r) => r.name,
    },
    {
      id: "purpose",
      header: t("purpose"),
      sortValue: (r) =>
        r.purpose === "stage_notice"
          ? `${t(`purposes.${r.purpose}`)}: ${stageName(r.stage)}`
          : t(`purposes.${r.purpose}`),
      cell: (r) =>
        r.purpose === "stage_notice"
          ? `${t(`purposes.${r.purpose}`)}: ${stageName(r.stage)}`
          : t(`purposes.${r.purpose}`),
    },
    {
      id: "channel",
      header: t("channel"),
      sortValue: (r) => t(`channels.${r.channel}`),
      cell: (r) => t(`channels.${r.channel}`),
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
          <Button
            data-guide="templates.edit"
            variant="ghost"
            size="sm"
            iconLeft={<Pencil />}
            onClick={() => setEditing(r)}
          >
            {t("edit")}
          </Button>
        ) : null,
    },
  ];

  const fieldList = CLIENT_TEMPLATE_FIELDS.map((f) => `{${f}}`).join(" ");
  const fields: FieldSpec[] = [
    { name: "name", label: t("name"), required: true },
    {
      name: "purpose",
      label: t("purpose"),
      kind: "select",
      required: true,
      options: CLIENT_TEMPLATE_PURPOSES.map((p) => ({ value: p, label: t(`purposes.${p}`) })),
    },
    {
      name: "stage",
      label: t("stage"),
      kind: "select",
      hint: t("stageHint"),
      options: [{ value: "", label: t("anyStage") }, ...stages],
      when: (v) => v.purpose === "stage_notice",
    },
    {
      name: "channel",
      label: t("channel"),
      kind: "select",
      required: true,
      options: CLIENT_TEMPLATE_CHANNELS.map((c) => ({ value: c, label: t(`channels.${c}`) })),
    },
    { name: "subjectRo", label: t("subjectRo"), when: (v) => v.channel !== "sms" },
    {
      name: "bodyRo",
      label: t("bodyRo"),
      kind: "textarea",
      required: true,
      hint: t("fieldsHint", { fields: fieldList }),
    },
    { name: "subjectRu", label: t("subjectRu"), when: (v) => v.channel !== "sms" },
    { name: "bodyRu", label: t("bodyRu"), kind: "textarea", required: true },
  ];

  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("description")}
        breadcrumbs={[{ label: tn("groupSettings") }, { label: t("title") }]}
        actions={
          canManage ? (
            <Button
              data-guide="templates.new"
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
        tableId="notifications-client-templates"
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
          formId="add-client-template"
          title={t("add")}
          schema={createClientTemplateSchema}
          defaults={{
            name: "",
            purpose: "debtor_reminder",
            channel: "sms",
            stage: "",
            subjectRo: "",
            subjectRu: "",
            bodyRo: "",
            bodyRu: "",
          }}
          fields={fields}
          action={create}
          success={t("saved")}
        />
      ) : null}
      {editing ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && setEditing(null)}
          formId="edit-client-template"
          title={t("editTitle")}
          schema={updateClientTemplateSchema}
          defaults={{
            id: editing.id,
            version: editing.version,
            name: editing.name,
            purpose: editing.purpose,
            channel: editing.channel,
            stage: editing.stage ?? "",
            subjectRo: editing.subjectRo ?? "",
            subjectRu: editing.subjectRu ?? "",
            bodyRo: editing.bodyRo,
            bodyRu: editing.bodyRu,
            archived: editing.archivedAt !== null,
          }}
          fields={[...fields, { name: "archived", label: t("archive"), kind: "checkbox" }]}
          action={update}
          success={t("saved")}
        />
      ) : null}
    </>
  );
}
