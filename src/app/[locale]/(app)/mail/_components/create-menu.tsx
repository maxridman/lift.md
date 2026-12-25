"use client";

import { ChevronDown } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { RequestDrawer } from "@/modules/procurement/ui/request-drawer";
import { TaskCreateDrawer } from "@/modules/projects/ui/task-create-drawer";
import { IdleReportDrawer } from "@/modules/servicing/ui/idle-report-drawer";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  type LookupOption,
} from "@/ui";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type Search = (values: unknown) => Promise<ActionResult<LookupOption[]>>;
interface Option {
  value: string;
  label: string;
}

const TITLE_MAX = 200;

async function options(search: Search, q: string): Promise<LookupOption[]> {
  const r = await search({ q });
  if (!r.ok) throw new Error(r.problem.code);
  return r.data;
}

/**
 * "Create" on a conversation (M9 phase 5): an idle report, a purchase request
 * or a project task, each in its own module's form and only with its right.
 * The subject is the starting text, and the user can change it before saving.
 */
export function MailCreateMenu({
  threadId,
  subject,
  today,
  idle,
  request,
  task,
}: {
  threadId: string;
  subject: string;
  today: string;
  idle: { create: Action; search: Search } | null;
  request: { create: Action; buyers: Option[] } | null;
  task: { create: Action; search: Search; assignees: Option[]; departments: Option[] } | null;
}) {
  const t = useTranslations("mail.thread.create");
  const [open, setOpen] = useState<"idle" | "request" | "task" | null>(null);
  const close = () => setOpen(null);
  const fromThread =
    (action: Action): Action =>
    (values) =>
      action({ ...(values as object), threadId });
  if (!idle && !request && !task) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button size="sm" variant="secondary" iconRight={<ChevronDown />}>
              {t("label")}
            </Button>
          }
        />
        <DropdownMenuContent>
          {idle ? (
            <DropdownMenuItem onClick={() => setOpen("idle")}>{t("idle_period")}</DropdownMenuItem>
          ) : null}
          {task ? (
            <DropdownMenuItem onClick={() => setOpen("task")}>{t("project_task")}</DropdownMenuItem>
          ) : null}
          {request ? (
            <DropdownMenuItem onClick={() => setOpen("request")}>
              {t("purchase_request")}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {idle && open === "idle" ? (
        <IdleReportDrawer
          onClose={close}
          formId="mail-idle"
          title={t("idle_period")}
          search={{
            label: t("elevator"),
            placeholder: t("elevatorSearch"),
            load: (q) => options(idle.search, q),
          }}
          today={today}
          withUntil
          note={subject}
          action={fromThread(idle.create)}
        />
      ) : null}
      {request && open === "request" ? (
        <RequestDrawer
          onOpenChange={close}
          buyers={request.buyers}
          note={subject}
          action={fromThread(request.create)}
        />
      ) : null}
      {task && open === "task" ? (
        <TaskCreateDrawer
          onClose={close}
          search={{
            label: t("project"),
            placeholder: t("projectSearch"),
            load: (q) => options(task.search, q),
          }}
          title={subject.slice(0, TITLE_MAX)}
          assignees={task.assignees}
          departments={task.departments}
          action={fromThread(task.create)}
        />
      ) : null}
    </>
  );
}
