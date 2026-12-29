"use client";

import { Folder, FolderPlus, LayoutGrid, List, Search, Share2, Upload } from "lucide-react";
import { useTranslations } from "next-intl";
import { type ReactNode, useRef, useState } from "react";
import { z } from "zod";

import { Link, useRouter } from "@/i18n/navigation";
import {
  Button,
  Card,
  cn,
  ConfirmDialog,
  Dialog,
  DropdownMenuItem,
  type DroppedFiles,
  EmptyState,
  FileUploader,
  formatBytes,
  IconButton,
  Input,
  MediaViewer,
  SchemaFormDrawer,
  Select,
  type StoredFileItem,
  type UploadTransport,
  useFileDrop,
  useLiveRefresh,
  useToast,
} from "@/ui";

import { allows, type Level, type Space } from "../engine/access";
import { FilesHeader } from "./files-header";
import { FileKindIcon, FilesItem, ItemMenu } from "./files-items";
import { placeHref } from "./folder-tree";
import { type CreatedLink, LinkDialog, type LinkSubject } from "./link-dialog";
import { RightsDialog } from "./rights-dialog";
import { TreeButton, TreePane } from "./tree-pane";
import type { FilesAction, FilesScreenView, FilesTreeData, LoadFolders } from "./types";
import { useFilesAction } from "./use-files-action";
import { useFilesLayout } from "./use-files-layout";

export const FILES_ACCEPT =
  "application/pdf,image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime," +
  ".xlsx,.docx,.pptx";

const nameForm = z.object({ name: z.string().trim().min(1).max(200) });

/** Files and folders colleagues add show within this time while the page is visible. */
export const FILES_REFRESH_MS = 10_000;
/** One upload adds at most this many files (the `addFiles` limit). */
export const FILES_PER_UPLOAD = 50;

export interface FilesActions {
  createFolder: FilesAction;
  renameFolder: FilesAction;
  deleteFolder: FilesAction;
  addFiles: FilesAction;
  deleteEntry: FilesAction;
  setRight: FilesAction;
  removeRight: FilesAction;
  createLink: FilesAction<CreatedLink>;
}

const entryHref = (id: string) => `/api/v1/files/entries/${encodeURIComponent(id)}`;
/** What opens in place; the rest downloads. */
const opensHere = (mime: string) =>
  mime.startsWith("image/") || mime.startsWith("video/") || mime === "application/pdf";

/** The kinds the list can be narrowed to. */
const KINDS = ["all", "documents", "photos", "videos"] as const;
type Kind = (typeof KINDS)[number];
function kindOf(mime: string): Kind {
  if (mime.startsWith("image/")) return "photos";
  return mime.startsWith("video/") ? "videos" : "documents";
}

/** Where an upload goes: the open folder, or a folder row files were dropped on. */
interface UploadTarget {
  folderId: string | null;
  /** Set when it is not the open folder. */
  name: string | null;
}

type Dialogs =
  | { kind: "new" }
  | {
      kind: "upload";
      target: UploadTarget;
      /** Dropped files, uploaded as the dialog opens and added once all are ready. */
      dropped?: File[];
    }
  | { kind: "share" }
  | { kind: "link"; subject: LinkSubject }
  | { kind: "rename"; id: string; name: string }
  | { kind: "deleteFolder"; id: string; name: string }
  | { kind: "deleteFile"; id: string; name: string };

/**
 * My Files and Shared Files (M9, ADR-070, ADR-111): the folder tree on the
 * left, the open folder (or a search) on the right. Folders first, then files; images and videos open in place. Rights are set
 * on a shared top folder and cover everything in it.
 */
export function FilesScreen({
  view,
  tree,
  loadFolders,
  staff,
  rights,
  mayLink = false,
  actions,
  help,
  uploadTransport,
}: {
  view: FilesScreenView;
  tree: FilesTreeData;
  loadFolders: LoadFolders;
  /** People who may use Shared Files, for the rights dialog. */
  staff: { id: string; name: string }[];
  /** The rights on this shared top folder, when the viewer manages it. */
  rights: { userId: string; level: Level }[] | null;
  /** Whether the viewer may make links for people outside the company (files.link.create). */
  mayLink?: boolean;
  actions: FilesActions;
  /** The button that opens this window's help (Files has no Help tab, ADR-111). */
  help?: ReactNode;
  uploadTransport?: UploadTransport;
}) {
  const t = useTranslations("files");
  const tn = useTranslations("nav");
  const router = useRouter();
  const { busy, run } = useFilesAction();
  const [layout, setLayout] = useFilesLayout();
  // The type filter holds for the folder it was chosen in.
  const [filter, setFilter] = useState<{ at: string; kind: Kind } | null>(null);
  const [treeOpen, setTreeOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const toast = useToast();
  const [upload, setUpload] = useState<{ fileIds: string[]; busy: boolean; failed: number }>({
    fileIds: [],
    busy: false,
    failed: 0,
  });
  // A new key per upload dialog, so dropped files always start a fresh uploader.
  const [uploadKey, setUploadKey] = useState(0);
  // Dropped files are added by themselves once, when all of them are ready.
  const autoAdd = useRef(false);
  useLiveRefresh(FILES_REFRESH_MS);
  const [viewing, setViewing] = useState<number | null>(null);
  // The last item asked about, kept so the dialog's title stays while it closes.
  const [doomed, setDoomed] = useState<Extract<
    Dialogs,
    { kind: "deleteFolder" | "deleteFile" }
  > | null>(null);

  const space: Space = view.space;
  const folderId = view.folder?.id ?? null;
  const base = placeHref({ space, folderId: null, ownerId: null });
  const searching = view.search !== null;
  const here = `${space}:${view.owner?.id ?? ""}:${folderId ?? ""}:${view.search?.query ?? ""}`;
  const kind = filter?.at === here ? filter.kind : "all";
  const title = space === "private" ? tn("myFiles") : tn("sharedFiles");
  const canWrite = !searching && allows(view.level, "write");
  const canDelete = !searching && allows(view.level, "delete");
  // The owner of a private file, or whoever manages the shared folder (ADR-111).
  const canLink = !searching && mayLink && view.level === "manage";
  const linkTo = (subject: LinkSubject) => setDialog({ kind: "link", subject });
  const atSharedTop = !searching && space === "shared" && folderId === null;
  const canUpload = canWrite && !atSharedTop;
  const folderHref = (id: string, inSpace: Space = space) =>
    placeHref({ space: inSpace, folderId: id, ownerId: null });
  const close = () => {
    autoAdd.current = false;
    setDialog(null);
  };

  const addUploaded = (target: UploadTarget, fileIds: string[]) =>
    run(actions.addFiles, { space, folderId: target.folderId, fileIds }).then(
      (ok) => ok && close(),
    );

  const openUpload = (target: UploadTarget, drop?: DroppedFiles) => {
    // What is added must show, whatever its type.
    setFilter(null);
    // An upload dialog already open keeps its files; the dialog takes drops itself.
    if (dialog?.kind === "upload") return;
    if (drop) {
      if (drop.folders > 0) {
        toast.add({
          tone: "warning",
          title: t("dropFolders", { count: drop.folders }),
          description: t("dropFoldersHint"),
        });
      }
      if (drop.files.length === 0) return;
      if (drop.files.length > FILES_PER_UPLOAD) {
        toast.add({ tone: "warning", title: t("dropTooMany", { max: FILES_PER_UPLOAD }) });
      }
    }
    autoAdd.current = drop !== undefined;
    setUpload({ fileIds: [], busy: false, failed: 0 });
    setUploadKey((k) => k + 1);
    setDialog({ kind: "upload", target, dropped: drop?.files.slice(0, FILES_PER_UPLOAD) });
  };

  const thisFolder: UploadTarget = { folderId, name: null };
  const pageDrop = useFileDrop((drop) => openUpload(thisFolder, drop), { enabled: canUpload });

  // A narrowed list shows files of that kind only.
  const folders = kind === "all" ? view.folders : [];
  const entries =
    kind === "all"
      ? view.entries
      : view.entries.filter((e) => e.file && kindOf(e.file.mimeType) === kind);
  const viewable: StoredFileItem[] = entries.flatMap((e) =>
    e.file && opensHere(e.file.mimeType)
      ? [{ id: e.id, name: e.file.name, mimeType: e.file.mimeType, href: entryHref(e.id) }]
      : [],
  );

  const rootTitle = view.owner ? (view.owner.name ?? t("formerUser")) : title;
  const parents = searching
    ? []
    : [
        ...(view.owner ? [{ label: t("owners") }] : []),
        ...(folderId
          ? [
              {
                label: rootTitle,
                href: placeHref({ space, folderId: null, ownerId: view.owner?.id ?? null }),
              },
            ]
          : []),
        ...view.path.slice(0, -1).map((p) => ({ label: p.name, href: folderHref(p.id) })),
      ];
  const heading = view.search
    ? t("searchTitle", { query: view.search.query })
    : (view.folder?.name ?? rootTitle);
  const description = searching
    ? undefined
    : view.owner
      ? t("ownerNotice")
      : folderId
        ? undefined
        : t(`${space}.description`);
  const empty =
    kind !== "all"
      ? { title: t("emptyKind") }
      : searching
        ? { title: t("searchNone"), description: t("searchNoneHint") }
        : atSharedTop
          ? { title: t("shared.empty"), description: t("shared.emptyHint") }
          : { title: t("empty"), description: canUpload ? t("emptyHint") : undefined };

  const hasItems = folders.length > 0 || entries.length > 0;

  return (
    <>
      {/* The whole page takes dropped files, down to the bottom of the window: it covers main's padding too. */}
      <div
        className={cn(
          "group/files -mx-page-x -my-6 flex flex-1 items-start gap-6 px-page-x py-6 xl:-mx-page-x-desktop xl:px-page-x-desktop",
          pageDrop.over &&
            "rounded-lg ring-2 ring-primary ring-inset has-[[data-drop-over]]:ring-0",
        )}
        data-testid="files-drop-zone"
        {...pageDrop.props}
      >
        <TreePane
          view={view}
          tree={tree}
          load={loadFolders}
          open={treeOpen}
          onOpenChange={setTreeOpen}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <FilesHeader
            parents={parents}
            title={heading}
            description={description}
            actions={
              <>
                {help}
                {view.folder?.isTop && view.level === "manage" ? (
                  <Button
                    data-guide="files.share"
                    variant="secondary"
                    iconLeft={<Share2 />}
                    onClick={() => setDialog({ kind: "share" })}
                  >
                    {t("share")}
                  </Button>
                ) : null}
                {canWrite ? (
                  <Button
                    data-guide="files.new-folder"
                    variant="secondary"
                    iconLeft={<FolderPlus />}
                    onClick={() => {
                      setFilter(null);
                      setDialog({ kind: "new" });
                    }}
                  >
                    {t("newFolder")}
                  </Button>
                ) : null}
                {canUpload ? (
                  <Button
                    data-guide="files.upload"
                    iconLeft={<Upload />}
                    onClick={() => openUpload(thisFolder)}
                  >
                    {t("upload")}
                  </Button>
                ) : null}
              </>
            }
          />
          <div className="flex flex-wrap items-center gap-2">
            <TreeButton onClick={() => setTreeOpen(true)} />
            {/* Search never covers another person's My Files, so it isn't offered there. */}
            {view.owner ? null : (
              <form
                role="search"
                className="w-full sm:w-72"
                onSubmit={(event) => {
                  event.preventDefault();
                  const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
                  router.push(q ? `${base}?q=${encodeURIComponent(q)}` : base);
                }}
              >
                <Input
                  // Another search or a folder starts from its own text.
                  key={view.search?.query ?? ""}
                  type="search"
                  name="q"
                  maxLength={100}
                  defaultValue={view.search?.query ?? ""}
                  aria-label={t("search")}
                  placeholder={t("search")}
                  prefix={<Search />}
                />
              </form>
            )}
            <Select
              aria-label={t("kindLabel")}
              options={KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
              value={kind}
              onChange={(v) => v && setFilter({ at: here, kind: v })}
              className="w-40"
            />
            <div role="group" aria-label={t("layout")} className="ms-auto flex gap-1">
              <IconButton
                label={t("layoutList")}
                aria-pressed={layout === "list"}
                variant={layout === "list" ? "secondary" : "ghost"}
                onClick={() => setLayout("list")}
              >
                <List />
              </IconButton>
              <IconButton
                label={t("layoutGrid")}
                aria-pressed={layout === "grid"}
                variant={layout === "grid" ? "secondary" : "ghost"}
                onClick={() => setLayout("grid")}
              >
                <LayoutGrid />
              </IconButton>
            </div>
          </div>
          <div>
            {canUpload ? <p className="sr-only">{t("dropHint")}</p> : null}
            {/* Always mounted, so screen readers announce the text; hidden while a folder row is the target. */}
            <div
              role="status"
              className="pointer-events-none fixed inset-x-0 bottom-6 z-30 flex justify-center px-4 group-has-[[data-drop-over]]/files:hidden"
            >
              {pageDrop.over ? (
                <span className="flex items-center gap-2 rounded-full bg-primary-solid px-4 py-2 font-medium text-on-primary shadow-overlay">
                  <Upload className="size-5" aria-hidden />
                  {t("dropHere", { name: heading })}
                </span>
              ) : null}
            </div>
            <Card
              padding="none"
              className={cn(
                "overflow-hidden",
                layout === "grid" && hasItems && "overflow-visible border-0 bg-transparent",
              )}
            >
              {!hasItems ? (
                <EmptyState {...empty} />
              ) : (
                <ul
                  data-guide="files.list"
                  aria-label={t("contents")}
                  className={
                    layout === "grid"
                      ? "grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5"
                      : "divide-y divide-border"
                  }
                >
                  {folders.map((f) => {
                    const renamable = atSharedTop ? f.level === "manage" : canWrite;
                    const deletable = atSharedTop ? f.level === "manage" : canDelete;
                    const writable = atSharedTop
                      ? f.level !== null && allows(f.level, "write")
                      : canWrite;
                    return (
                      <FilesItem
                        layout={layout}
                        key={f.id}
                        dropLabel={writable ? t("dropHere", { name: f.name }) : undefined}
                        onFiles={
                          writable
                            ? (drop) => openUpload({ folderId: f.id, name: f.name }, drop)
                            : undefined
                        }
                        icon={<Folder className="size-5 text-primary" aria-hidden />}
                        name={
                          <Link
                            href={folderHref(f.id, f.space)}
                            className="truncate hover:underline"
                          >
                            {f.name}
                          </Link>
                        }
                        meta={
                          f.space
                            ? tn(f.space === "private" ? "myFiles" : "sharedFiles")
                            : atSharedTop && f.level
                              ? t(`level.${f.level}`)
                              : t("folder")
                        }
                        date={f.createdAt}
                        menu={
                          renamable ? (
                            <ItemMenu label={t("folderActions", { name: f.name })}>
                              <DropdownMenuItem
                                onClick={() =>
                                  setDialog({ kind: "rename", id: f.id, name: f.name })
                                }
                              >
                                {t("rename")}
                              </DropdownMenuItem>
                              {(atSharedTop ? mayLink && f.level === "manage" : canLink) ? (
                                <DropdownMenuItem
                                  onClick={() => linkTo({ kind: "folder", id: f.id, name: f.name })}
                                >
                                  {t("links.menu")}
                                </DropdownMenuItem>
                              ) : null}
                              {deletable ? (
                                <DropdownMenuItem
                                  tone="danger"
                                  onClick={() => {
                                    const d = {
                                      kind: "deleteFolder",
                                      id: f.id,
                                      name: f.name,
                                    } as const;
                                    setDoomed(d);
                                    setDialog(d);
                                  }}
                                >
                                  {t("delete")}
                                </DropdownMenuItem>
                              ) : null}
                            </ItemMenu>
                          ) : null
                        }
                      />
                    );
                  })}
                  {entries.map((e) => {
                    const file = e.file;
                    const viewIndex = viewable.findIndex((m) => m.id === e.id);
                    return (
                      <FilesItem
                        layout={layout}
                        key={e.id}
                        icon={<FileKindIcon mimeType={file?.mimeType ?? null} />}
                        name={
                          !file ? (
                            <span className="truncate text-text-muted">{t("checking")}</span>
                          ) : viewIndex >= 0 ? (
                            <button
                              type="button"
                              className="truncate text-start hover:underline"
                              onClick={() => setViewing(viewIndex)}
                            >
                              {file.name}
                            </button>
                          ) : (
                            <a href={entryHref(e.id)} download className="truncate hover:underline">
                              {file.name}
                            </a>
                          )
                        }
                        meta={
                          e.place ? (
                            <Link
                              href={placeHref({
                                space: e.place.space,
                                folderId: e.place.folder?.id ?? null,
                                ownerId: null,
                              })}
                              className="hover:text-text hover:underline"
                            >
                              {e.place.folder?.name ?? tn("myFiles")}
                            </Link>
                          ) : file ? (
                            formatBytes(file.sizeBytes)
                          ) : null
                        }
                        date={e.createdAt}
                        menu={
                          file ? (
                            <ItemMenu label={t("fileActions", { name: file.name })}>
                              <DropdownMenuItem render={<a href={entryHref(e.id)} download />}>
                                {t("download")}
                              </DropdownMenuItem>
                              {canLink ? (
                                <DropdownMenuItem
                                  onClick={() =>
                                    linkTo({ kind: "file", id: e.id, name: file.name })
                                  }
                                >
                                  {t("links.menu")}
                                </DropdownMenuItem>
                              ) : null}
                              {canDelete ? (
                                <DropdownMenuItem
                                  tone="danger"
                                  onClick={() => {
                                    const d = {
                                      kind: "deleteFile",
                                      id: e.id,
                                      name: file.name,
                                    } as const;
                                    setDoomed(d);
                                    setDialog(d);
                                  }}
                                >
                                  {t("delete")}
                                </DropdownMenuItem>
                              ) : null}
                            </ItemMenu>
                          ) : null
                        }
                      />
                    );
                  })}
                </ul>
              )}
            </Card>
            {view.search?.more ? (
              <p className="pt-3 text-secondary text-text-muted">{t("searchMore")}</p>
            ) : null}
          </div>
        </div>
      </div>

      <MediaViewer files={viewable} index={viewing} onIndexChange={setViewing} />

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
        title={
          dialog?.kind === "upload" && dialog.target.name
            ? t("uploadTo", { name: dialog.target.name })
            : t("upload")
        }
        footer={
          <Button
            data-guide="files.add"
            disabled={busy || upload.busy || upload.fileIds.length === 0}
            onClick={() =>
              dialog?.kind === "upload" && void addUploaded(dialog.target, upload.fileIds)
            }
          >
            {t("addToFolder")}
          </Button>
        }
      >
        {dialog?.kind === "upload" ? (
          <FileUploader
            key={uploadKey}
            purpose={`files.${space}`}
            accept={FILES_ACCEPT}
            label={t("pickFiles")}
            hint={t("uploadHint")}
            droppable
            maxFiles={FILES_PER_UPLOAD}
            initialFiles={dialog.dropped}
            onChange={(state) => {
              setUpload(state);
              // Dropped files go in by themselves once all uploaded; a failure waits for the person.
              if (state.failed > 0) autoAdd.current = false;
              if (autoAdd.current && !state.busy && state.fileIds.length > 0) {
                autoAdd.current = false;
                void addUploaded(dialog.target, state.fileIds);
              }
            }}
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
        description={doomed?.kind === "deleteFolder" ? t("deleteFolderHint") : t("deleteFileHint")}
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

      {dialog?.kind === "link" ? (
        <LinkDialog subject={dialog.subject} create={actions.createLink} onClose={close} />
      ) : null}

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
