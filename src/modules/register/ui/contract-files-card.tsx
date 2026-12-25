"use client";

import {
  Download,
  FileText,
  Image as ImageIcon,
  Paperclip,
  Star,
  StarOff,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DateText,
  Dialog,
  FileUploader,
  fileHref,
  IconButton,
  MediaViewer,
  PdfFrame,
  useActionRunner,
} from "@/ui";

import {
  attachContractFilesAction,
  removeContractFileAction,
  setContractSignedCopyAction,
} from "../actions";
import type { ContractFileView } from "../service/contract-files";

/** What the uploader offers; the server checks the bytes again (CONTRACT_FILES). */
export const CONTRACT_FILE_ACCEPT =
  "application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,image/jpeg,image/png";
const MAX_FILES = 20;

type Viewing = { kind: "pdf" | "image"; file: ContractFileView } | null;

/**
 * "Documents" on the contract page (ADR-101): the signed copy first, then the
 * other files. PDFs and pictures open in place; Word files download. An
 * orange notice says when a live maintenance contract has no file, and when
 * a draft contract is not in the statements of works (Max, 2026-12-21).
 */
export function ContractFilesCard({
  contract,
  files,
  canWrite,
}: {
  contract: { id: string; number: string; kind: string; status: string };
  /** null: the reader may not see contract files (no register.contract.files.read). */
  files: ContractFileView[] | null;
  canWrite: boolean;
}) {
  const t = useTranslations("register.contractFiles");
  const run = useActionRunner();
  const [adding, setAdding] = useState(false);
  const [upload, setUpload] = useState<{ fileIds: string[]; busy: boolean }>({
    fileIds: [],
    busy: false,
  });
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<ContractFileView | null>(null);
  const [viewing, setViewing] = useState<Viewing>(null);

  const live = contract.status !== "terminated";
  const missing = live && contract.kind === "servicing" && files !== null && files.length === 0;
  const draft = contract.status === "draft";
  // A terminated contract keeps its files (former clients, plan item 6): still editable.
  const writable = canWrite && files !== null;

  const save = async () => {
    if (upload.fileIds.length === 0) return;
    setSaving(true);
    try {
      await run(
        () =>
          attachContractFilesAction({
            contractId: contract.id,
            files: upload.fileIds.map((fileId) => ({ fileId })),
          }),
        t("saved", { count: upload.fileIds.length }),
      );
      setAdding(false);
      setUpload({ fileIds: [], busy: false });
    } catch {
      // The runner already showed the problem.
    } finally {
      setSaving(false);
    }
  };

  const markSigned = (file: ContractFileView) =>
    run(
      () =>
        setContractSignedCopyAction({
          contractId: contract.id,
          fileId: file.fileId,
          signed: !file.signedCopy,
        }),
      t("signedSaved"),
    ).catch(() => undefined);

  return (
    <Card
      title={t("title")}
      description={t("description")}
      actions={
        writable ? (
          <Button
            data-guide="contracts.files-add"
            size="sm"
            iconLeft={<Paperclip />}
            onClick={() => setAdding(true)}
          >
            {t("add")}
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3 px-card pt-3 pb-card">
        {draft ? (
          <Alert tone="warning" title={t("draftTitle")}>
            {t("draftBody")}
          </Alert>
        ) : null}
        {missing ? (
          <Alert tone="warning" title={t("missingTitle")}>
            {t("missingBody")}
          </Alert>
        ) : null}
        {files === null ? null : files.length === 0 ? (
          <p className="text-secondary text-text-muted">{t("empty")}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border" data-slot="contract-files">
            {files.map((file) => (
              <ContractFileRow
                key={file.fileId}
                file={file}
                writable={writable}
                onView={(kind) => setViewing({ kind, file })}
                onMark={() => void markSigned(file)}
                onRemove={() => setRemoving(file)}
              />
            ))}
          </ul>
        )}
      </div>
      <Dialog
        open={adding}
        onOpenChange={(open) => {
          if (!saving) setAdding(open);
        }}
        title={t("addTitle", { number: contract.number })}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => setAdding(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              data-guide="contracts.files-save"
              type="button"
              disabled={upload.fileIds.length === 0 || upload.busy || saving}
              loading={saving}
              onClick={() => void save()}
            >
              {t("save")}
            </Button>
          </>
        }
      >
        {adding ? (
          <FileUploader
            purpose="register.contract_files"
            accept={CONTRACT_FILE_ACCEPT}
            maxFiles={MAX_FILES}
            droppable
            label={t("add")}
            hint={t("hint")}
            onChange={({ fileIds, busy }) => setUpload({ fileIds, busy })}
          />
        ) : null}
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null);
        }}
        title={t("removeTitle", { name: removing?.name ?? "" })}
        description={t("removeBody")}
        confirmLabel={t("remove")}
        tone="danger"
        onConfirm={async () => {
          if (!removing) return;
          await run(
            () => removeContractFileAction({ contractId: contract.id, fileId: removing.fileId }),
            t("removed"),
          );
          setRemoving(null);
        }}
      />
      <Dialog
        open={viewing?.kind === "pdf"}
        onOpenChange={(open) => {
          if (!open) setViewing(null);
        }}
        title={viewing?.file.name ?? ""}
        size="lg"
      >
        {viewing?.kind === "pdf" ? (
          <PdfFrame
            key={viewing.file.fileId}
            src={fileHref(viewing.file.fileId)}
            title={viewing.file.name}
            openLabel={t("openOriginal")}
          />
        ) : null}
      </Dialog>
      <MediaViewer
        files={
          viewing?.kind === "image"
            ? [
                {
                  id: viewing.file.fileId,
                  name: viewing.file.name,
                  mimeType: viewing.file.mimeType,
                },
              ]
            : []
        }
        index={viewing?.kind === "image" ? 0 : null}
        onIndexChange={(index) => {
          if (index === null) setViewing(null);
        }}
      />
    </Card>
  );
}

function viewKind(mimeType: string): "pdf" | "image" | null {
  if (mimeType === "application/pdf") return "pdf";
  return mimeType.startsWith("image/") ? "image" : null;
}

function ContractFileRow({
  file,
  writable,
  onView,
  onMark,
  onRemove,
}: {
  file: ContractFileView;
  writable: boolean;
  onView: (kind: "pdf" | "image") => void;
  onMark: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("register.contractFiles");
  const kind = viewKind(file.mimeType);
  const Icon = kind === "image" ? ImageIcon : FileText;
  const nameClass = "truncate text-start font-medium text-text hover:text-primary hover:underline";
  return (
    <li className="flex flex-wrap items-center gap-3 py-2">
      <Icon aria-hidden className="size-5 shrink-0 text-text-muted" />
      <div className="flex min-w-0 flex-1 flex-col">
        {kind ? (
          <button
            type="button"
            onClick={() => onView(kind)}
            className={nameClass}
            aria-label={t("view", { name: file.name })}
          >
            {file.name}
          </button>
        ) : (
          <a href={fileHref(file.fileId)} className={nameClass}>
            {file.name}
          </a>
        )}
        <span className="text-secondary text-text-muted">
          {t.rich("added", { date: () => <DateText value={file.addedAt.slice(0, 10)} /> })}
        </span>
      </div>
      {file.signedCopy ? <Badge tone="success">{t("signedCopy")}</Badge> : null}
      <div className="flex items-center gap-1">
        <IconButton
          label={t("download", { name: file.name })}
          variant="ghost"
          size="sm"
          onClick={() => window.open(fileHref(file.fileId), "_blank", "noopener")}
        >
          <Download />
        </IconButton>
        {writable ? (
          <>
            <IconButton
              label={file.signedCopy ? t("unmarkSigned") : t("markSigned")}
              variant="ghost"
              size="sm"
              onClick={onMark}
            >
              {file.signedCopy ? <StarOff /> : <Star />}
            </IconButton>
            <IconButton label={t("remove")} variant="ghost" size="sm" onClick={onRemove}>
              <Trash2 />
            </IconButton>
          </>
        ) : null}
      </div>
    </li>
  );
}
