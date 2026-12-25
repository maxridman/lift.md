"use client";

import { useTranslations } from "next-intl";
import { z } from "zod";

import { type FieldSpec, SchemaFormDrawer } from "@/ui";

import { STAGES, type Stage } from "../engine/stages";
import { createTaskSchema } from "../schemas";
import type { Action } from "./task-drawer";

/** The search needs a pick: its message belongs under the search, not under the id it sets. */
const pickedSchema = createTaskSchema.and(z.object({ project: z.looseObject({}) }));

/**
 * A new project task: on the project's own page, or for a project picked with
 * a search (`search`, from a mail conversation). Mounted only while open.
 */
export function TaskCreateDrawer({
  onClose,
  projectId = null,
  stage = null,
  search,
  title = "",
  assignees,
  departments,
  action,
}: {
  onClose: () => void;
  projectId?: string | null;
  stage?: Stage | null;
  /** Each pick sets `projectId`, and `stage` to the project's current one. */
  search?: {
    label: string;
    placeholder: string;
    load: NonNullable<FieldSpec["lookup"]>["load"];
  };
  /** The title it starts with. */
  title?: string;
  assignees: { value: string; label: string }[];
  departments: { value: string; label: string }[];
  action: Action;
}) {
  const t = useTranslations("projects.task");
  const ts = useTranslations("projects.stages");
  return (
    <SchemaFormDrawer
      open
      onOpenChange={(open) => !open && onClose()}
      formId="task-create"
      title={t("new")}
      intro={t("newIntro")}
      schema={search ? pickedSchema : createTaskSchema}
      defaults={{
        projectId,
        stage,
        title,
        assigneeId: null,
        departmentRole: null,
        dueOn: null,
        description: "",
      }}
      fields={[
        ...(search
          ? [
              {
                name: "project",
                label: search.label,
                kind: "lookup" as const,
                required: true,
                lookup: {
                  load: search.load,
                  placeholder: search.placeholder,
                  clear: { projectId: null },
                },
              },
            ]
          : []),
        { name: "title", label: t("title"), required: true },
        {
          name: "stage",
          label: t("stage"),
          kind: "select",
          required: true,
          options: STAGES.map((s) => ({ value: s, label: ts(s) })),
        },
        { name: "assigneeId", label: t("assignee"), kind: "search", options: assignees },
        { name: "departmentRole", label: t("department"), kind: "select", options: departments },
        { name: "dueOn", label: t("dueOn"), kind: "date" },
        { name: "description", label: t("description"), kind: "textarea" },
      ]}
      action={action}
      idempotent
      success={t("created")}
    />
  );
}
