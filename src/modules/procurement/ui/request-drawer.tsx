"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Button, SchemaFormDrawer } from "@/ui";

import { createRequestSchema } from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

const MAX_LINES = 50;
const NEW_LINE = { name: "", code: "", quantity: "1", unit: "buc" };

/**
 * A purchase request by hand or for a project stage (M4 phase 7): items as
 * rows, a note and a date. Mounted only while open, so each opening is fresh.
 */
export function RequestDrawer({
  onOpenChange,
  action,
  project,
  buyers = [],
  note,
}: {
  onOpenChange: (open: boolean) => void;
  action: Action;
  /** Who may buy (procurement.manage holders); the buyer gets a task (PR G). */
  buyers?: { value: string; label: string }[];
  /** For a project: its id, the stages to choose from and the current one. */
  project?: { id: string; stage: string; stages: { value: string; label: string }[] };
  /** The text the note starts with. */
  note?: string;
}) {
  const t = useTranslations("procurement");
  return (
    <SchemaFormDrawer
      open
      onOpenChange={onOpenChange}
      formId="purchase-request"
      title={project ? t("materials.request") : t("requests.new")}
      intro={t("requests.newIntro")}
      schema={createRequestSchema}
      defaults={
        project
          ? {
              origin: "project_stage",
              projectId: project.id,
              stage: project.stage,
              lines: [NEW_LINE],
            }
          : { origin: "manual", lines: [NEW_LINE], ...(note ? { note } : {}) }
      }
      fields={[
        ...(project
          ? [
              {
                name: "stage",
                label: t("materials.stage"),
                kind: "select" as const,
                required: true,
                options: project.stages,
              },
            ]
          : []),
        {
          name: "lines",
          label: t("request.lines"),
          kind: "rows" as const,
          rows: {
            legend: (i: number) => t("request.line", { index: i + 1 }),
            add: {
              label: t("request.addLine"),
              removeLabel: t("request.removeLine"),
              row: NEW_LINE,
              max: MAX_LINES,
            },
            fields: [
              { name: "name", label: t("request.name"), required: true },
              { name: "code", label: t("request.code") },
              { name: "quantity", label: t("request.quantity"), required: true },
              { name: "unit", label: t("request.unit"), required: true },
            ],
          },
        },
        { name: "neededBy", label: t("request.neededBy"), kind: "date" as const },
        ...(buyers.length > 0
          ? [
              {
                name: "assigneeId",
                label: t("request.assignee"),
                hint: t("request.buyerHint"),
                kind: "select" as const,
                options: buyers,
              },
            ]
          : []),
        { name: "note", label: t("request.note"), kind: "textarea" as const },
      ]}
      action={action}
      success={t("requests.created")}
      idempotent
    />
  );
}

/** "Request Materials" with its drawer, for a project page. */
export function RequestMaterialsButton({
  action,
  project,
  buyers,
}: {
  action: Action;
  buyers?: { value: string; label: string }[];
  project: { id: string; stage: string; stages: { value: string; label: string }[] };
}) {
  const t = useTranslations("procurement.materials");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-guide="projects.request"
        variant="secondary"
        iconLeft={<Plus />}
        onClick={() => setOpen(true)}
      >
        {t("request")}
      </Button>
      {open ? (
        <RequestDrawer onOpenChange={setOpen} action={action} project={project} buyers={buyers} />
      ) : null}
    </>
  );
}
