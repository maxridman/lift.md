"use client";

import { FileText, Paperclip, Pencil, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Button,
  Card,
  ConfirmDialog,
  DateText,
  FileList,
  IconButton,
  KanbanBoard,
  type KanbanMove,
  SchemaFormDrawer,
  useActionRunner,
} from "@/ui";

import {
  PERMIT_AUTHORITIES,
  PERMIT_COLUMNS,
  type PermitAuthority,
  type PermitStatus,
} from "../engine/configuration";
import { addPermitSchema, attachPermitFilesSchema, updatePermitSchema } from "../schemas";

/*
 * The Permits board of a project (CRM revision 2 PR B, ADR-080): one card per
 * permit (CTSiC, INST, others) in To Prepare, Submitted, Approved or
 * Rejected. Project managers add, edit, move and cancel permits and attach
 * the application and the scanned aviz. Cancelled permits are listed below.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

export interface PermitView {
  id: string;
  authority: PermitAuthority;
  authorityName: string | null;
  status: PermitStatus;
  version: number;
  responsibleId: string | null;
  responsible: string | null;
  submittedOn: string | null;
  documentNumber: string | null;
  receivedOn: string | null;
  notes: string | null;
  cancelReason: string | null;
  files: { id: string; name: string; mimeType: string; sizeBytes: number }[];
}

export interface PermitActions {
  addPermit: Action;
  updatePermit: Action;
  movePermit: Action;
  cancelPermit: Action;
  attachPermitFiles: Action;
}

const permitId = (p: PermitView) => p.id;
const permitColumn = (p: PermitView) => p.status;

export function PermitsBoard({
  projectId,
  permits,
  staff,
  canManage,
  open,
  actions,
}: {
  projectId: string;
  permits: PermitView[];
  /** People who may be responsible (who can see projects). */
  staff: { value: string; label: string }[];
  canManage: boolean;
  /** The project is active or on hold. */
  open: boolean;
  actions: PermitActions;
}) {
  const t = useTranslations("projects.permits");
  const run = useActionRunner();
  const [dialog, setDialog] = useState<
    null | { kind: "add" } | { kind: "edit" | "cancel" | "files"; permit: PermitView }
  >(null);
  const editable = canManage && open;
  const nameOf = (p: Pick<PermitView, "authority" | "authorityName">) =>
    p.authority === "other"
      ? (p.authorityName ?? t("authorities.other"))
      : t(`authorities.${p.authority}`);
  const onBoard = permits.filter((p) => p.status !== "cancelled");
  const cancelled = permits.filter((p) => p.status === "cancelled");
  const byId = new Map(permits.map((p) => [p.id, p]));

  const onMove = async ({ id, columnId }: KanbanMove) => {
    const p = byId.get(id);
    if (!p || p.status === columnId) return false;
    return run(() => actions.movePermit({ id, version: p.version, status: columnId }), t("moved"));
  };

  const dateFields = [
    { name: "responsibleId", label: t("responsible"), kind: "search" as const, options: staff },
    { name: "documentNumber", label: t("documentNumber") },
    { name: "submittedOn", label: t("submittedOn"), kind: "date" as const },
    { name: "receivedOn", label: t("receivedOn"), kind: "date" as const },
    { name: "notes", label: t("notes"), kind: "textarea" as const },
  ];
  const current = dialog && dialog.kind !== "add" ? dialog.permit : null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-secondary text-text-muted">{t("intro")}</p>
      {editable ? (
        <div>
          <Button iconLeft={<Plus />} onClick={() => setDialog({ kind: "add" })}>
            {t("add")}
          </Button>
        </div>
      ) : null}
      <KanbanBoard
        aria-label={t("board")}
        columns={PERMIT_COLUMNS.map((c) => ({ id: c, title: t(`statuses.${c}`) }))}
        items={onBoard}
        getId={permitId}
        getColumn={permitColumn}
        getLabel={nameOf}
        canMove={() => editable}
        onMove={onMove}
        renderCard={(p) => (
          <div className="flex flex-col gap-1 py-1">
            <span className="text-body font-medium text-text">{nameOf(p)}</span>
            <span className="text-secondary text-text-muted">
              {p.responsible ?? t("noResponsible")}
              {p.documentNumber ? ` · ${t("numberShort", { number: p.documentNumber })}` : null}
            </span>
            {p.submittedOn || p.receivedOn ? (
              <span className="text-secondary text-text-muted">
                {p.submittedOn ? (
                  <>
                    {t("submittedShort")} <DateText value={p.submittedOn} />
                  </>
                ) : null}
                {p.submittedOn && p.receivedOn ? " · " : null}
                {p.receivedOn ? (
                  <>
                    {t("receivedShort")} <DateText value={p.receivedOn} />
                  </>
                ) : null}
              </span>
            ) : null}
            {p.files.length ? (
              <span className="inline-flex items-center gap-1 text-secondary text-text-muted">
                <FileText className="size-3" aria-hidden />{" "}
                {t("fileCount", { count: p.files.length })}
              </span>
            ) : null}
            {editable ? (
              <span className="flex gap-1">
                <IconButton
                  data-guide="permits.edit"
                  size="sm"
                  variant="ghost"
                  label={t("editFor", { name: nameOf(p) })}
                  onClick={() => setDialog({ kind: "edit", permit: p })}
                >
                  <Pencil />
                </IconButton>
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={t("filesFor", { name: nameOf(p) })}
                  onClick={() => setDialog({ kind: "files", permit: p })}
                >
                  <Paperclip />
                </IconButton>
                <IconButton
                  size="sm"
                  variant="ghost"
                  label={t("cancelFor", { name: nameOf(p) })}
                  onClick={() => setDialog({ kind: "cancel", permit: p })}
                >
                  <X />
                </IconButton>
              </span>
            ) : null}
          </div>
        )}
      />
      {onBoard.some((p) => p.files.length) ? (
        <Card title={t("files")}>
          <ul className="flex flex-col gap-3">
            {onBoard
              .filter((p) => p.files.length)
              .map((p) => (
                <li key={p.id}>
                  <p className="text-label text-text">{nameOf(p)}</p>
                  <FileList files={p.files} />
                </li>
              ))}
          </ul>
        </Card>
      ) : null}
      {cancelled.length ? (
        <Card title={t("cancelledTitle")}>
          <ul className="flex flex-col gap-1">
            {cancelled.map((p) => (
              <li key={p.id} className="text-secondary text-text-muted">
                {t("cancelledLine", { name: nameOf(p), reason: p.cancelReason ?? "" })}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {dialog?.kind === "add" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setDialog(null)}
          formId="permit-add"
          title={t("add")}
          schema={addPermitSchema}
          defaults={{
            projectId,
            authority: "other",
            authorityName: "",
            responsibleId: null,
            documentNumber: "",
            submittedOn: null,
            receivedOn: null,
            notes: "",
          }}
          fields={[
            {
              name: "authority",
              label: t("authority"),
              kind: "select",
              required: true,
              options: PERMIT_AUTHORITIES.map((a) => ({ value: a, label: t(`authorities.${a}`) })),
            },
            {
              name: "authorityName",
              label: t("authorityName"),
              required: true,
              when: (v) => v.authority === "other",
            },
            ...dateFields,
          ]}
          action={actions.addPermit}
          success={t("added")}
        />
      ) : null}
      {dialog?.kind === "edit" && current ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setDialog(null)}
          formId="permit-edit"
          title={t("editFor", { name: nameOf(current) })}
          schema={updatePermitSchema}
          defaults={{
            id: current.id,
            version: current.version,
            authorityName: current.authorityName ?? "",
            responsibleId: current.responsibleId,
            documentNumber: current.documentNumber ?? "",
            submittedOn: current.submittedOn,
            receivedOn: current.receivedOn,
            notes: current.notes ?? "",
          }}
          fields={[
            ...(current.authority === "other"
              ? [{ name: "authorityName", label: t("authorityName"), required: true }]
              : []),
            ...dateFields,
          ]}
          action={actions.updatePermit}
          success={t("saved")}
        />
      ) : null}
      {dialog?.kind === "files" && current ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setDialog(null)}
          formId="permit-files"
          title={t("filesFor", { name: nameOf(current) })}
          intro={t("filesIntro")}
          schema={attachPermitFilesSchema}
          defaults={{ permitId: current.id, fileIds: [] }}
          fields={[
            {
              name: "fileIds",
              label: t("files"),
              kind: "files",
              required: true,
              upload: {
                purpose: "projects.files",
                accept: "image/*,application/pdf",
                maxFiles: 20,
              },
            },
          ]}
          action={actions.attachPermitFiles}
          success={t("filesAdded")}
        />
      ) : null}
      <ConfirmDialog
        open={dialog?.kind === "cancel"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={current ? t("cancelFor", { name: nameOf(current) }) : t("cancel")}
        description={t("cancelDescription")}
        confirmLabel={t("cancel")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          if (!current) return;
          await run(
            () => actions.cancelPermit({ id: current.id, version: current.version, reason }),
            t("cancelled"),
          );
          setDialog(null);
        }}
      />
    </div>
  );
}
