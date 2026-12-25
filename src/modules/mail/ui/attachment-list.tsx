"use client";

import { FolderInput, Paperclip } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Badge,
  Button,
  buttonVariants,
  callAction,
  Dialog,
  Field,
  formatBytes,
  IconButton,
  MediaViewer,
  PdfFrame,
  Select,
  useProblem,
  useToast,
} from "@/ui";

import type { AttachmentActions, AttachmentItem, SaveTarget } from "./types";
import { attachmentHref, useAttachments } from "./use-attachments";

const VIEWABLE = /^(image\/(jpeg|png|webp|gif)|video\/mp4)$/;
const isPdf = (a: AttachmentItem) => a.mimeType === "application/pdf" || /\.pdf$/i.test(a.filename);
const targetValue = (t: SaveTarget) => t.folderId ?? "private";

/**
 * The files of a message (ADR-065). A click fetches the file from Gmail the
 * first time, then shows a picture, video or PDF in place and downloads
 * anything else. "Save to Files" copies it to My Files or a shared folder.
 */
export function AttachmentList({
  files,
  actions,
  saveTargets,
}: {
  files: AttachmentItem[];
  actions: AttachmentActions;
  saveTargets: SaveTarget[];
}) {
  const t = useTranslations("mail.thread");
  const toast = useToast();
  const { statuses, busy, fetchOne } = useAttachments(actions);
  const [viewing, setViewing] = useState<AttachmentItem | null>(null);
  const [saving, setSaving] = useState<AttachmentItem | null>(null);

  const stateOf = (a: AttachmentItem) => statuses[a.id] ?? a.state;
  const usable = (a: AttachmentItem) => !["blocked", "too_large"].includes(stateOf(a));

  /** True when the file can be opened now; otherwise the user was told why not. */
  const ready = async (a: AttachmentItem): Promise<boolean> => {
    const state = await fetchOne(a.id);
    if (state === "pending" || state === "remote") {
      toast.add({ tone: "warning", title: t("notReady", { name: a.filename }) });
    }
    return state === "ready";
  };

  const open = async (a: AttachmentItem) => {
    if (!(await ready(a))) return;
    if (isPdf(a) || VIEWABLE.test(a.mimeType)) setViewing(a);
    else download(a);
  };

  const pdf = viewing && isPdf(viewing) ? viewing : null;
  const media = viewing && !pdf ? viewing : null;

  return (
    <>
      <ul className="flex flex-wrap gap-2" aria-label={t("attachments")}>
        {files.map((a) => (
          <li
            key={a.id}
            className="text-sm flex max-w-full items-center gap-1 rounded-md border border-border"
          >
            {usable(a) ? (
              <Button
                variant="ghost"
                size="sm"
                className="min-w-0"
                iconLeft={<Paperclip />}
                loading={busy.has(a.id)}
                aria-label={t("openFile", { name: a.filename })}
                onClick={() => void open(a)}
              >
                <span className="max-w-60 truncate">{a.filename}</span>
                <span className="text-xs text-text-muted">{formatBytes(a.sizeBytes)}</span>
              </Button>
            ) : (
              <span className="flex min-w-0 items-center gap-2 px-3 py-1.5">
                <Paperclip aria-hidden className="size-4 shrink-0 text-text-muted" />
                <span className="max-w-60 truncate">{a.filename}</span>
                <span className="text-xs text-text-muted">{formatBytes(a.sizeBytes)}</span>
                {stateOf(a) === "blocked" ? <Badge tone="danger">{t("blocked")}</Badge> : null}
                {stateOf(a) === "too_large" ? <Badge tone="warning">{t("tooLarge")}</Badge> : null}
              </span>
            )}
            {usable(a) && saveTargets.length > 0 ? (
              <IconButton
                size="sm"
                label={t("saveFile", { name: a.filename })}
                disabled={busy.has(a.id)}
                onClick={() => setSaving(a)}
              >
                <FolderInput />
              </IconButton>
            ) : null}
          </li>
        ))}
      </ul>

      <Dialog
        open={pdf !== null}
        onOpenChange={(next) => {
          if (!next) setViewing(null);
        }}
        title={pdf?.filename ?? ""}
        size="lg"
        footer={
          pdf ? (
            <a
              href={attachmentHref(pdf.id)}
              download
              className={buttonVariants({ variant: "secondary" })}
            >
              {t("download")}
            </a>
          ) : null
        }
      >
        {pdf ? (
          <PdfFrame
            key={pdf.id}
            src={attachmentHref(pdf.id, true)}
            title={pdf.filename}
            openLabel={t("openInTab")}
          />
        ) : null}
      </Dialog>
      <MediaViewer
        files={
          media
            ? [
                {
                  id: media.id,
                  name: media.filename,
                  mimeType: media.mimeType,
                  href: attachmentHref(media.id),
                },
              ]
            : []
        }
        index={media ? 0 : null}
        onIndexChange={(index) => {
          if (index === null) setViewing(null);
        }}
      />
      {saving ? (
        <SaveDialog
          file={saving}
          targets={saveTargets}
          ready={() => ready(saving)}
          save={actions.save}
          onClose={() => setSaving(null)}
        />
      ) : null}
    </>
  );
}

function download(a: AttachmentItem) {
  const link = document.createElement("a");
  link.href = attachmentHref(a.id);
  link.download = a.filename;
  link.click();
}

function SaveDialog({
  file,
  targets,
  ready,
  save,
  onClose,
}: {
  file: AttachmentItem;
  targets: SaveTarget[];
  ready: () => Promise<boolean>;
  save: AttachmentActions["save"];
  onClose: () => void;
}) {
  const t = useTranslations("mail.thread");
  const tu = useTranslations("ui");
  const toast = useToast();
  const report = useProblem();
  const [target, setTarget] = useState(targetValue(targets[0]!));
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const chosen = targets.find((x) => targetValue(x) === target);
    if (!chosen) return;
    setBusy(true);
    if (await ready()) {
      const r = await callAction(() => save({ attachmentId: file.id, folderId: chosen.folderId }));
      if (r.ok) {
        toast.add({ tone: "success", title: t("savedTo", { folder: chosen.name }) });
        onClose();
        return;
      }
      report(r.problem);
    }
    setBusy(false);
  };

  return (
    <Dialog
      open
      size="sm"
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
      title={t("saveTitle")}
      description={file.filename}
      footer={
        <>
          <Button variant="secondary" disabled={busy} onClick={onClose}>
            {tu("cancel")}
          </Button>
          <Button loading={busy} onClick={() => void submit()}>
            {tu("save")}
          </Button>
        </>
      }
    >
      <Field label={t("saveWhere")}>
        <Select
          value={target}
          options={targets.map((x) => ({ value: targetValue(x), label: x.name }))}
          onChange={(value) => {
            if (value) setTarget(value);
          }}
        />
      </Field>
    </Dialog>
  );
}
