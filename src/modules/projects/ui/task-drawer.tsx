"use client";

import { Check, EyeOff, Paperclip, Pencil, RotateCcw, UserPlus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  ConfirmDialog,
  DateText,
  DescriptionList,
  Drawer,
  FileList,
  SchemaFormDrawer,
  StatusBadge,
  type StatusOf,
  Textarea,
  useActionRunner,
} from "@/ui";

import type { Stage } from "../engine/stages";
import { assignTaskSchema, attachProjectFilesSchema, updateTaskSchema } from "../schemas";

/*
 * One task (M4 phase 4): its facts, status buttons, editing and assigning
 * (projects.task.write), comments and files. Opened from the board or from a
 * bell notice through `?task=`. Buttons follow what the reader may do; every
 * action checks again on the server.
 */

export type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface TaskDetailView {
  id: string;
  projectId: string;
  version: number;
  stage: Stage;
  title: string;
  description: string | null;
  status: StatusOf<"task">;
  assigneeId: string | null;
  assignee: string | null;
  departmentRole: string | null;
  department: string | null;
  dueOn: string | null;
  doneBy: string | null;
  doneAt: string | null;
  comments: {
    id: string;
    author: string;
    mine: boolean;
    body: string | null;
    createdAt: string;
  }[];
  files: { id: string; name: string; mimeType: string; sizeBytes: number }[];
  /** The email it was made from, for its readers (M9 phase 5). */
  mailOrigin?: ReactNode;
  /** The reader may move, finish and attach files to this task. */
  canWork: boolean;
}

export interface TaskActions {
  update: Action;
  assign: Action;
  setStatus: Action;
  comment: Action;
  hideComment: Action;
  attach: Action;
}

export function TaskDrawer({
  task,
  open,
  onClose,
  canWrite,
  canComment,
  projectOpen,
  assignees,
  departments,
  actions,
}: {
  task: TaskDetailView;
  open: boolean;
  onClose: () => void;
  canWrite: boolean;
  canComment: boolean;
  /** Active or on hold: tasks change only then. */
  projectOpen: boolean;
  assignees: { value: string; label: string }[];
  departments: { value: string; label: string }[];
  actions: TaskActions;
}) {
  const t = useTranslations("projects.task");
  const ts = useTranslations("projects.stages");
  const run = useActionRunner();
  const [form, setForm] = useState<null | "edit" | "assign" | "files" | "cancel">(null);
  const [hiding, setHiding] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const work = projectOpen && task.canWork;
  const write = projectOpen && canWrite;

  /** True when the change was saved (a failure is already shown). */
  const status = async (next: "open" | "done" | "cancelled", done: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      await run(() => actions.setStatus({ id: task.id, status: next }), done);
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addComment = async () => {
    if (busy || comment.trim() === "") return;
    setBusy(true);
    try {
      await run(() => actions.comment({ taskId: task.id, body: comment }), t("commented"));
      setComment("");
    } catch {
      // The problem is already shown; the text stays for another try.
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Drawer
        open={open}
        onOpenChange={(o) => !o && onClose()}
        title={task.title}
        description={ts(task.stage)}
      >
        <div className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge domain="task" status={task.status} />
            {work && task.status === "open" ? (
              <Button size="sm" iconLeft={<Check />} onClick={() => status("done", t("doneOk"))}>
                {t("markDone")}
              </Button>
            ) : null}
            {work && task.status === "done" ? (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<RotateCcw />}
                onClick={() => status("open", t("reopened"))}
              >
                {t("reopen")}
              </Button>
            ) : null}
            {write && task.status === "cancelled" ? (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<RotateCcw />}
                onClick={() => status("open", t("reopened"))}
              >
                {t("reopen")}
              </Button>
            ) : null}
            {write ? (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  iconLeft={<Pencil />}
                  onClick={() => setForm("edit")}
                >
                  {t("edit")}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  iconLeft={<UserPlus />}
                  onClick={() => setForm("assign")}
                >
                  {t("assign")}
                </Button>
              </>
            ) : null}
            {write && task.status !== "cancelled" ? (
              <Button size="sm" variant="ghost" iconLeft={<X />} onClick={() => setForm("cancel")}>
                {t("cancelTask")}
              </Button>
            ) : null}
          </div>

          <DescriptionList
            columns={2}
            items={[
              { label: t("stage"), value: ts(task.stage) },
              { label: t("assignee"), value: task.assignee ?? "—" },
              { label: t("department"), value: task.department ?? "—" },
              {
                label: t("dueOn"),
                value: task.dueOn ? <DateText value={task.dueOn} /> : "—",
              },
              ...(task.status === "done" && task.doneAt
                ? [
                    {
                      label: t("doneBy"),
                      value: (
                        <>
                          {task.doneBy ?? "—"} · <DateText value={task.doneAt} />
                        </>
                      ),
                    },
                  ]
                : []),
              ...(task.mailOrigin
                ? [{ label: t("email"), value: task.mailOrigin, wide: true }]
                : []),
              ...(task.description
                ? [{ label: t("description"), value: task.description, wide: true }]
                : []),
            ]}
          />

          <section aria-labelledby="task-files" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 id="task-files" className="text-card-title text-text">
                {t("files")}
              </h3>
              {work ? (
                <Button
                  size="sm"
                  variant="secondary"
                  iconLeft={<Paperclip />}
                  onClick={() => setForm("files")}
                >
                  {t("addFiles")}
                </Button>
              ) : null}
            </div>
            <FileList files={task.files} />
          </section>

          <section aria-labelledby="task-comments" className="flex flex-col gap-3">
            <h3 id="task-comments" className="text-card-title text-text">
              {t("comments")}
            </h3>
            {task.comments.length === 0 ? (
              <p className="text-secondary text-text-muted">{t("noComments")}</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {task.comments.map((c) => (
                  <li key={c.id} className="flex flex-col gap-1 rounded-md bg-surface-muted p-3">
                    <div className="flex items-center justify-between gap-2 text-secondary text-text-muted">
                      <span>
                        <span className="font-medium text-text">{c.author}</span> ·{" "}
                        <DateText value={c.createdAt} format="relative" />
                      </span>
                      {c.body !== null && (c.mine || canWrite) && canComment ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          iconLeft={<EyeOff />}
                          aria-label={t("hideComment", { author: c.author })}
                          onClick={() => setHiding(c.id)}
                        >
                          {t("hide")}
                        </Button>
                      ) : null}
                    </div>
                    {c.body === null ? (
                      <p className="text-body text-text-muted italic">{t("hidden")}</p>
                    ) : (
                      <p className="text-body whitespace-pre-wrap text-text">{c.body}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canComment && projectOpen ? (
              <div className="flex flex-col gap-2">
                <label htmlFor="task-comment" className="text-label text-text">
                  {t("newComment")}
                </label>
                <Textarea
                  id="task-comment"
                  value={comment}
                  maxLength={5000}
                  rows={3}
                  onChange={(e) => setComment(e.target.value)}
                />
                <div>
                  <Button size="sm" onClick={addComment} disabled={busy || comment.trim() === ""}>
                    {t("send")}
                  </Button>
                </div>
              </div>
            ) : null}
          </section>
        </div>
      </Drawer>

      {form === "edit" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setForm(null)}
          formId="task-edit"
          title={t("edit")}
          schema={updateTaskSchema}
          defaults={{
            id: task.id,
            version: task.version,
            title: task.title,
            description: task.description ?? "",
            dueOn: task.dueOn,
          }}
          fields={[
            { name: "title", label: t("title"), required: true },
            { name: "dueOn", label: t("dueOn"), kind: "date" },
            { name: "description", label: t("description"), kind: "textarea" },
          ]}
          action={actions.update}
          success={t("saved")}
        />
      ) : null}
      {form === "assign" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setForm(null)}
          formId="task-assign"
          title={t("assign")}
          intro={t("assignIntro")}
          schema={assignTaskSchema}
          defaults={{
            id: task.id,
            version: task.version,
            assigneeId: task.assigneeId,
            departmentRole: task.departmentRole,
          }}
          fields={[
            { name: "assigneeId", label: t("assignee"), kind: "search", options: assignees },
            {
              name: "departmentRole",
              label: t("department"),
              kind: "select",
              options: departments,
            },
          ]}
          action={actions.assign}
          success={t("assigned")}
        />
      ) : null}
      {form === "files" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setForm(null)}
          formId="task-files"
          title={t("addFiles")}
          schema={attachProjectFilesSchema}
          defaults={{ projectId: task.projectId, taskId: task.id, fileIds: [] }}
          fields={[
            {
              name: "fileIds",
              label: t("files"),
              kind: "files",
              required: true,
              upload: {
                purpose: "projects.files",
                accept: "image/*,application/pdf,video/mp4,video/quicktime",
                camera: true,
                maxFiles: 20,
              },
            },
          ]}
          action={actions.attach}
          success={t("filesAdded")}
        />
      ) : null}
      <ConfirmDialog
        open={form === "cancel"}
        onOpenChange={(o) => !o && setForm(null)}
        title={t("cancelTitle")}
        description={t("cancelDescription")}
        confirmLabel={t("cancelTask")}
        tone="danger"
        onConfirm={async () => {
          if (await status("cancelled", t("cancelled"))) setForm(null);
        }}
      />
      <ConfirmDialog
        open={hiding !== null}
        onOpenChange={(o) => !o && setHiding(null)}
        title={t("hideTitle")}
        description={t("hideDescription")}
        confirmLabel={t("hide")}
        tone="danger"
        onConfirm={async () => {
          if (!hiding) return;
          try {
            await run(() => actions.hideComment({ id: hiding }), t("hiddenOk"));
          } catch {
            // The problem is already shown.
          }
          setHiding(null);
        }}
      />
    </>
  );
}
