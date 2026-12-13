import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { z } from "zod";

import { listFolder, listRights, type Space } from "@/modules/files";
import { FilesScreen } from "@/modules/files/ui/files-screen";
import type { FilesScreenView } from "@/modules/files/ui/types";
import { currentActor, listStaff } from "@/modules/identity";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { NotFound } from "@/platform/problem";
import { newId } from "@/platform/ids";

import {
  addFilesAction,
  createFolderAction,
  deleteEntryAction,
  deleteFolderAction,
  removeRightAction,
  renameFolderAction,
  setRightAction,
} from "./actions";

const ACTIONS = {
  createFolder: createFolderAction,
  renameFolder: renameFolderAction,
  deleteFolder: deleteFolderAction,
  addFiles: addFilesAction,
  deleteEntry: deleteEntryAction,
  setRight: setRightAction,
  removeRight: removeRightAction,
};

/** Shared by /files/my and /files/shared: one folder of one space (ADR-070). */
export async function FilesPage({ space, folder }: { space: Space; folder?: string }) {
  const actor = await currentActor(await headers(), newId());
  const allowed =
    space === "private"
      ? actor && can(actor, "files.private")
      : actor && (can(actor, "files.shared") || can(actor, "files.manage"));
  if (!actor || !allowed) notFound();
  const db = getDb();
  const parsed = z.uuid().safeParse(folder);
  const folderId = parsed.success ? parsed.data : null;
  const view = await listFolder(db, actor, { space, folderId }).catch((e: unknown) => {
    if (e instanceof NotFound) notFound();
    throw e;
  });
  const manages = view.folder?.isTop === true && view.level === "manage";
  const [rights, staff] = manages
    ? await Promise.all([
        listRights(db, actor, { folderId: view.folder!.id }),
        // Who can be given a right: Shared Files users (a files.manage-only
        // actor cannot list them, and manages every folder anyway).
        listStaff(db, actor, {
          permission: can(actor, "files.shared") ? "files.shared" : "files.manage",
        }),
      ])
    : [null, []];
  const screen: FilesScreenView = {
    space: view.space,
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
  };
  return (
    <FilesScreen
      view={screen}
      rights={rights}
      staff={staff.map((s) => ({ id: s.id, name: s.name }))}
      actions={ACTIONS}
    />
  );
}
