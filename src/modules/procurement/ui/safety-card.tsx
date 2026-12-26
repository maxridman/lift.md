"use client";

import { FileCheck2, ShieldQuestion, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Dialog,
  FileList,
  FileUploader,
  IconButton,
  SchemaFormDrawer,
  useActionRunner,
} from "@/ui";

import { SAFETY_KINDS, type SafetyKind, safetyGap, suggestSafetyKind } from "../engine/safety";
import { setSafetyKindSchema } from "../schemas";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** What the uploader offers; the server checks the bytes again (CERTIFICATE_FILES). */
const ACCEPT = "application/pdf,.pdf,image/jpeg,image/png";
const MAX_FILES = 10;

interface CertificateView {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export interface SafetyLineView {
  id: string;
  name: string;
  safetyKind: SafetyKind | null;
  certificates: CertificateView[];
}

export interface SafetyCardProps {
  request: { id: string; version: number };
  lines: readonly SafetyLineView[];
  /** `answer` and removal only while the request is new; a certificate may also come later. */
  can: { answer: boolean; attach: boolean };
  actions: { kind: Action; attach: Action; remove: Action };
}

type Open =
  | null
  | { kind: "answer" | "attach"; line: SafetyLineView }
  | { kind: "remove"; line: SafetyLineView; file: CertificateView };

/**
 * Safety parts of a request and their declarations of conformity (ADR-106
 * step 1b). Ordering stops while an item here lacks an answer or a file; the
 * service and the database check it again.
 */
export function SafetyCard({ request, lines, can, actions }: SafetyCardProps) {
  const t = useTranslations("procurement.safety");
  const run = useActionRunner();
  const [open, setOpen] = useState<Open>(null);
  const [upload, setUpload] = useState<{ fileIds: string[]; busy: boolean }>({
    fileIds: [],
    busy: false,
  });
  const [saving, setSaving] = useState(false);

  // Without a safety part, only whoever can say so needs the card.
  const shown = can.answer ? lines : lines.filter((l) => l.safetyKind && l.safetyKind !== "none");
  if (shown.length === 0) return null;

  const close = () => {
    setOpen(null);
    setUpload({ fileIds: [], busy: false });
  };
  const refOf = (line: SafetyLineView) => ({
    id: request.id,
    version: request.version,
    lineId: line.id,
  });

  const attach = async (line: SafetyLineView) => {
    setSaving(true);
    try {
      await run(
        () => actions.attach({ ...refOf(line), fileIds: upload.fileIds }),
        t("certificateAdded"),
      );
      close();
    } catch {
      // The runner already showed the problem.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title={t("title")} description={t("description")}>
      <ul className="flex flex-col divide-y divide-border">
        {shown.map((line) => (
          <SafetyRow
            key={line.id}
            line={line}
            can={can}
            onAnswer={() => setOpen({ kind: "answer", line })}
            onAttach={() => setOpen({ kind: "attach", line })}
            onRemove={(file) => setOpen({ kind: "remove", line, file })}
          />
        ))}
      </ul>
      {open?.kind === "answer" ? (
        <SchemaFormDrawer
          open
          onOpenChange={(o) => !o && close()}
          formId="request-safety"
          title={open.line.name}
          intro={t("answerIntro")}
          schema={setSafetyKindSchema}
          defaults={{
            ...refOf(open.line),
            kind: open.line.safetyKind ?? suggestSafetyKind(open.line.name) ?? "none",
          }}
          fields={[
            {
              name: "kind",
              label: t("kind"),
              kind: "select",
              required: true,
              options: SAFETY_KINDS.map((k) => ({ value: k, label: t(`kinds.${k}`) })),
            },
          ]}
          action={actions.kind}
          success={t("answered")}
        />
      ) : null}
      <Dialog
        open={open?.kind === "attach"}
        onOpenChange={(o) => {
          if (!o && !saving) close();
        }}
        title={t("addCertificate")}
        description={open?.line.name}
        footer={
          <>
            <Button type="button" variant="secondary" disabled={saving} onClick={close}>
              {t("cancel")}
            </Button>
            <Button
              type="button"
              disabled={upload.fileIds.length === 0 || upload.busy || saving}
              loading={saving}
              onClick={() => {
                if (open?.kind === "attach") void attach(open.line);
              }}
            >
              {t("save")}
            </Button>
          </>
        }
      >
        {open?.kind === "attach" ? (
          <FileUploader
            purpose="procurement.certificates"
            accept={ACCEPT}
            maxFiles={MAX_FILES}
            droppable
            label={t("addCertificate")}
            hint={t("certificateHint")}
            onChange={({ fileIds, busy }) => setUpload({ fileIds, busy })}
          />
        ) : null}
      </Dialog>
      <ConfirmDialog
        open={open?.kind === "remove"}
        onOpenChange={(o) => !o && close()}
        title={t("removeTitle", { name: open?.kind === "remove" ? open.file.name : "" })}
        description={t("removeDescription")}
        confirmLabel={t("remove")}
        tone="danger"
        onConfirm={async () => {
          if (open?.kind !== "remove") return;
          const { line, file } = open;
          await run(() => actions.remove({ ...refOf(line), fileId: file.id }), t("removed"));
          close();
        }}
      />
    </Card>
  );
}

function SafetyRow({
  line,
  can,
  onAnswer,
  onAttach,
  onRemove,
}: {
  line: SafetyLineView;
  can: SafetyCardProps["can"];
  onAnswer: () => void;
  onAttach: () => void;
  onRemove: (file: CertificateView) => void;
}) {
  const t = useTranslations("procurement.safety");
  const gap = safetyGap({ ...line, certificates: line.certificates.length });
  const isPart = line.safetyKind !== null && line.safetyKind !== "none";
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{line.name}</span>
        {line.safetyKind ? (
          <Badge tone={isPart ? "info" : "neutral"}>{t(`kinds.${line.safetyKind}`)}</Badge>
        ) : null}
        {gap ? <Badge tone="warning">{t(`gaps.${gap}`)}</Badge> : null}
        <span className="flex flex-wrap gap-1 md:ml-auto">
          {can.answer ? (
            <Button
              size="sm"
              variant="secondary"
              iconLeft={<ShieldQuestion />}
              aria-label={`${t("answer")}: ${line.name}`}
              onClick={onAnswer}
            >
              {t("answer")}
            </Button>
          ) : null}
          {can.attach && isPart ? (
            <Button
              size="sm"
              variant="secondary"
              iconLeft={<FileCheck2 />}
              aria-label={`${t("addCertificate")}: ${line.name}`}
              onClick={onAttach}
            >
              {t("addCertificate")}
            </Button>
          ) : null}
        </span>
      </div>
      {isPart && line.certificates.length > 0 ? (
        <ul className="flex flex-col">
          {line.certificates.map((file) => (
            <li key={file.id} className="flex items-center gap-1">
              <FileList files={[file]} className="min-w-0 flex-1" />
              {can.answer ? (
                <IconButton
                  label={t("removeNamed", { name: file.name })}
                  variant="ghost"
                  size="sm"
                  onClick={() => onRemove(file)}
                >
                  <Trash2 />
                </IconButton>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
