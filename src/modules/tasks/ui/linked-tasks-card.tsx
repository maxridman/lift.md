"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Card, DateText, StatusBadge } from "@/ui";

/** An open task as a short line on a lift or project page. */
export interface LinkedTaskView {
  id: string;
  title: string;
  assignee: string;
  dueOn: string | null;
}

/**
 * Open general tasks about a lift or a project (ADR-076): the reader's own
 * (given or received), or everyone's with tasks.manage. Each opens on the
 * Tasks page.
 */
export function LinkedTasksCard({ tasks }: { tasks: LinkedTaskView[] }) {
  const t = useTranslations("tasks");
  return (
    <Card
      title={t("linkedTitle")}
      aria-label={t("linkedTitle")}
      actions={
        <Link href="/tasks" className="text-secondary text-primary hover:underline">
          {t("linkedAll")}
        </Link>
      }
    >
      {tasks.length === 0 ? (
        <p className="text-secondary text-text-muted">{t("linkedNone")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {tasks.map((task) => (
            <li key={task.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <Link
                href={`/tasks?task=${task.id}`}
                className="min-w-0 flex-1 truncate font-medium text-primary hover:underline"
              >
                {task.title}
              </Link>
              <span className="text-secondary text-text-muted">{task.assignee}</span>
              {task.dueOn ? (
                <span className="text-secondary numeric">
                  <DateText value={task.dueOn} />
                </span>
              ) : null}
              <StatusBadge domain="task" status="open" />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
