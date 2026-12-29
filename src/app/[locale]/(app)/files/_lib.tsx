import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { ComponentProps } from "react";
import { z } from "zod";

import {
  allows,
  listBin,
  listFolder,
  listLinks,
  listPrivateOwners,
  listRights,
  listSubfolders,
  searchFiles,
  searchFilesSchema,
  type Space,
} from "@/modules/files";
import { BinScreen } from "@/modules/files/ui/bin-screen";
import { FilesScreen } from "@/modules/files/ui/files-screen";
import { LinksScreen } from "@/modules/files/ui/links-screen";
import {
  type BinScreenView,
  type FilesScreenView,
  type FilesTreeData,
  placeKey,
  type TreePlace,
} from "@/modules/files/ui/types";
import { HelpButton } from "@/modules/help/ui/help-button";
import { currentActor, listStaff, userNames } from "@/modules/identity";
import { type ActorContext, can, type PermissionCode } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { NotFound } from "@/platform/problem";
import { newId } from "@/platform/ids";

import {
  addFilesAction,
  closeLinkAction,
  createFolderAction,
  createLinkAction,
  deleteEntryAction,
  deleteFolderAction,
  loadFoldersAction,
  removeRightAction,
  renameFolderAction,
  restoreEntryAction,
  restoreFolderAction,
  setRightAction,
} from "./actions";
import { filesSpacesFor, mayOpenBin, mayOpenLinks, mayOpenSpace } from "./files-spaces";

const ACTIONS = {
  createFolder: createFolderAction,
  renameFolder: renameFolderAction,
  deleteFolder: deleteFolderAction,
  addFiles: addFilesAction,
  deleteEntry: deleteEntryAction,
  setRight: setRightAction,
  removeRight: removeRightAction,
  createLink: createLinkAction,
};

/** Where the menu's one "Files" link lands: My Files, else Shared Files. */
export function firstFilesSpace(actor: ActorContext): string | undefined {
  return filesSpacesFor((p) => can(actor, p))[0]?.href;
}

type View = Awaited<ReturnType<typeof listFolder>>;

/** The tree's sections, and its levels down to the open folder. */
async function treeFor(actor: ActorContext, view: View | null): Promise<FilesTreeData> {
  const db = getDb();
  const holds = (p: PermissionCode) => can(actor, p);
  const level = (place: TreePlace) => listSubfolders(db, actor, place);
  const places: TreePlace[] = view
    ? [
        ...(view.owner ? [{ space: view.space, folderId: null, ownerId: view.owner.id }] : []),
        ...view.path.map((p) => ({ space: view.space, folderId: p.id, ownerId: null })),
      ]
    : [];
  const [own, shared, owners, levels] = await Promise.all([
    holds("files.private") ? level({ space: "private", folderId: null, ownerId: null }) : null,
    mayOpenSpace(holds, "shared")
      ? level({ space: "shared", folderId: null, ownerId: null })
      : null,
    holds("files.private.read_all") ? listPrivateOwners(db, actor) : null,
    // A folder deleted since the list was read just has no level.
    Promise.all(
      places.map(async (p) => {
        const folders = await level(p).catch((e: unknown) => {
          if (e instanceof NotFound) return [];
          throw e;
        });
        return [placeKey(p), folders] as const;
      }),
    ),
  ]);
  return {
    own,
    shared,
    owners,
    links: mayOpenLinks(holds),
    bin: mayOpenBin(holds),
    levels: Object.fromEntries(levels),
  };
}

/** Folders and files whose name holds the text, in every place the user may open. */
async function searchView(
  actor: ActorContext,
  space: Space,
  query: string,
): Promise<FilesScreenView> {
  const found = await searchFiles(getDb(), actor, { query });
  return {
    space,
    owner: null,
    folder: null,
    path: [],
    level: "read",
    folders: found.folders.map((f) => ({
      ...f,
      level: null,
      createdAt: f.createdAt.toISOString(),
    })),
    entries: found.entries.map((e) => ({
      id: e.id,
      createdAt: e.createdAt.toISOString(),
      file: { name: e.file.name, mimeType: e.file.mimeType, sizeBytes: e.file.sizeBytes },
      place: e.place,
    })),
    search: { query, more: found.more },
  };
}

export interface FilesSearchParams {
  folder?: string;
  /** Whose My Files (files.private.read_all). */
  owner?: string;
  q?: string;
}

const idOrNull = (value: unknown) => z.uuid().safeParse(value).data ?? null;

/** Shared by /files/my and /files/shared: one folder of one space (ADR-070). */
export async function FilesPage({ space, params }: { space: Space; params: FilesSearchParams }) {
  const actor = await currentActor(await headers(), newId());
  if (!actor || !mayOpenSpace((p) => can(actor, p), space)) notFound();
  const db = getDb();
  const query = searchFilesSchema.safeParse({ query: params.q });
  if (query.success) {
    const [found, tree] = await Promise.all([
      searchView(actor, space, query.data.query),
      treeFor(actor, null),
    ]);
    return <Screen view={found} tree={tree} rights={null} staff={[]} />;
  }
  const folderId = idOrNull(params.folder);
  const ownerId = space === "private" ? idOrNull(params.owner) : null;
  const view = await listFolder(db, actor, { space, folderId, ownerId }).catch((e: unknown) => {
    if (e instanceof NotFound) notFound();
    throw e;
  });
  const manages = view.folder?.isTop === true && view.level === "manage";
  const [tree, [rights, staff]] = await Promise.all([
    treeFor(actor, view),
    manages
      ? Promise.all([
          listRights(db, actor, { folderId: view.folder!.id }),
          // Who can be given a right: Shared Files users (a files.manage-only
          // actor cannot list them, and manages every folder anyway).
          listStaff(db, actor, {
            permission: can(actor, "files.shared") ? "files.shared" : "files.manage",
          }),
        ])
      : ([null, []] as const),
  ]);
  const screen: FilesScreenView = {
    space: view.space,
    owner: view.owner,
    folder: view.folder,
    path: view.path,
    level: view.level,
    folders: view.folders.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() })),
    entries: view.entries.map((e) => ({
      id: e.id,
      createdAt: e.createdAt.toISOString(),
      file: e.file
        ? { name: e.file.name, mimeType: e.file.mimeType, sizeBytes: e.file.sizeBytes }
        : null,
    })),
    search: null,
  };
  return (
    <Screen
      view={screen}
      mayLink={can(actor, "files.link.create")}
      tree={tree}
      rights={rights}
      staff={staff.map((s) => ({ id: s.id, name: s.name }))}
    />
  );
}

/** Shared top folders the viewer may put something into. */
async function writableTops(actor: ActorContext): Promise<{ id: string; name: string }[]> {
  if (!mayOpenSpace((p) => can(actor, p), "shared")) return [];
  const { folders } = await listFolder(getDb(), actor, { space: "shared" });
  return folders.filter((f) => allows(f.level, "write")).map((f) => ({ id: f.id, name: f.name }));
}

/** /files/bin: what the viewer may bring back (ADR-111). */
export async function BinPage() {
  const actor = await currentActor(await headers(), newId());
  if (!actor || !mayOpenBin((p) => can(actor, p))) notFound();
  const db = getDb();
  const [found, tree, staff] = await Promise.all([
    listBin(db, actor),
    treeFor(actor, null),
    // Who deleted it: names of the people in Shared Files.
    can(actor, "files.shared") ? listStaff(db, actor, { permission: "files.shared" }) : [],
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const view: BinScreenView = {
    items: found.items.map((i) => ({
      ...i,
      deletedAt: i.deletedAt.toISOString(),
      // Only the owner deletes in My Files.
      deletedBy: i.space === "shared" ? (names.get(i.deletedBy) ?? null) : null,
    })),
    more: found.more,
    folders: found.items.some((i) => i.needsFolder) ? await writableTops(actor) : [],
  };
  return (
    <BinScreen
      view={view}
      tree={tree}
      loadFolders={loadFoldersAction}
      actions={{ restoreFolder: restoreFolderAction, restoreEntry: restoreEntryAction }}
      help={<HelpButton />}
    />
  );
}

/** /files/links: the viewer's links for people outside the company (ADR-111). */
export async function LinksPage() {
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user" || !mayOpenLinks((p) => can(actor, p))) notFound();
  const db = getDb();
  const [found, tree] = await Promise.all([listLinks(db, actor), treeFor(actor, null)]);
  // Colleagues' links reach only a files.manage holder; those who left are named too.
  const authors = found.items.map((i) => i.createdBy).filter((id) => id !== actor.userId);
  const names =
    authors.length > 0 ? await userNames(db, actor, authors) : new Map<string, string>();
  return (
    <LinksScreen
      view={{
        items: found.items.map((i) => ({
          id: i.id,
          kind: i.kind,
          name: i.name,
          mimeType: i.mimeType,
          recipient: i.recipient,
          author: i.createdBy === actor.userId ? null : (names.get(i.createdBy) ?? null),
          expiresAt: i.expiresAt.toISOString(),
          state: i.state,
          downloads: i.downloads,
          lastDownload: i.lastDownload?.toISOString() ?? null,
        })),
        more: found.more,
      }}
      tree={tree}
      loadFolders={loadFoldersAction}
      close={closeLinkAction}
      help={<HelpButton />}
    />
  );
}

function Screen(
  props: Pick<ComponentProps<typeof FilesScreen>, "view" | "tree" | "rights" | "staff" | "mayLink">,
) {
  return (
    <FilesScreen
      {...props}
      loadFolders={loadFoldersAction}
      actions={ACTIONS}
      help={<HelpButton />}
    />
  );
}
