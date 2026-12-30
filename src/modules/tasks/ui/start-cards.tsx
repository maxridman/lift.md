"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { Badge, Button, Card, Checkbox, cn, DateText, EmptyState, useActionRunner } from "@/ui";

import { formatMinute } from "../engine/calendar";
import { CreateTaskDrawer } from "./create-task-drawer";
import type { TaskTargetSearch } from "./task-drawer";

/*
 * The start page's My Tasks and Today (ADR-117). A general task is closed
 * with its checkbox; a project board task opens on its project.
 */
type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface StartTask {
  id: string;
  version: number;
  title: string;
  /** The lift or project it is about, or who gave it. */
  detail: string | null;
  dueOn: string | null;
  dueMinute: number | null;
  due: "overdue" | "today" | "later" | "none";
  href: string;
  canSetDone: boolean;
}

const headerLink = "text-label font-medium text-primary hover:underline";

export function MyTasksCard({
  tasks,
  open,
  assignees,
  self,
  actions,
}: {
  /** The most pressing open tasks. */
  tasks: StartTask[];
  /** How many are open in all. */
  open: number;
  assignees: { value: string; label: string }[];
  self: string;
  actions: { setStatus: Action; create: Action; searchTargets?: TaskTargetSearch };
}) {
  const t = useTranslations("start.tasks");
  const tt = useTranslations("tasks");
  const run = useActionRunner();
  const [creating, setCreating] = useState(false);
  /** Ticked here; the refreshed page no longer lists them. */
  const [closing, setClosing] = useState<ReadonlySet<string>>(new Set());

  const markDone = async (task: StartTask) => {
    setClosing((ids) => new Set([...ids, task.id]));
    try {
      await run(
        () => actions.setStatus({ id: task.id, status: "done", version: task.version }),
        t("closed"),
      );
    } catch {
      // The runner already showed the problem; the task stays open.
      setClosing((ids) => new Set([...ids].filter((id) => id !== task.id)));
    }
  };

  return (
    <Card
      title={t("title")}
      description={t("open", { n: open })}
      actions={
        <Link href="/tasks" className={headerLink}>
          {t("all")}
        </Link>
      }
      padding="none"
    >
      {tasks.length ? (
        <ul className="mt-3 flex flex-col divide-y divide-border border-t border-border">
          {tasks.map((task) => (
            <li key={task.id} className="flex items-start gap-3 px-card py-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center">
                {task.canSetDone ? (
                  <Checkbox
                    className="size-5"
                    aria-label={t("markDone", { task: task.title })}
                    checked={closing.has(task.id)}
                    disabled={closing.has(task.id)}
                    onCheckedChange={() => void markDone(task)}
                  />
                ) : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <Link
                  href={task.href}
                  className={cn(
                    "text-body hover:text-primary",
                    closing.has(task.id) && "text-text-muted line-through",
                  )}
                >
                  {task.title}
                </Link>
                {task.detail ? (
                  <span className="truncate text-secondary text-text-muted">{task.detail}</span>
                ) : null}
              </span>
              <DueBadge task={task} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title={t("none")} className="py-6" />
      )}
      <div className="border-t border-border px-card py-2">
        <Button size="sm" variant="ghost" iconLeft={<Plus />} onClick={() => setCreating(true)}>
          {tt("new")}
        </Button>
      </div>
      {creating ? (
        <CreateTaskDrawer
          assignees={assignees}
          assigneeId={self}
          create={actions.create}
          searchTargets={actions.searchTargets}
          onClose={() => setCreating(false)}
        />
      ) : null}
    </Card>
  );
}

function DueBadge({ task }: { task: StartTask }) {
  const t = useTranslations("start.tasks");
  if (task.due === "none" || !task.dueOn) return null;
  const time = task.dueMinute === null ? "" : ` ${formatMinute(task.dueMinute)}`;
  if (task.due === "today") {
    return <Badge tone="warning">{`${t("today")}${time}`}</Badge>;
  }
  return (
    <Badge tone={task.due === "overdue" ? "danger" : "neutral"}>
      <DateText value={task.dueOn} />
      {task.due === "overdue" ? <span className="sr-only"> ({t("overdue")})</span> : null}
    </Badge>
  );
}

export interface TodayItem {
  key: string;
  kind: "meeting" | "task";
  /** "10:00"; null for all day. */
  time: string | null;
  title: string;
  location: string | null;
  /** The reader has not answered the invitation yet. */
  unanswered: boolean;
  /** Already over (or done). */
  past: boolean;
  href: string;
}

export function TodayCard({ items }: { items: TodayItem[] }) {
  const t = useTranslations("start.today");
  return (
    <Card
      title={t("title")}
      description={t("hint")}
      actions={
        <Link href="/tasks?view=calendar" className={headerLink}>
          {t("calendar")}
        </Link>
      }
    >
      {items.length ? (
        <ol className="flex flex-col gap-3">
          {items.map((item) => (
            <li key={item.key} className="flex gap-3">
              <span className="w-16 shrink-0 text-body font-medium numeric">
                {item.time ?? t("allDay")}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "w-1 shrink-0 rounded-full",
                  item.past ? "bg-border-strong" : "bg-primary-solid",
                )}
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <Link
                  href={item.href}
                  className={cn("text-body hover:text-primary", item.past && "text-text-muted")}
                >
                  {item.title}
                </Link>
                <span className="truncate text-secondary text-text-muted">
                  {[t(`kinds.${item.kind}`), item.location, item.unanswered ? t("answer") : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState title={t("none")} className="py-6" />
      )}
    </Card>
  );
}
