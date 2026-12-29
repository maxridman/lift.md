"use server";

import {
  addFiles,
  addFilesSchema,
  closeLink,
  closeLinkSchema,
  createFolder,
  createFolderSchema,
  createLink,
  createLinkSchema,
  deleteEntry,
  deleteFolder,
  deleteFolderSchema,
  entrySchema,
  listSubfolders,
  placeSchema,
  removeRight,
  removeRightSchema,
  renameFolder,
  renameFolderSchema,
  restoreEntry,
  restoreEntrySchema,
  restoreFolder,
  restoreFolderSchema,
  setRight,
  setRightSchema,
} from "@/modules/files";
import { runAction } from "@/modules/identity";
import { getDb } from "@/platform/db";

/**
 * My Files and Shared Files actions (M9, ADR-070). Every service authorizes
 * against the folder rights and audits; these only pick the service.
 */
const FILES = {
  revalidate: [
    "/[locale]/files/my",
    "/[locale]/files/shared",
    "/[locale]/files/bin",
    "/[locale]/files/links",
  ],
} as const;

export async function createFolderAction(raw: unknown) {
  return runAction(raw, createFolderSchema, async (ctx, i) => createFolder(getDb(), ctx, i), {
    ...FILES,
    name: "files.folder.create",
  });
}

export async function renameFolderAction(raw: unknown) {
  return runAction(
    raw,
    renameFolderSchema,
    async (ctx, i) => {
      await renameFolder(getDb(), ctx, i);
      return null;
    },
    { ...FILES, name: "files.folder.rename" },
  );
}

export async function deleteFolderAction(raw: unknown) {
  return runAction(
    raw,
    deleteFolderSchema,
    async (ctx, i) => {
      await deleteFolder(getDb(), ctx, i);
      return null;
    },
    { ...FILES, name: "files.folder.delete" },
  );
}

export async function addFilesAction(raw: unknown) {
  return runAction(raw, addFilesSchema, async (ctx, i) => addFiles(getDb(), ctx, i), {
    ...FILES,
    name: "files.entry.add",
  });
}

export async function deleteEntryAction(raw: unknown) {
  return runAction(
    raw,
    entrySchema,
    async (ctx, i) => {
      await deleteEntry(getDb(), ctx, i);
      return null;
    },
    { ...FILES, name: "files.entry.delete" },
  );
}

export async function restoreFolderAction(raw: unknown) {
  return runAction(raw, restoreFolderSchema, async (ctx, i) => restoreFolder(getDb(), ctx, i), {
    ...FILES,
    name: "files.folder.restore",
  });
}

export async function restoreEntryAction(raw: unknown) {
  return runAction(raw, restoreEntrySchema, async (ctx, i) => restoreEntry(getDb(), ctx, i), {
    ...FILES,
    name: "files.entry.restore",
  });
}

export async function setRightAction(raw: unknown) {
  return runAction(
    raw,
    setRightSchema,
    async (ctx, i) => {
      await setRight(getDb(), ctx, i);
      return null;
    },
    { ...FILES, name: "files.right.set" },
  );
}

export async function removeRightAction(raw: unknown) {
  return runAction(
    raw,
    removeRightSchema,
    async (ctx, i) => {
      await removeRight(getDb(), ctx, i);
      return null;
    },
    { ...FILES, name: "files.right.remove" },
  );
}

/** A link for someone outside the company. Not idempotent: its answer holds the address, which is never stored. */
export async function createLinkAction(raw: unknown) {
  return runAction(raw, createLinkSchema, async (ctx, i) => createLink(getDb(), ctx, i), {
    ...FILES,
    name: "files.link.create",
  });
}

export async function closeLinkAction(raw: unknown) {
  return runAction(
    raw,
    closeLinkSchema,
    async (ctx, i) => {
      await closeLink(getDb(), ctx, i);
      return null;
    },
    { ...FILES, name: "files.link.close" },
  );
}

/** One level of the folder tree, when its arrow is pressed. */
export async function loadFoldersAction(raw: unknown) {
  return runAction(raw, placeSchema, async (ctx, i) => listSubfolders(getDb(), ctx, i), {
    name: "files.listSubfolders",
  });
}
