"use client";

import { Camera, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import {
  Button,
  ConfirmDialog,
  Dialog,
  FileUploader,
  fileHref,
  MediaViewer,
  useActionRunner,
} from "@/ui";

import { setElevatorPhotoAction } from "../actions";

const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic";

/**
 * The lift's own photo on top of its phone and register pages (2026-12-14).
 * Tapping it opens it full size. With `register.elevator.photo` the user
 * adds, replaces (camera or gallery) or removes it; without a photo and
 * without that right nothing is shown.
 */
export function ElevatorPhoto({
  elevatorId,
  code,
  photoFileId,
  canWrite,
}: {
  elevatorId: string;
  code: string;
  photoFileId: string | null;
  canWrite: boolean;
}) {
  const t = useTranslations("register.elevator.photo");
  const run = useActionRunner();
  const [viewing, setViewing] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [upload, setUpload] = useState<{ fileIds: string[]; busy: boolean }>({
    fileIds: [],
    busy: false,
  });
  const [saving, setSaving] = useState(false);
  if (!photoFileId && !canWrite) return null;

  const photo = photoFileId
    ? { id: photoFileId, name: t("alt", { code }), mimeType: "image/jpeg" }
    : null;
  const picked = upload.fileIds[0];

  const save = async () => {
    if (!picked) return;
    setSaving(true);
    try {
      await run(() => setElevatorPhotoAction({ elevatorId, fileId: picked }), t("saved"));
      setEditing(false);
    } catch {
      // The runner already showed the problem.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2" data-slot="elevator-photo">
      {photo ? (
        <button
          type="button"
          onClick={() => setViewing(0)}
          aria-label={t("view", { code })}
          className="block aspect-video w-full cursor-zoom-in overflow-hidden rounded-lg border border-border bg-surface-muted"
        >
          {/* A redirect to a short-lived storage URL: next/image can't optimize it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={fileHref(photo.id)} alt={photo.name} className="size-full object-cover" />
        </button>
      ) : null}
      {canWrite ? (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            iconLeft={<Camera />}
            onClick={() => {
              setUpload({ fileIds: [], busy: false });
              setEditing(true);
            }}
          >
            {photo ? t("change") : t("add")}
          </Button>
          {photo ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              iconLeft={<Trash2 />}
              onClick={() => setRemoving(true)}
            >
              {t("remove")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {photo ? <MediaViewer files={[photo]} index={viewing} onIndexChange={setViewing} /> : null}
      <Dialog
        open={editing}
        onOpenChange={(open) => {
          if (!saving) setEditing(open);
        }}
        title={photo ? t("change") : t("add")}
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => setEditing(false)}
            >
              {t("cancel")}
            </Button>
            <Button
              type="button"
              disabled={!picked || upload.busy || saving}
              loading={saving}
              onClick={() => void save()}
            >
              {t("save")}
            </Button>
          </>
        }
      >
        {editing ? (
          <FileUploader
            purpose="register.elevator_photo"
            accept={PHOTO_ACCEPT}
            camera
            maxFiles={1}
            label={t("file")}
            hint={t("hint")}
            onChange={setUpload}
          />
        ) : null}
      </Dialog>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t("removeTitle")}
        description={t("removeText")}
        confirmLabel={t("remove")}
        tone="danger"
        onConfirm={async () => {
          await run(() => setElevatorPhotoAction({ elevatorId, fileId: null }), t("removed"));
        }}
      />
    </div>
  );
}
