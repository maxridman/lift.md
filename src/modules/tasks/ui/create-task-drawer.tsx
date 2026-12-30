"use client";

import { useTranslations } from "next-intl";

import type { ActionResult } from "@/platform/action";
import { SchemaFormDrawer } from "@/ui";

import { createTaskSchema } from "../schemas";
import { dueTimeFields, priorityField, targetField, type TaskTargetSearch } from "./task-drawer";

/** New Task, on the Tasks page and the start page (ADR-076, ADR-117). */
export function CreateTaskDrawer({
  assignees,
  assigneeId = "",
  create,
  searchTargets,
  onClose,
}: {
  assignees: { value: string; label: string }[];
  /** Who the form starts with; the reader may pick someone else. */
  assigneeId?: string;
  create: (values: unknown) => Promise<ActionResult<unknown>>;
  /** Absent for a reader who can see neither elevators nor projects. */
  searchTargets?: TaskTargetSearch;
  onClose: () => void;
}) {
  const t = useTranslations("tasks");
  return (
    <SchemaFormDrawer
      open
      onOpenChange={onClose}
      formId="task-create"
      title={t("new")}
      intro={t("newIntro")}
      schema={createTaskSchema}
      defaults={{
        title: "",
        assigneeId,
        dueOn: null,
        dueTime: null,
        remindBefore: [],
        description: "",
        priority: "standard",
        about: null,
        elevatorId: null,
        projectId: null,
      }}
      fields={[
        { name: "title", label: t("title"), required: true },
        priorityField(t),
        {
          name: "assigneeId",
          label: t("assignee"),
          kind: "search",
          required: true,
          options: assignees,
        },
        ...(searchTargets ? [targetField(t, searchTargets)] : []),
        { name: "dueOn", label: t("dueOn"), kind: "date" },
        ...dueTimeFields(t),
        { name: "description", label: t("descriptionField"), kind: "textarea" },
      ]}
      action={create}
      idempotent
      success={t("created")}
    />
  );
}
