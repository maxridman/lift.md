import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { DomainError, NotFound } from "@/platform/problem";
import { checkZipArchive, WORKBOOK_ZIP_LIMITS } from "@/platform/spreadsheet";

import { insertFile, selectVerifiedFile, setUploadStatus } from "../db/files";
import type { ObjectStorage } from "../ports";
import { queueScan } from "./scan";

/**
 * Stored files (docs/SECURITY.md section 7, file handling). The owning module
 * names the permission and the allowed types; documents checks them, sniffs
 * the type from the bytes (never the name or the client's header), hashes the
 * content and writes the object under '{module}/{yyyy}/{mm}/{uuid}'. The row
 * is written as pending first, so a failed write leaves a rejected row and no
 * verified file without its object.
 */
const MIME: Record<AllowedType, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
  jpg: "image/jpeg",
  png: "image/png",
  // Bank statement exports (M3); the bytes must start with an XML declaration.
  xml: "application/xml",
  // Telegram media (M5 phase 5): photos, videos, voice notes and audio.
  webp: "image/webp",
  heic: "image/heic",
  mp4: "video/mp4",
  mov: "video/quicktime",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
};
/** What file-type may answer for each type (a voice note is Opus in Ogg). */
const SNIFFED: Record<AllowedType, readonly string[]> = {
  xlsx: [MIME.xlsx],
  pdf: [MIME.pdf],
  jpg: [MIME.jpg],
  png: [MIME.png],
  xml: [MIME.xml],
  webp: [MIME.webp],
  heic: ["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"],
  mp4: ["video/mp4", "video/x-m4v"],
  mov: ["video/quicktime"],
  ogg: ["audio/ogg", "audio/ogg; codecs=opus", "audio/opus"],
  mp3: ["audio/mpeg"],
  m4a: ["audio/x-m4a", "audio/mp4"],
};
export type AllowedType =
  "xlsx" | "pdf" | "jpg" | "png" | "xml" | "webp" | "heic" | "mp4" | "mov" | "ogg" | "mp3" | "m4a";

const ownerModule = z.string().regex(/^[a-z]{2,32}$/);

export interface StoreFileInput {
  ownerModule: string;
  /** The owning module's permission for this kind of file. */
  permission: PermissionCode;
  originalName: string;
  bytes: Uint8Array;
  allowedTypes: readonly AllowedType[];
  maxBytes: number;
  /**
   * The platform rendered these bytes itself (statement and offer PDFs): no
   * malware scan before serving. Anything a person or another system sent is
   * scanned first (ADR-063).
   */
  generated?: boolean;
}

export interface StoredFile {
  fileId: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
}

type RefusalCode =
  | "file_empty"
  | "file_too_large"
  | "file_type_not_allowed"
  | "file_archive_unsafe"
  | "file_type_not_kept";
const STATUS: Record<RefusalCode, number> = {
  file_empty: 422,
  file_too_large: 413,
  file_type_not_allowed: 415,
  file_type_not_kept: 415,
  file_archive_unsafe: 422,
};

export class FileRefused extends DomainError {
  constructor(code: RefusalCode) {
    super({ code, status: STATUS[code] });
  }
}

/** Keeps the last path segment, drops control characters, caps the length. */
export function safeOriginalName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (clean || "file").slice(0, 255);
}

export async function storeFile(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: StoreFileInput,
  deps: { now?: () => Date } = {},
): Promise<StoredFile> {
  authorize(ctx, input.permission);
  const owner = ownerModule.parse(input.ownerModule);
  // Only rendered PDFs skip the scan; anything else claiming to be generated is a bug.
  if (input.generated && (input.allowedTypes.length !== 1 || input.allowedTypes[0] !== "pdf")) {
    throw new Error("only rendered PDFs may skip the malware scan");
  }
  const { bytes } = input;
  if (bytes.byteLength === 0) throw new FileRefused("file_empty");
  if (bytes.byteLength > input.maxBytes) throw new FileRefused("file_too_large");
  const sniffed = await fileTypeFromBuffer(bytes);
  const type = sniffed
    ? input.allowedTypes.find((t) => SNIFFED[t].includes(sniffed.mime))
    : undefined;
  if (!type) throw new FileRefused("file_type_not_allowed");
  // An xlsx is a zip: refuse one that would inflate beyond sane sizes (a zip bomb).
  if (type === "xlsx" && !checkZipArchive(bytes, WORKBOOK_ZIP_LIMITS).ok) {
    throw new FileRefused("file_archive_unsafe");
  }

  return persistFile(db, ctx, storage, {
    owner,
    originalName: input.originalName,
    bytes,
    mimeType: MIME[type],
    generated: input.generated,
    now: deps.now?.(),
  });
}

/**
 * Writes checked bytes: the row as pending, the object, then verified with
 * its audit row and scan. The callers above and `storeReceivedFile` have
 * authorized the actor and decided the type.
 */
export async function persistFile(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: {
    owner: string;
    originalName: string;
    bytes: Uint8Array;
    mimeType: string;
    generated?: boolean;
    /** The name came from someone's email: personal data, kept out of the audit log. */
    privateName?: boolean;
    now?: Date;
  },
): Promise<StoredFile> {
  const { owner, bytes } = input;
  const now = input.now ?? new Date();
  const id = newId(now);
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const row = {
    id,
    bucket: storage.bucket,
    objectKey: `${owner}/${yyyy}/${mm}/${id}`,
    originalName: safeOriginalName(input.originalName),
    mimeType: input.mimeType,
    sizeBytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    ownerModule: owner,
    uploadStatus: "pending",
    scanStatus: input.generated ? "skipped" : "not_scanned",
    uploadedBy: ctx.kind === "user" ? ctx.userId : (ctx.onBehalfOf ?? null),
    createdAt: now,
  };
  await insertFile(db, row);
  try {
    await storage.put(row.objectKey, bytes, row.mimeType);
  } catch (error) {
    await setUploadStatus(db, id, "rejected");
    throw error;
  }
  await db.transaction(async (tx) => {
    await setUploadStatus(tx, id, "verified");
    await recordAudit(tx, ctx, {
      action: "documents.file.store",
      entityType: "file",
      entityId: id,
      after: {
        ownerModule: owner,
        ...(input.privateName ? {} : { originalName: row.originalName }),
        mimeType: row.mimeType,
        sizeBytes: row.sizeBytes,
        sha256: row.sha256,
      },
    });
    if (!input.generated) await queueScan(tx, ctx, id);
  });
  return { fileId: id, mimeType: row.mimeType, sizeBytes: row.sizeBytes, sha256: row.sha256 };
}

export interface ReadFileInput {
  fileId: string;
  ownerModule: string;
  permission: PermissionCode;
  maxBytes: number;
  /**
   * The bytes leave the platform (an email attachment): only a scanned file
   * (`clean`, or `skipped`) is returned. Parsing an import needs no scan yet.
   */
  servable?: boolean;
}

/**
 * A verified file of the given module for the platform's own processing
 * (imports, email attachments), or NotFound (never reveals another module's
 * file). A file found infected is never returned; one still waiting for its
 * scan is, because parsing is not serving it to a person.
 */
export async function readStoredFile(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: ReadFileInput,
): Promise<{ bytes: Uint8Array; originalName: string; mimeType: string; sha256: string }> {
  authorize(ctx, input.permission);
  if (!z.uuid().safeParse(input.fileId).success) throw new NotFound();
  const row = await selectVerifiedFile(db, input.fileId, ownerModule.parse(input.ownerModule), {
    servable: input.servable,
  });
  if (!row) throw new NotFound();
  const bytes = await storage.get(row.objectKey, input.maxBytes);
  if (createHash("sha256").update(bytes).digest("hex") !== row.sha256) {
    throw new Error("stored file does not match its hash");
  }
  return { bytes, originalName: row.originalName, mimeType: row.mimeType, sha256: row.sha256 };
}

/**
 * Streams a verified file of the given module to a local path (the worker's
 * temp file), for files too large to hold in memory, such as the 200 MB
 * register upload. The size is capped while reading and the bytes must
 * match the stored SHA-256; the caller deletes the path afterwards.
 */
export async function copyStoredFileTo(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: ReadFileInput & { toPath: string; onBytes?: (bytes: number, sizeBytes: number) => void },
): Promise<{ sha256: string; sizeBytes: number; originalName: string }> {
  authorize(ctx, input.permission);
  if (!z.uuid().safeParse(input.fileId).success) throw new NotFound();
  const row = await selectVerifiedFile(db, input.fileId, ownerModule.parse(input.ownerModule));
  if (!row) throw new NotFound();
  if (row.sizeBytes > input.maxBytes) throw new FileRefused("file_too_large");
  const hash = createHash("sha256");
  let total = 0;
  const check = new Transform({
    transform(chunk: Uint8Array, _encoding, done) {
      total += chunk.byteLength;
      if (total > input.maxBytes) {
        done(new FileRefused("file_too_large"));
        return;
      }
      hash.update(chunk);
      input.onBytes?.(total, row.sizeBytes);
      done(null, chunk);
    },
  });
  await pipeline(
    Readable.from(await storage.getStream(row.objectKey)),
    check,
    createWriteStream(input.toPath, { flags: "wx", mode: 0o600 }),
  );
  if (hash.digest("hex") !== row.sha256) throw new Error("stored file does not match its hash");
  return { sha256: row.sha256, sizeBytes: total, originalName: row.originalName };
}
