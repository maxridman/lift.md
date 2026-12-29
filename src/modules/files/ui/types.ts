import type { ActionResult } from "@/platform/action";

import type { Level, Space } from "../engine/access";

export type FilesAction<T = unknown> = (values: unknown) => Promise<ActionResult<T>>;

/** `FolderView` or a search as the screens take it (dates as ISO strings). */
export interface FilesScreenView {
  space: Space;
  /** Whose My Files these are, when not the viewer's own (files.private.read_all). */
  owner: { id: string; name: string | null } | null;
  folder: { id: string; name: string; isTop: boolean } | null;
  path: { id: string; name: string }[];
  level: Level;
  folders: {
    id: string;
    name: string;
    createdAt: string;
    level: Level | null;
    /** On a search result: the space it is in. */
    space?: Space;
  }[];
  entries: {
    id: string;
    createdAt: string;
    /** Null while the upload is being checked. */
    file: { name: string; mimeType: string; sizeBytes: number } | null;
    /** On a search result: where the file is. */
    place?: { space: Space; folder: { id: string; name: string } | null };
  }[];
  /** Set when the lists are search results, not a folder. */
  search: { query: string; more: boolean } | null;
}

/** `BinView` as the bin takes it (dates as ISO strings, the person by name). */
export interface BinScreenView {
  items: {
    kind: "folder" | "file";
    id: string;
    space: Space;
    /** Null for a file that can't be served. */
    name: string | null;
    mimeType: string | null;
    from: string | null;
    deletedAt: string;
    /** Null when their name isn't known to the viewer. */
    deletedBy: string | null;
    daysLeft: number;
    needsFolder: boolean;
  }[];
  more: boolean;
  /** Shared top folders the viewer may put something into, for items that need one. */
  folders: { id: string; name: string }[];
}

/** `listLinks` as My Links takes it (dates as ISO strings, a colleague by name). */
export interface LinksScreenView {
  items: {
    id: string;
    kind: "folder" | "file";
    /** Null when the link can't open what it was made for. */
    name: string | null;
    mimeType: string | null;
    recipient: string;
    /** Who made it, when not the viewer. */
    author: string | null;
    expiresAt: string;
    state: "active" | "expired" | "closed" | "locked" | "stopped";
    downloads: number;
    lastDownload: string | null;
  }[];
  more: boolean;
}

/** What is open beside the tree: a place of files or a search, or a page of its own. */
export type TreeView = FilesScreenView | "links" | "bin";

/** A place whose folders the tree can open. */
export interface TreePlace {
  space: Space;
  folderId: string | null;
  ownerId: string | null;
}

export interface TreeFolder {
  id: string;
  name: string;
  hasFolders: boolean;
}

export type LoadFolders = (place: TreePlace) => Promise<ActionResult<TreeFolder[]>>;

/** What the server already knows of the folder tree: the sections, and the levels down to the open folder. */
export interface FilesTreeData {
  /** Null: the viewer has no such section. */
  own: TreeFolder[] | null;
  shared: TreeFolder[] | null;
  /** People whose My Files hold something, for the Global Admin. */
  owners: { id: string; name: string | null }[] | null;
  /** Whether the viewer has a bin: anyone who can delete something. */
  bin: boolean;
  /** Whether the viewer has My Links: anyone who may make links or manages all shared folders. */
  links: boolean;
  /** Folders directly in a place, by `placeKey`. */
  levels: Record<string, TreeFolder[]>;
}

/** One key per place, shared by the server's levels and the tree. */
export const placeKey = (p: TreePlace): string =>
  p.folderId
    ? `folder:${p.folderId}`
    : p.space === "shared"
      ? "shared"
      : p.ownerId
        ? `owner:${p.ownerId}`
        : "own";
