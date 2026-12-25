"use client";

import { Archive, ListPlus, MessageCircleQuestion } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  ConfirmDialog,
  DateText,
  type FieldSpec,
  SchemaFormDrawer,
  useActionRunner,
} from "@/ui";

import { askQuerySchema, queryTaskFormSchema } from "../schemas";
import type { QueryReport } from "../service/review";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** The card buttons' server actions (CRM revision 2 T3, ADR-090); a missing one hides its button. */
export interface QueryCardActionSet {
  ask?: Action;
  makeTask?: Action;
  archive?: Action;
}

/** Who can be asked (linked to Telegram) and given a task, and everyone's names for the card. */
export interface QueryPeople {
  askable: readonly { id: string; name: string }[];
  assignable: readonly { id: string; name: string }[];
  names: Record<string, string>;
  /** The reviewer: the default assignee of Make Task. */
  me: string | null;
}

/** The questions asked and tasks made on a card, under its messages. */
export function QueryCardExtras({ report, people }: { report: QueryReport; people: QueryPeople }) {
  const t = useTranslations("telegram.queries");
  if (report.questions.length === 0 && report.tasks.length === 0) return null;
  const name = (id: string) => people.names[id] ?? t("someone");
  return (
    <div className="flex flex-col gap-2 border-t border-border px-card py-3 text-secondary">
      {report.questions.length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label={t("questionsTitle")}>
          {report.questions.map((q) => (
            <li key={q.id} data-testid="query-question" className="flex flex-col gap-0.5">
              <span>
                <span className="font-medium text-text">
                  {t("askedLine", { by: name(q.askedBy), to: name(q.toUserId) })}
                </span>{" "}
                <span className="text-text-muted">
                  <DateText value={q.askedAt} format="datetime" />
                </span>
              </span>
              <span className="text-text">{q.text}</span>
              {q.answer ? (
                <span className="border-s-2 border-primary ps-2 text-text">
                  {t("answerLine", { answer: q.answer })}
                </span>
              ) : (
                <span className="text-text-muted">{t("noAnswerYet")}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {report.tasks.length > 0 ? (
        <ul className="flex flex-wrap gap-2" aria-label={t("tasksTitle")}>
          {report.tasks.map((task) => (
            <li key={task.id} data-testid="query-task">
              <Link
                href="/tasks"
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 hover:text-primary"
              >
                <ListPlus aria-hidden className="size-3.5" />
                <span className="text-text">{task.title}</span>
                <span className="text-text-muted">· {name(task.assigneeId)}</span>
                <Badge tone={task.status === "open" ? "info" : "neutral"}>
                  {t(task.status === "open" ? "taskOpen" : "taskClosed")}
                </Badge>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** Launch chip for an installation problem: blocks the launch, or not (null: no answer). */
export function LaunchBadge({ blocks }: { blocks: boolean | null }) {
  const t = useTranslations("telegram.queries");
  if (blocks === null) return null;
  return blocks ? (
    <Badge tone="danger">{t("blocksLaunch")}</Badge>
  ) : (
    <Badge tone="neutral">{t("notBlocking")}</Badge>
  );
}

/** Ask, Make Task and Close and Archive on one card, with their forms. */
export function QueryCardButtons({
  report,
  where,
  actions,
  people,
}: {
  report: QueryReport;
  where: string;
  actions: QueryCardActionSet;
  people: QueryPeople;
}) {
  const t = useTranslations("telegram.queries");
  const tTasks = useTranslations("tasks");
  const run = useActionRunner();
  const [open, setOpen] = useState<"ask" | "task" | "archive" | null>(null);
  const close = (o: boolean) => {
    if (!o) setOpen(null);
  };
  const askFields: FieldSpec[] = [
    {
      name: "toUserId",
      label: t("askTo"),
      kind: "select",
      hint: t("askToHint"),
      options: people.askable.map((p) => ({ value: p.id, label: p.name })),
    },
    { name: "text", label: t("askText"), kind: "textarea", required: true },
  ];
  const taskFields: FieldSpec[] = [
    { name: "title", label: tTasks("title"), kind: "text", required: true },
    {
      name: "assigneeId",
      label: tTasks("assignee"),
      kind: "select",
      required: true,
      options: people.assignable.map((p) => ({ value: p.id, label: p.name })),
    },
    { name: "dueOn", label: tTasks("dueOn"), kind: "date" },
    {
      name: "priority",
      label: tTasks("priority"),
      kind: "select",
      options: (["urgent", "important", "standard"] as const).map((p) => ({
        value: p,
        label: tTasks(`priorities.${p}`),
      })),
    },
    { name: "description", label: tTasks("descriptionField"), kind: "textarea" },
  ];
  const summary = (report.text ?? report.transcript ?? "").replace(/\s+/g, " ").trim();
  return (
    <>
      {actions.ask ? (
        <Button
          data-guide="queries.ask"
          size="sm"
          variant="secondary"
          iconLeft={<MessageCircleQuestion />}
          onClick={() => setOpen("ask")}
        >
          {t("ask")}
        </Button>
      ) : null}
      {actions.makeTask ? (
        <Button
          size="sm"
          variant="secondary"
          iconLeft={<ListPlus />}
          onClick={() => setOpen("task")}
        >
          {t("makeTask")}
        </Button>
      ) : null}
      {actions.archive ? (
        <Button
          size="sm"
          variant="secondary"
          iconLeft={<Archive />}
          onClick={() => setOpen("archive")}
        >
          {t("archive")}
        </Button>
      ) : null}

      {open === "ask" && actions.ask ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="ask-query"
          title={t("askTitle", { where })}
          intro={t("askIntro")}
          schema={askQuerySchema}
          defaults={{ messageId: report.messageId, toUserId: null, text: "" }}
          fields={askFields}
          submitLabel={t("askSend")}
          action={actions.ask}
          success={t("asked")}
          idempotent
        />
      ) : null}
      {open === "task" && actions.makeTask ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="query-task"
          title={t("makeTaskTitle", { where })}
          intro={t("makeTaskIntro")}
          schema={queryTaskFormSchema}
          defaults={{
            messageId: report.messageId,
            title: (summary ? `${where}: ${summary}` : where).slice(0, 200),
            assigneeId: people.me,
            dueOn: null,
            priority: "standard",
            description: summary.slice(0, 5000) || null,
          }}
          fields={taskFields}
          submitLabel={t("makeTask")}
          action={actions.makeTask}
          success={t("taskMade")}
          idempotent
        />
      ) : null}
      <ConfirmDialog
        open={open === "archive"}
        onOpenChange={close}
        title={t("archiveTitle", { where })}
        description={t("archiveDescription")}
        confirmLabel={t("archive")}
        onConfirm={async () => {
          const archive = actions.archive;
          if (!archive) return;
          await run(() => archive({ messageId: report.messageId }), t("archived"));
        }}
      />
    </>
  );
}
