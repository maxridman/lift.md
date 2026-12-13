"use client";

import {
  File as FileIcon,
  FileImage,
  FileVideo,
  Folder,
  FolderPlus,
  MoreVertical,
  Share2,
  Upload,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { z } from "zod";

import { Link } from "@/i18n/navigation";
import {
  Button,
  Card,
  ConfirmDialog,
  DateText,
  Dialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  FileUploader,
  formatBytes,
  IconButton,
  MediaViewer,
  PageHeader,
  SchemaFormDrawer,
  SearchableSelect,
  Select,
  type StoredFileItem,
  type UploadTransport,
} from "@/ui";

import { allows, type Level, LEVELS, type Space } from "../engine/access";
import type { FilesAction, FilesScreenView } from "./types";
import { useFilesAction } from "./use-files-action";

export const FILES_ACCEPT =
  "application/pdf,image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime," +
  ".xlsx,.docx,.pptx";

const nameForm = z.object({ name: z.string().trim().min(1).max(200) });

export interface FilesActions {
  createFolder: FilesAction;
  renameFolder: FilesAction;
  deleteFolder: FilesAction;
  addFiles: FilesAction;
  deleteEntry: FilesAction;
  setRight: FilesAction;
  removeRight: FilesAction;
}

const entryHref = (id: string) => `/api/v1/files/entries/${encodeURIComponent(id)}`;
const isMedia = (mime: string) => mime.startsWith("image/") || mime.startsWith("video/");

type Dialogs =
  | { kind: "new" }
  | { kind: "upload" }
  | { kind: "share" }
  | { kind: "rename"; id: string; name: string }
  | { kind: "deleteFolder"; id: string; name: string }
  | { kind: "deleteFile"; id: string; name: string };

/**
 * My Files and Shared Files (M9, ADR-070): a folder list like a file drive.
 * Folders first, then files; images and videos open in place. Rights are set
 * on a shared top folder and cover everything in it.
 */
export function FilesScreen({
  view,
  staff,
  rights,
  actions,
  uploadTransport,
}: {
  view: FilesScreenView;
  /** People who may use Shared Files, for the rights dialog. */
  staff: { id: string; name: string }[];
  /** The rights on this shared top folder, when the viewer manages it. */
  rights: { userId: string; level: Level }[] | null;
  actions: FilesActions;
  uploadTransport?: UploadTransport;
}) {
  const t = useTranslations("files");
  const tn = useTranslations("nav");
  const { busy, run } = useFilesAction();
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const [upload, setUpload] = useState<{ fileIds: string[]; busy: boolean }>({
    fileIds: [],
    busy: false,
  });
  const [viewing, setViewing] = useState<number | null>(null);
  // The last item asked about, kept so the dialog's title stays while it closes.
  const [doomed, setDoomed] = useState<Extract<
    Dialogs,
    { kind: "deleteFolder" | "deleteFile" }
  > | null>(null);

  const space: Space = view.space;
  const folderId = view.folder?.id ?? null;
  const base = space === "private" ? "/files/my" : "/files/shared";
  const title = space === "private" ? tn("myFiles") : tn("sharedFiles");
  const canWrite = allows(view.level, "write");
  const atSharedTop = space === "shared" && folderId === null;
  const canUpload = canWrite && !atSharedTop;
  const folderHref = (id: string | null) => (id ? `${base}?folder=${id}` : base);
  const close = () => setDialog(null);

  const media: StoredFileItem[] = view.entries.flatMap((e) =>
    e.file && isMedia(e.file.mimeType)
      ? [{ id: e.id, name: e.file.name, mimeType: e.file.mimeType, href: entryHref(e.id) }]
      : [],
  );

  const breadcrumbs = [
    { label: tn("groupOverview") },
    { label: title, href: folderId ? base : undefined },
    ...view.path.map((p, i) => ({
      label: p.name,
      href: i < view.path.length - 1 ? folderHref(p.id) : undefined,
    })),
  ];

  return (
    <>
      <PageHeader
        title={view.folder?.name ?? title}
        description={folderId ? undefined : t(`${space}.description`)}
        breadcrumbs={breadcrumbs}
        actions={
          <>
            {view.folder?.isTop && view.level === "manage" ? (
              <Button
                variant="secondary"
                iconLeft={<Share2 />}
                onClick={() => setDialog({ kind: "share" })}
              >
                {t("share")}
              </Button>
            ) : null}
            {canWrite ? (
              <Button
                variant="secondary"
                iconLeft={<FolderPlus />}
                onClick={() => setDialog({ kind: "new" })}
              >
                {t("newFolder")}
              </Button>
            ) : null}
            {canUpload ? (
              <Button iconLeft={<Upload />} onClick={() => setDialog({ kind: "upload" })}>
                {t("upload")}
              </Button>
            ) : null}
          </>
        }
      />
      <Card className="overflow-hidden p-0">
        {view.folders.length === 0 && view.entries.length === 0 ? (
          <EmptyState
            title={atSharedTop ? t("shared.empty") : t("empty")}
            description={
              atSharedTop ? t("shared.emptyHint") : canUpload ? t("emptyHint") : undefined
            }
          />
        ) : (
          <ul aria-label={t("contents")} className="divide-y divide-border">
            {view.folders.map((f) => {
              const manageable = atSharedTop ? f.level === "manage" : canWrite;
              return (
                <Row
                  key={f.id}
                  icon={<Folder className="size-5 text-primary" aria-hidden />}
                  name={
                    <Link href={folderHref(f.id)} className="truncate hover:underline">
                      {f.name}
                    </Link>
                  }
                  meta={atSharedTop && f.level ? t(`level.${f.level}`) : t("folder")}
                  date={f.createdAt}
                  menu={
                    manageable ? (
                      <RowMenu label={t("folderActions", { name: f.name })}>
                        <DropdownMenuItem
                          onClick={() => setDialog({ kind: "rename", id: f.id, name: f.name })}
                        >
                          {t("rename")}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          tone="danger"
                          onClick={() => {
                            const d = { kind: "deleteFolder", id: f.id, name: f.name } as const;
                            setDoomed(d);
                            setDialog(d);
                          }}
                        >
                          {t("delete")}
                        </DropdownMenuItem>
                      </RowMenu>
                    ) : null
                  }
                />
              );
            })}
            {view.entries.map((e) => {
              const file = e.file;
              const mediaIndex = media.findIndex((m) => m.id === e.id);
              const Icon = !file
                ? FileIcon
                : file.mimeType.startsWith("image/")
                  ? FileImage
                  : file.mimeType.startsWith("video/")
                    ? FileVideo
                    : FileIcon;
              return (
                <Row
                  key={e.id}
                  icon={<Icon className="size-5 text-text-muted" aria-hidden />}
                  name={
                    !file ? (
                      <span className="truncate text-text-muted">{t("checking")}</span>
                    ) : mediaIndex >= 0 ? (
                      <button
                        type="button"
                        className="truncate text-start hover:underline"
                        onClick={() => setViewing(mediaIndex)}
                      >
                        {file.name}
                      </button>
                    ) : (
                      <a href={entryHref(e.id)} download className="truncate hover:underline">
                        {file.name}
                      </a>
                    )
                  }
                  meta={file ? formatBytes(file.sizeBytes) : null}
                  date={e.createdAt}
                  menu={
                    file ? (
                      <RowMenu label={t("fileActions", { name: file.name })}>
                        <DropdownMenuItem render={<a href={entryHref(e.id)} download />}>
                          {t("download")}
                        </DropdownMenuItem>
                        {canWrite ? (
                          <DropdownMenuItem
                            tone="danger"
                            onClick={() => {
                              const d = { kind: "deleteFile", id: e.id, name: file.name } as const;
                              setDoomed(d);
                              setDialog(d);
                            }}
                          >
                            {t("delete")}
                          </DropdownMenuItem>
                        ) : null}
                      </RowMenu>
                    ) : null
                  }
                />
              );
            })}
          </ul>
        )}
      </Card>

      <MediaViewer files={media} index={viewing} onIndexChange={setViewing} />

      {dialog?.kind === "new" || dialog?.kind === "rename" ? (
        <SchemaFormDrawer
          open
          onOpenChange={(open) => !open && close()}
          formId="files-folder-name"
          title={dialog.kind === "new" ? t("newFolder") : t("rename")}
          submitLabel={dialog.kind === "new" ? t("create") : t("save")}
          schema={nameForm}
          defaults={{ name: dialog.kind === "rename" ? dialog.name : "" }}
          fields={[{ name: "name", label: t("folderName"), required: true }]}
          action={(values) => {
            const { name } = values as z.infer<typeof nameForm>;
            return dialog.kind === "new"
              ? actions.createFolder({ space, parentId: folderId, name })
              : actions.renameFolder({ space, folderId: dialog.id, name });
          }}
          success={dialog.kind === "new" ? t("created") : t("renamed")}
          onDone={close}
        />
      ) : null}

      <Dialog
        open={dialog?.kind === "upload"}
        onOpenChange={(open) => {
          if (!open) close();
        }}
        title={t("upload")}
        footer={
          <Button
            disabled={busy || upload.busy || upload.fileIds.length === 0}
            onClick={() =>
              void run(actions.addFiles, { space, folderId, fileIds: upload.fileIds }).then(
                (ok) => ok && close(),
              )
            }
          >
            {t("addToFolder")}
          </Button>
        }
      >
        {dialog?.kind === "upload" ? (
          <FileUploader
            purpose={`files.${space}`}
            accept={FILES_ACCEPT}
            label={t("pickFiles")}
            hint={t("uploadHint")}
            onChange={setUpload}
            transport={uploadTransport}
          />
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={dialog?.kind === "deleteFolder" || dialog?.kind === "deleteFile"}
        onOpenChange={(open) => !open && close()}
        tone="danger"
        title={
          doomed?.kind === "deleteFolder"
            ? t("deleteFolderTitle", { name: doomed.name })
            : doomed
              ? t("deleteFileTitle", { name: doomed.name })
              : ""
        }
        description={doomed?.kind === "deleteFolder" ? t("deleteFolderHint") : undefined}
        confirmLabel={t("delete")}
        onConfirm={async () => {
          if (!doomed) return;
          const ok =
            doomed.kind === "deleteFolder"
              ? await run(actions.deleteFolder, { space, folderId: doomed.id })
              : await run(actions.deleteEntry, { entryId: doomed.id });
          if (ok) close();
        }}
      />

      {dialog?.kind === "share" && folderId && rights ? (
        <RightsDialog
          rights={rights}
          staff={staff}
          busy={busy}
          onClose={close}
          set={(userId, level) => run(actions.setRight, { folderId, userId, level })}
          remove={(userId) => run(actions.removeRight, { folderId, userId })}
        />
      ) : null}
    </>
  );
}

function Row({
  icon,
  name,
  meta,
  date,
  menu,
}: {
  icon: React.ReactNode;
  name: React.ReactNode;
  meta: React.ReactNode;
  date: string;
  menu: React.ReactNode;
}) {
  return (
    <li className="text-sm hover:bg-surface-sunken flex min-h-12 items-center gap-3 px-4 py-2">
      {icon}
      <span className="flex min-w-0 flex-1 font-medium text-text">{name}</span>
      <span className="hidden w-28 shrink-0 text-text-muted sm:block">{meta}</span>
      <DateText value={date} format="list" className="w-24 shrink-0 text-end text-text-muted" />
      <span className="flex w-9 shrink-0 justify-end">{menu}</span>
    </li>
  );
}

function RowMenu({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton label={label} variant="ghost" size="sm">
            <MoreVertical />
          </IconButton>
        }
      />
      <DropdownMenuContent align="end">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

function RightsDialog({
  rights,
  staff,
  busy,
  onClose,
  set,
  remove,
}: {
  rights: { userId: string; level: Level }[];
  staff: { id: string; name: string }[];
  busy: boolean;
  onClose(): void;
  set(userId: string, level: Level): Promise<boolean>;
  remove(userId: string): Promise<boolean>;
}) {
  const t = useTranslations("files");
  const [person, setPerson] = useState<string | null>(null);
  const [level, setLevel] = useState<Level>("read");
  const nameOf = new Map(staff.map((s) => [s.id, s.name]));
  const levels = LEVELS.map((l) => ({ value: l, label: t(`level.${l}`) }));
  const candidates = staff
    .filter((s) => !rights.some((r) => r.userId === s.id))
    .map((s) => ({ value: s.id, label: s.name }));

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("share")}
      description={t("shareHint")}
    >
      <div className="flex flex-col gap-4">
        <ul aria-label={t("people")} className="flex flex-col divide-y divide-border">
          {rights.map((r) => (
            <li key={r.userId} className="flex items-center gap-2 py-2">
              <span className="min-w-0 flex-1 truncate">
                {nameOf.get(r.userId) ?? t("formerUser")}
              </span>
              <Select
                aria-label={t("levelFor", { name: nameOf.get(r.userId) ?? t("formerUser") })}
                options={levels}
                value={r.level}
                disabled={busy}
                onChange={(v) => v && v !== r.level && void set(r.userId, v)}
                className="w-36"
              />
              <IconButton
                label={t("removePerson")}
                variant="ghost"
                disabled={busy}
                onClick={() => void remove(r.userId)}
              >
                <UserMinus />
              </IconButton>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-48 flex-1">
            <SearchableSelect
              aria-label={t("addPerson")}
              options={candidates}
              value={person}
              onChange={setPerson}
              placeholder={t("pickPerson")}
              disabled={busy || candidates.length === 0}
            />
          </div>
          <Select
            aria-label={t("levelNew")}
            options={levels}
            value={level}
            onChange={(v) => v && setLevel(v)}
            className="w-36"
          />
          <Button
            variant="secondary"
            iconLeft={<UserPlus />}
            disabled={busy || !person}
            onClick={() => person && void set(person, level).then((ok) => ok && setPerson(null))}
          >
            {t("addPerson")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
