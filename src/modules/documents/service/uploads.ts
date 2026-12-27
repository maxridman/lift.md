import { createHash } from "node:crypto";

import { fileTypeFromBuffer } from "file-type";
import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import {
  type ActorContext,
  actingUser,
  authorize,
  type PermissionCode,
  systemActor,
} from "@/platform/actor";
import type { Db, DbExecutor } from "@/platform/db/transaction";
import { newId } from "@/platform/ids";
import { emit, markProcessed } from "@/platform/outbox";
import { Conflict, DomainError, Forbidden, NotFound } from "@/platform/problem";

import {
  countPendingBy,
  finishVerification,
  insertFile,
  lockPendingFile,
  lockStalePending,
  requestVerification,
  selectAttachable,
  selectFile,
  selectVerifiedIn,
  selectVerifiedByName,
  selectVerifiedMany,
  transferOwner,
} from "../db/files";
import type { ObjectStorage } from "../ports";
import { safeOriginalName } from "./files";
import { queueScan } from "./scan";

/**
 * Direct uploads (ADR-022, docs/SECURITY.md section 7). The browser sends
 * the bytes straight to the storage with a presigned PUT, so a 200 MB video
 * never passes through the app:
 *
 * 1. `beginUpload`: the owning module's permission, the type from the name's
 *    extension (allowlist), the size limit for that type, and the SHA-256
 *    the browser computed. A pending row, and a PUT URL with the type and the
 *    exact length signed (the storage refuses any other body).
 * 2. `completeUpload`: the uploader says the PUT finished; the verifier is
 *    queued through the outbox, once per file.
 * 3. `verifyUpload` (worker): copies the object from its `incoming/` key to
 *    its final key, which no presigned URL can write (so the bytes can't be
 *    swapped after the check), then the size, SHA-256 and magic bytes must
 *    match, or the file is rejected and its objects deleted. Only then is it
 *    `verified`, and its malware scan is queued (`not_scanned` until
 *    `documents.scan-file` says `clean`, ADR-023 and ADR-063).
 * 5. `sweepStaleUploads` (worker): pending files older than an hour are
 *    rejected and their bytes deleted.
 * 4. `fileDownloadUrl`: a verified and scanned (`clean`, or legacy
 *    `skipped`) file only, with the owning module's read permission; a
 *    short-lived presigned GET.
 */
export type UploadType =
  | "jpg"
  | "png"
  | "webp"
  | "heic"
  | "pdf"
  | "mp4"
  | "mov"
  | "m4a"
  | "webm"
  | "xlsx"
  | "docx"
  | "pptx";

const MB = 1024 * 1024;

export const TYPES: Record<
  UploadType,
  { mime: string; extensions: readonly string[]; sniffed: readonly string[]; maxBytes: number }
> = {
  jpg: {
    mime: "image/jpeg",
    extensions: ["jpg", "jpeg"],
    sniffed: ["image/jpeg"],
    maxBytes: 20 * MB,
  },
  png: { mime: "image/png", extensions: ["png"], sniffed: ["image/png"], maxBytes: 20 * MB },
  webp: { mime: "image/webp", extensions: ["webp"], sniffed: ["image/webp"], maxBytes: 20 * MB },
  heic: {
    mime: "image/heic",
    extensions: ["heic", "heif"],
    sniffed: ["image/heic", "image/heif", "image/heic-sequence", "image/heif-sequence"],
    maxBytes: 20 * MB,
  },
  pdf: {
    mime: "application/pdf",
    extensions: ["pdf"],
    sniffed: ["application/pdf"],
    maxBytes: 20 * MB,
  },
  mp4: {
    mime: "video/mp4",
    extensions: ["mp4", "m4v"],
    sniffed: ["video/mp4", "video/x-m4v"],
    maxBytes: 200 * MB,
  },
  mov: {
    mime: "video/quicktime",
    extensions: ["mov"],
    sniffed: ["video/quicktime"],
    maxBytes: 200 * MB,
  },
  // Voice notes recorded in the browser (2026-12-14): Safari and iPhone record MP4 audio, which
  // file-type names by the container's brand; Chrome on Android records WebM (named video/webm).
  m4a: {
    mime: "audio/mp4",
    extensions: ["m4a"],
    sniffed: ["audio/mp4", "audio/x-m4a", "video/mp4"],
    maxBytes: 20 * MB,
  },
  webm: {
    mime: "audio/webm",
    extensions: ["webm"],
    sniffed: ["audio/webm", "video/webm"],
    maxBytes: 20 * MB,
  },
  // The state register file (companydir, ADR-062): a workbook is a zip, and file-type names
  // it from the first entries only when they come first; the importer checks the zip itself.
  xlsx: {
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extensions: ["xlsx"],
    sniffed: [
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/zip",
    ],
    maxBytes: 200 * MB,
  },
  // Word and PowerPoint for Files (M9, ADR-070); zip containers like xlsx.
  docx: {
    mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extensions: ["docx"],
    sniffed: [
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/zip",
    ],
    maxBytes: 100 * MB,
  },
  pptx: {
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extensions: ["pptx"],
    sniffed: [
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/zip",
    ],
    maxBytes: 100 * MB,
  },
};

/** Size limit of each type, for the uploader's hints (ADR-018). */
export const UPLOAD_LIMITS: Readonly<Record<UploadType, number>> = Object.fromEntries(
  Object.entries(TYPES).map(([type, spec]) => [type, spec.maxBytes]),
) as Record<UploadType, number>;

/** The rules of one kind of upload, owned by the module the files belong to. */
export interface UploadPolicy {
  ownerModule: string;
  /** Needed to upload and to attach these files. */
  permission: PermissionCode;
  allowedTypes: readonly UploadType[];
  /** Leaves the file's name out of the audit log (personal mail). */
  privateName?: boolean;
}

/** Each module's permission to read its own files, for downloads (src/composition). */
/** Which permission reads each module's files; any one of a list is enough. */
export type FileAccess = Readonly<Record<string, PermissionCode | readonly PermissionCode[]>>;

export const FILE_UPLOADED = "documents.file.uploaded.v1";
export const VERIFY_SUBSCRIBER = "documents.upload.verify";

const PUT_EXPIRY_SECONDS = 15 * 60;
/** Files a user may have waiting at once (begun and not yet checked). */
const MAX_PENDING_PER_USER = 30;
const INCOMING = "incoming/";
const GET_EXPIRY_SECONDS = 10 * 60;
/** file-type reads at most this many bytes from the start. */
const SNIFF_BYTES = 4100;

type RefusalCode = "upload_too_large" | "upload_type_not_allowed" | "upload_too_many_pending";
const STATUS: Record<RefusalCode, number> = {
  upload_too_large: 413,
  upload_type_not_allowed: 415,
  upload_too_many_pending: 429,
};

class UploadRefused extends DomainError {
  constructor(code: RefusalCode) {
    super({ code, status: STATUS[code] });
  }
}

export const beginUploadSchema = z.object({
  originalName: z.string().trim().min(1).max(255),
  sizeBytes: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  sha256: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .transform((value) => value.toLowerCase()),
});

export const fileIdSchema = z.object({ fileId: z.uuid() });

export function typeOfName(name: string, allowed: readonly UploadType[]): UploadType | undefined {
  const extension = /\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase();
  if (!extension) return undefined;
  return allowed.find((type) => TYPES[type].extensions.includes(extension));
}

export const ownerModuleSchema = z.string().regex(/^[a-z]{2,32}$/);

export interface BegunUpload {
  fileId: string;
  uploadUrl: string;
  /** Send exactly these headers with the PUT: the type is part of the signature. */
  headers: { "Content-Type": string };
  expiresAt: string;
}

export async function beginUpload(
  db: Db,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: z.input<typeof beginUploadSchema>,
  policy: UploadPolicy,
  deps: { now?: () => Date } = {},
): Promise<BegunUpload> {
  authorize(ctx, policy.permission);
  if (ctx.kind !== "user") throw new Forbidden(policy.permission);
  const data = beginUploadSchema.parse(input);
  const owner = ownerModuleSchema.parse(policy.ownerModule);
  const originalName = safeOriginalName(data.originalName);
  const type = typeOfName(originalName, policy.allowedTypes);
  if (!type) throw new UploadRefused("upload_type_not_allowed");
  const spec = TYPES[type];
  if (data.sizeBytes > spec.maxBytes) throw new UploadRefused("upload_too_large");

  if ((await countPendingBy(db, ctx.userId)) >= MAX_PENDING_PER_USER) {
    throw new UploadRefused("upload_too_many_pending");
  }

  const now = (deps.now ?? (() => new Date()))();
  const id = newId(now);
  // The browser writes only under incoming/; the verifier copies to the final key.
  const objectKey = `${INCOMING}${owner}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${id}`;
  // Sign first: a storage outage leaves no row behind.
  const uploadUrl = await storage.presignPut(objectKey, {
    contentType: spec.mime,
    contentLength: data.sizeBytes,
    expiresInSeconds: PUT_EXPIRY_SECONDS,
  });
  await db.transaction(async (tx) => {
    await insertFile(tx, {
      id,
      bucket: storage.bucket,
      objectKey,
      originalName,
      mimeType: spec.mime,
      sizeBytes: data.sizeBytes,
      // What the browser says it will send; the verifier checks the stored bytes against it.
      sha256: data.sha256,
      ownerModule: owner,
      uploadStatus: "pending",
      uploadedBy: ctx.userId,
      createdAt: now,
    });
    await recordAudit(tx, ctx, {
      action: "documents.file.upload",
      entityType: "file",
      entityId: id,
      after: {
        ownerModule: owner,
        ...(policy.privateName ? {} : { originalName }),
        mimeType: spec.mime,
        sizeBytes: data.sizeBytes,
      },
    });
  });
  return {
    fileId: id,
    uploadUrl,
    headers: { "Content-Type": spec.mime },
    expiresAt: new Date(now.getTime() + PUT_EXPIRY_SECONDS * 1000).toISOString(),
  };
}

export interface UploadState {
  fileId: string;
  status: "pending" | "verified" | "rejected";
  originalName: string;
  mimeType: string;
  sizeBytes: number;
}

/** The uploader's own file of this kind, or NotFound (never another user's or module's). */
async function ownUpload(db: DbExecutor, ctx: ActorContext, fileId: string, owner: string) {
  const row = await selectFile(db, fileId);
  if (!row || ctx.kind !== "user" || row.uploadedBy !== ctx.userId || row.ownerModule !== owner) {
    throw new NotFound();
  }
  return row;
}

/** To the uploader a file is verified once it is servable: checked and scanned (ADR-063). */
export function statusOf(row: { uploadStatus: string; scanStatus: string }): UploadState["status"] {
  if (row.uploadStatus !== "verified") return row.uploadStatus as UploadState["status"];
  if (row.scanStatus === "infected") return "rejected";
  return row.scanStatus === "not_scanned" ? "pending" : "verified";
}

const stateOf = (row: NonNullable<Awaited<ReturnType<typeof selectFile>>>): UploadState => ({
  fileId: row.id,
  status: statusOf(row),
  originalName: row.originalName,
  mimeType: row.mimeType,
  sizeBytes: row.sizeBytes,
});

/**
 * The browser finished its PUT: queue the verifier, once. Calling it again
 * just reports the status.
 */
export async function completeUpload(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof fileIdSchema>,
  policy: UploadPolicy,
  deps: { now?: () => Date } = {},
): Promise<UploadState> {
  authorize(ctx, policy.permission);
  const { fileId } = fileIdSchema.parse(input);
  const owner = ownerModuleSchema.parse(policy.ownerModule);
  return db.transaction(async (tx) => {
    const row = await ownUpload(tx, ctx, fileId, owner);
    // Queued once: a repeated call can't make the worker read the file again.
    if (await requestVerification(tx, fileId, (deps.now ?? (() => new Date()))())) {
      await emit(tx, ctx, {
        type: FILE_UPLOADED,
        aggregateType: "file",
        aggregateId: fileId,
        payload: { fileId },
      });
    }
    return stateOf(row);
  });
}

/** The status of the uploader's own file (the uploader polls it while the worker checks). */
export async function getUpload(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof fileIdSchema>,
  policy: UploadPolicy,
): Promise<UploadState> {
  authorize(ctx, policy.permission);
  const { fileId } = fileIdSchema.parse(input);
  return stateOf(await ownUpload(db, ctx, fileId, ownerModuleSchema.parse(policy.ownerModule)));
}

export type VerifyOutcome = "verified" | "rejected" | "duplicate" | "skipped";
type RejectReason = "missing" | "size_mismatch" | "type_mismatch" | "hash_mismatch";

/** Reads the object once: SHA-256 of everything, the first bytes for the type. */
async function inspect(storage: ObjectStorage, key: string, maxBytes: number) {
  const hash = createHash("sha256");
  const head = new Uint8Array(SNIFF_BYTES);
  let headLength = 0;
  let total = 0;
  for await (const chunk of await storage.getStream(key)) {
    total += chunk.byteLength;
    if (total > maxBytes) return { tooLong: true as const };
    hash.update(chunk);
    if (headLength < SNIFF_BYTES) {
      const take = chunk.subarray(0, SNIFF_BYTES - headLength);
      head.set(take, headLength);
      headLength += take.byteLength;
    }
  }
  const sniffed = await fileTypeFromBuffer(head.subarray(0, headLength));
  return { tooLong: false as const, total, sha256: hash.digest("hex"), mime: sniffed?.mime };
}

/** The final key of an upload: its incoming key without the prefix. */
export const finalKey = (objectKey: string) =>
  objectKey.startsWith(INCOMING) ? objectKey.slice(INCOMING.length) : objectKey;

/**
 * Worker handler for `documents.file.uploaded.v1` (the upload was authorized
 * when it began). Storage errors are thrown for pg-boss to retry, and so is a
 * missing object until the last attempt (the storage may lag); a file that
 * fails a check is rejected and its objects deleted.
 */
export async function verifyUpload(
  db: Db,
  storage: ObjectStorage,
  job: { fileId: string; eventId: string; lastAttempt?: boolean },
): Promise<VerifyOutcome> {
  const row = await selectFile(db, job.fileId);
  if (!row || row.uploadStatus !== "pending") {
    await db.transaction((tx) => markProcessed(tx, VERIFY_SUBSCRIBER, job.eventId));
    return "skipped";
  }
  const spec = Object.values(TYPES).find((t) => t.mime === row.mimeType);
  const target = finalKey(row.objectKey);
  let reason: RejectReason | null = null;
  let actual: { sizeBytes?: number; sha256?: string; sniffed?: string } = {};
  const uploaded = await storage.head(row.objectKey);
  if (!uploaded) {
    if (job.lastAttempt === false) throw new Error("uploaded object not found yet");
    reason = "missing";
  } else if (uploaded.sizeBytes !== row.sizeBytes) {
    reason = "size_mismatch";
    actual = { sizeBytes: uploaded.sizeBytes };
  } else {
    // Check the copy: no presigned URL can write it, so what is checked is what is served.
    await storage.copy(row.objectKey, target);
    const seen = await inspect(storage, target, row.sizeBytes);
    if (seen.tooLong || seen.total !== row.sizeBytes) reason = "size_mismatch";
    else if (!spec || !seen.mime || !spec.sniffed.includes(seen.mime)) {
      reason = "type_mismatch";
      actual = { sniffed: seen.mime ?? "unknown" };
    } else if (seen.sha256 !== row.sha256) {
      reason = "hash_mismatch";
      actual = { sha256: seen.sha256 };
    }
  }

  const actor = systemActor("worker:documents.verify", [], {
    requestId: job.eventId,
    ...(row.uploadedBy ? { onBehalfOf: row.uploadedBy } : {}),
  });
  const outcome = await db.transaction(async (tx): Promise<VerifyOutcome> => {
    if (!(await markProcessed(tx, VERIFY_SUBSCRIBER, job.eventId))) return "duplicate";
    if (!(await lockPendingFile(tx, job.fileId))) return "skipped";
    await finishVerification(
      tx,
      job.fileId,
      reason ? { status: "rejected" } : { status: "verified", objectKey: target },
    );
    await recordAudit(tx, actor, {
      action: reason ? "documents.file.reject" : "documents.file.verify",
      entityType: "file",
      entityId: job.fileId,
      after: reason ? { reason, ...actual } : { sha256: row.sha256, sizeBytes: row.sizeBytes },
    });
    if (!reason) await queueScan(tx, actor, job.fileId);
    return reason ? "rejected" : "verified";
  });
  // Best effort: a rejected file is never served, and the sweeper retries nothing here.
  const remove = (key: string) => storage.delete(key).catch(() => undefined);
  if (uploaded) await remove(row.objectKey);
  // The copy of a rejected file is not kept, also when the sweep rejected it meanwhile
  // (never when a concurrent run of the same job verified it).
  if (uploaded && outcome !== "verified") {
    const now =
      outcome === "rejected" ? "rejected" : (await selectFile(db, job.fileId))?.uploadStatus;
    if (now === "rejected") await remove(target);
  }
  return outcome;
}

/**
 * Worker sweep: pending files begun more than an hour ago (the PUT URL lasts
 * 15 minutes, a check a few) are rejected and their bytes deleted, so an
 * abandoned upload keeps no object and no slot of the uploader's limit.
 */
export async function sweepStaleUploads(
  db: Db,
  storage: ObjectStorage,
  options: { now?: Date; limit?: number } = {},
): Promise<number> {
  const now = options.now ?? new Date();
  const actor = systemActor("worker:documents.sweep", [], { requestId: newId() });
  const swept = await db.transaction(async (tx) => {
    const rows = await lockStalePending(
      tx,
      new Date(now.getTime() - 60 * 60 * 1000),
      options.limit ?? 100,
    );
    for (const row of rows) {
      await finishVerification(tx, row.id, { status: "rejected" });
      await recordAudit(tx, actor, {
        action: "documents.file.reject",
        entityType: "file",
        entityId: row.id,
        after: { reason: "abandoned" },
      });
    }
    return rows;
  });
  for (const row of swept) {
    await storage.delete(row.objectKey).catch(() => undefined);
    await storage.delete(finalKey(row.objectKey)).catch(() => undefined);
  }
  return swept.length;
}

/**
 * A short-lived URL for a verified file, if the actor holds the read
 * permission of the module that owns it; NotFound otherwise, so a file of a
 * module the actor can't read looks like no file at all.
 */
export async function fileDownloadUrl(
  db: DbExecutor,
  ctx: ActorContext,
  storage: ObjectStorage,
  input: z.input<typeof fileIdSchema>,
  access: FileAccess,
  options: {
    preview?: boolean;
    /** Never opens in place. */
    download?: boolean;
    /** Refuses a file the malware scan has not passed (a skipped one too). */
    requireClean?: boolean;
    expiresInSeconds?: number;
  } = {},
): Promise<{ url: string; mimeType: string; originalName: string }> {
  const readable = Object.entries(access)
    .filter(([, permission]) =>
      (typeof permission === "string" ? [permission] : permission).some((p) =>
        ctx.permissions.has(p),
      ),
    )
    .map(([module]) => module);
  if (readable.length === 0) throw new Forbidden();
  const { fileId } = fileIdSchema.parse(input);
  const row = await selectVerifiedIn(db, fileId, readable);
  if (!row || (options.requireClean && row.scanStatus !== "clean")) throw new NotFound();
  // Media always plays in place; a PDF opens in place only when asked (the CRM's preview).
  const inline =
    !options.download &&
    (/^(image|video|audio)\//.test(row.mimeType) ||
      (options.preview === true && row.mimeType === "application/pdf"));
  const url = await storage.presignGet(row.objectKey, {
    expiresInSeconds: options.expiresInSeconds ?? GET_EXPIRY_SECONDS,
    contentType: row.mimeType,
    contentDisposition: contentDisposition(inline ? "inline" : "attachment", row.originalName),
  });
  return { url, mimeType: row.mimeType, originalName: row.originalName };
}

/** RFC 6266: an ASCII fallback plus the UTF-8 original. */
export function contentDisposition(kind: "inline" | "attachment", name: string): string {
  const ascii =
    name
      .normalize("NFD")
      .replace(/[^\x20-\x7e]/g, "")
      .replace(/["\\]/g, "") || "file";
  // RFC 8187 attr-chars: encodeURIComponent leaves ' ( ) * as they are.
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * Checks that files can be attached to a record of the owning module: this
 * user uploaded them for that module and they were not rejected (they may
 * still be pending: the verifier decides later, and only verified files are
 * ever served). Call it inside the owning module's transaction.
 */
export async function assertAttachable(
  tx: DbExecutor,
  ctx: ActorContext,
  input: { fileIds: readonly string[] },
  policy: UploadPolicy,
): Promise<void> {
  authorize(ctx, policy.permission);
  const ids = z.array(z.uuid()).max(50).parse(input.fileIds);
  if (ids.length === 0) return;
  if (ctx.kind !== "user") throw new Forbidden(policy.permission);
  const found = await selectAttachable(tx, [...new Set(ids)], policy.ownerModule, ctx.userId);
  if (found.length !== new Set(ids).size) throw new NotFound();
}

export interface FileSummary {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}

/**
 * Names, types and sizes of a module's verified files, for its own lists
 * (a pending or rejected file is left out). The caller passes its module's
 * read permission.
 */
export async function describeFiles(
  db: DbExecutor,
  ctx: ActorContext,
  input: { fileIds: readonly string[] },
  owner: { ownerModule: string; permission: PermissionCode },
): Promise<FileSummary[]> {
  authorize(ctx, owner.permission);
  const ids = z.array(z.uuid()).max(500).parse(input.fileIds);
  const rows = await selectVerifiedMany(
    db,
    [...new Set(ids)],
    ownerModuleSchema.parse(owner.ownerModule),
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.originalName,
    mimeType: r.mimeType,
    sizeBytes: r.sizeBytes,
  }));
}

const searchFilesSchema = z.object({
  /** The files the caller may read (the owning module decides). */
  fileIds: z.array(z.uuid()),
  query: z.string().trim().min(1).max(100),
  limit: z.number().int().min(1).max(200),
});

/**
 * Which of these files have `query` in their name, by name; only verified,
 * servable ones of the owning module. The caller has already narrowed the ids
 * to what the person may read.
 */
export async function searchFileNames(
  db: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof searchFilesSchema>,
  owner: { ownerModule: string; permission: PermissionCode },
): Promise<FileSummary[]> {
  authorize(ctx, owner.permission);
  const { fileIds, query, limit } = searchFilesSchema.parse(input);
  return selectVerifiedByName(db, {
    ids: fileIds,
    ownerModule: ownerModuleSchema.parse(owner.ownerModule),
    query,
    limit,
  });
}

/** The hand-overs between modules that `transferFiles` allows (from -> to). */
const TRANSFERS: Readonly<Record<string, readonly string[]>> = {
  telegram: ["servicing", "projects"],
  // An approved part's photos go with its purchase request (CRM revision 1, remark 2).
  servicing: ["procurement"],
};

export const transferFilesSchema = z.object({
  fileIds: z.array(z.uuid()).max(50),
  from: ownerModuleSchema,
  to: ownerModuleSchema,
});

/**
 * Hands a module's files to another module (M5: a confirmed Telegram
 * report's photos go to the lift's or project's history, ADR-063), inside
 * the caller's transaction. Only verified, servable files still owned by
 * `from` move; the ids moved are returned, so a second call moves nothing.
 * Readers then need the new module's read permission. `permission` is the
 * caller's right over the files in `from`. Audited.
 */
export async function transferFiles(
  tx: DbExecutor,
  ctx: ActorContext,
  input: z.input<typeof transferFilesSchema>,
  permission: PermissionCode,
): Promise<string[]> {
  authorize(ctx, permission);
  const data = transferFilesSchema.parse(input);
  // Only the hand-overs documents knows about, and only for a person's decision.
  if (!TRANSFERS[data.from]?.includes(data.to)) throw new Conflict("transfer_not_allowed");
  actingUser(ctx, permission);
  const moved = await transferOwner(tx, [...new Set(data.fileIds)], data.from, data.to);
  for (const fileId of moved) {
    await recordAudit(tx, ctx, {
      action: "documents.file.transfer",
      entityType: "file",
      entityId: fileId,
      before: { ownerModule: data.from },
      after: { ownerModule: data.to },
    });
  }
  return moved;
}
