import type { ActionResult } from "@/platform/action";

import type { Level, Space } from "../engine/access";

export type FilesAction<T = unknown> = (values: unknown) => Promise<ActionResult<T>>;

/** `FolderView` as the screens take it (dates as ISO strings). */
export interface FilesScreenView {
  space: Space;
  folder: { id: string; name: string; isTop: boolean } | null;
  path: { id: string; name: string }[];
  level: Level;
  folders: { id: string; name: string; createdAt: string; level: Level | null }[];
  entries: {
    id: string;
    createdAt: string;
    /** Null while the upload is being checked. */
    file: { name: string; mimeType: string; sizeBytes: number } | null;
  }[];
}
