import { headers } from "next/headers";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { z } from "zod";

import { listFolder, listRights, type Space } from "@/modules/files";
import { FilesScreen } from "@/modules/files/ui/files-screen";
import type { FilesScreenView } from "@/modules/files/ui/types";
import { currentActor, listStaff } from "@/modules/identity";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { NotFound } from "@/platform/problem";
import { newId } from "@/platform/ids";
import { RouteTabs } from "@/ui";

import {
  addFilesAction,
  createFolderAction,
  deleteEntryAction,
  deleteFolderAction,
  removeRightAction,
  renameFolderAction,
  setRightAction,
} from "./actions";
import { filesSpacesFor, mayOpenSpace } from "./files-spaces";

const ACTIONS = {
  createFolder: createFolderAction,
  renameFolder: renameFolderAction,
  deleteFolder: deleteFolderAction,
  addFiles: addFilesAction,
  deleteEntry: deleteEntryAction,
  setRight: setRightAction,
  removeRight: removeRightAction,
};

/** Where the menu's one "Files" link lands: My Files, else Shared Files. */
export function firstFilesSpace(actor: ActorContext): string | undefined {
  return filesSpacesFor((p) => can(actor, p))[0]?.href;
}

/** My Files and Shared Files as tabs of one window (Max 2026-12-20); only the ones the user may open. */
async function FilesTabs({ actor }: { actor: ActorContext }) {
  const t = await getTranslations("nav");
  const tabs = filesSpacesFor((p) => can(actor, p)).map((s) => ({
    href: s.href,
    label: t(s.labelKey),
  }));
  return <RouteTabs tabs={tabs} label={t("filesTabs")} />;
}

/** Shared by /files/my and /files/shared: one folder of one space (ADR-070). */
export async function FilesPage({ space, folder }: { space: Space; folder?: string }) {
  const actor = await currentActor(await headers(), newId());
  if (!actor || !mayOpenSpace((p) => can(actor, p), space)) notFound();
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
    <>
      <FilesTabs actor={actor} />
      <FilesScreen
        view={screen}
        rights={rights}
        staff={staff.map((s) => ({ id: s.id, name: s.name }))}
        actions={ACTIONS}
      />
    </>
  );
}
