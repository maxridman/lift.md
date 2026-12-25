import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { Forbidden, NotFound } from "@/platform/problem";

import { insertFile, selectFile, selectVerifiedFile, setUploadStatus } from "../db/files";
import type { ObjectStorage } from "../ports";
import { FileRefused, persistFile, type StoredFile } from "./files";
import {
  ownerModuleSchema,
  statusOf,
  typeOfName,
  TYPES,
  type UploadPolicy,
  type UploadType,
} from "./uploads";

/**
 * Files other people sent us (email attachments, ADR-065). Unlike an upload,
 * the sender chose the type, so any type is kept except programs; the bytes
 * decide what it is, and what they don't identify is served as a plain
 * download. Every received file is scanned before it is served.
 */
const PROGRAMS: ReadonlySet<string> = new Set([
  "application/x-msdownload",
  "application/x-elf",
  "application/x-mach-binary",
  "application/x-apple-diskimage",
  "application/x.ms.shortcut",
  "application/x.apple.alias",
  "application/java-archive",
  "application/java-vm",
  "application/vnd.android.package-archive",
  "application/wasm",
]);
const UNKNOWN = "application/octet-stream";
const ALL_TYPES = Object.keys(TYPES) as UploadType[];

async function mimeOf(name: string, bytes: Uint8Array): Promise<string> {
  const sniffed = (await fileTypeFromBuffer(bytes))?.mime;
  if (!sniffed) return UNKNOWN;
  // Office files are zips: the name says which, when the bytes agree it can be one.
  const named = typeOfName(name, ALL_TYPES);
  return named && TYPES[named].sniffed.includes(sniffed) ? TYPES[named].mime : sniffed;
}

export async function storeReceivedFile(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: {
    ownerModule: string;
    permission: PermissionCode;
    originalName: string;
    bytes: Uint8Array;
    maxBytes: number;
  },
): Promise<StoredFile> {
  authorize(ctx, input.permission);
  const owner = ownerModuleSchema.parse(input.ownerModule);
  if (input.bytes.byteLength === 0) throw new FileRefused("file_empty");
  if (input.bytes.byteLength > input.maxBytes) throw new FileRefused("file_too_large");
  const mimeType = await mimeOf(input.originalName, input.bytes);
  if (PROGRAMS.has(mimeType)) throw new FileRefused("file_type_not_allowed");
  return persistFile(db, ctx, storage, {
    owner,
    originalName: input.originalName,
    bytes: input.bytes,
    mimeType,
    privateName: true,
  });
}

/** ready: may be served; pending: still being checked or scanned; rejected: never. */
export type FileState = "ready" | "pending" | "rejected";

/** The state of a module's own file (the caller checked who may see the record it hangs on). */
export async function fileState(
  db: DbExecutor,
  ctx: ActorContext,
  input: { fileId: string },
  owner: { ownerModule: string; permission: PermissionCode },
): Promise<FileState> {
  authorize(ctx, owner.permission);
  const row = await selectFile(db, z.uuid().parse(input.fileId));
  if (!row || row.ownerModule !== owner.ownerModule) return "rejected";
  const status = statusOf(row);
  return status === "verified" ? "ready" : status;
}

/**
 * Copies a servable file of one module into another as the user's own new
 * file ("Save to Files"): the target's policy decides the types it takes.
 * The copy keeps the source's scan result; its bytes are the same.
 */
export async function copyFile(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: { fileId: string },
  from: { ownerModule: string; permission: PermissionCode },
  to: UploadPolicy,
): Promise<{ fileId: string }> {
  authorize(ctx, from.permission);
  authorize(ctx, to.permission);
  if (ctx.kind !== "user") throw new Forbidden(to.permission);
  const source = await selectVerifiedFile(db, z.uuid().parse(input.fileId), from.ownerModule, {
    servable: true,
  });
  if (!source) throw new NotFound();
  const type = to.allowedTypes.find((t) => TYPES[t].mime === source.mimeType);
  if (!type) throw new FileRefused("file_type_not_kept");
  const now = new Date();
  const id = newId(now);
  const owner = ownerModuleSchema.parse(to.ownerModule);
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const objectKey = `${owner}/${now.getUTCFullYear()}/${month}/${id}`;
  await insertFile(db, {
    id,
    bucket: storage.bucket,
    objectKey,
    originalName: source.originalName,
    mimeType: source.mimeType,
    sizeBytes: source.sizeBytes,
    sha256: source.sha256,
    ownerModule: owner,
    uploadStatus: "pending",
    scanStatus: source.scanStatus,
    uploadedBy: ctx.userId,
    createdAt: now,
  });
  try {
    await storage.copy(source.objectKey, objectKey);
  } catch (error) {
    await setUploadStatus(db, id, "rejected");
    throw error;
  }
  await db.transaction(async (tx) => {
    await setUploadStatus(tx, id, "verified");
    await recordAudit(tx, ctx, {
      action: "documents.file.copy",
      entityType: "file",
      entityId: id,
      after: { from: from.ownerModule, ownerModule: owner, sizeBytes: source.sizeBytes },
    });
  });
  return { fileId: id };
}
