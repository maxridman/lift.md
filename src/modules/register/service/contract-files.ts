import { z } from "zod";

import { recordAudit } from "@/modules/audit";
import { assertAttachable, describeFiles, type UploadPolicy } from "@/modules/documents";
import { type ActorContext, authorize, type PermissionCode } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { Conflict, NotFound } from "@/platform/problem";

import {
  clearSignedCopy,
  insertContractFiles,
  selectAttachedFileIds,
  selectContractFileTargets,
  selectLiveContractFile,
  selectLiveContractFiles,
  updateContractFileRow,
} from "../db/contract-files";
import { selectClientContracts, selectContract } from "../db/register";
import { type ContractFilePlanRow, planContractFileUpload } from "../engine/contract-files";
import { actingUserId, type Deps, nowOf } from "./common";

/**
 * Contract files (ADR-101, plan contract-files.plan.md): the signed copy and
 * other documents of a contract. Read with `register.contract.files.read`
 * (office roles); added, marked and removed with `register.contract.files`.
 * Files are owned by `contracts` in the documents module, so a download is
 * checked against the read permission (composition `fileAccess`). Removal
 * is soft and every change is audited on the contract.
 */
export const CONTRACT_FILES_READ: PermissionCode = "register.contract.files.read";
export const CONTRACT_FILES_WRITE: PermissionCode = "register.contract.files";

export const CONTRACT_FILES: UploadPolicy = {
  ownerModule: "contracts",
  permission: CONTRACT_FILES_WRITE,
  allowedTypes: ["pdf", "docx", "jpg", "png"],
};

const READ_OWNER: { ownerModule: string; permission: PermissionCode } = {
  ownerModule: CONTRACT_FILES.ownerModule,
  permission: CONTRACT_FILES_READ,
};

/** At most this many files in one attach (the bulk tab sends one contract at a time). */
const MAX_FILES_PER_ATTACH = 50;
/** At most this many names in one bulk preview. */
const MAX_PREVIEW_NAMES = 2000;
const WRITE_OWNER = {
  ownerModule: CONTRACT_FILES.ownerModule,
  permission: CONTRACT_FILES_WRITE,
};
/** describeFiles takes at most 500 ids per call. */
const DESCRIBE_CHUNK = 500;

/** describeFiles over any number of ids, in chunks (verified files only). */
async function describeAll(
  db: Db,
  ctx: ActorContext,
  fileIds: readonly string[],
  owner: typeof READ_OWNER,
) {
  const out: Awaited<ReturnType<typeof describeFiles>> = [];
  for (let i = 0; i < fileIds.length; i += DESCRIBE_CHUNK) {
    out.push(
      ...(await describeFiles(db, ctx, { fileIds: fileIds.slice(i, i + DESCRIBE_CHUNK) }, owner)),
    );
  }
  return out;
}

export const attachContractFilesSchema = z.object({
  contractId: z.uuid(),
  files: z
    .array(z.object({ fileId: z.uuid(), signedCopy: z.boolean().default(false) }))
    .min(1)
    .max(MAX_FILES_PER_ATTACH)
    .refine((files) => files.filter((f) => f.signedCopy).length <= 1, {
      message: "one_signed_copy",
    })
    .refine((files) => new Set(files.map((f) => f.fileId)).size === files.length, {
      message: "duplicate_file",
    }),
});

export const contractFileRefSchema = z.object({ contractId: z.uuid(), fileId: z.uuid() });
export const setSignedCopySchema = contractFileRefSchema.extend({ signed: z.boolean() });

export async function attachContractFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof attachContractFilesSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONTRACT_FILES_WRITE);
  const data = attachContractFilesSchema.parse(input);
  const by = actingUserId(ctx, CONTRACT_FILES_WRITE);
  const fileIds = data.files.map((f) => f.fileId);
  await db.transaction(async (tx) => {
    const target = await selectContract(tx, data.contractId, true);
    if (!target) throw new NotFound();
    await assertAttachable(tx, ctx, { fileIds }, CONTRACT_FILES);
    // Only checked, servable files: a pending one would clear the orange marker
    // while the card can't list it (describeFiles shows verified files only).
    const ready = await describeAll(tx, ctx, fileIds, WRITE_OWNER);
    if (ready.length !== fileIds.length) throw new Conflict("contract_file_not_ready");
    if ((await selectAttachedFileIds(tx, fileIds)).length > 0) {
      throw new Conflict("contract_file_attached");
    }
    const signed = data.files.find((f) => f.signedCopy);
    const replaced = signed ? await clearSignedCopy(tx, data.contractId) : undefined;
    const at = nowOf(deps);
    await insertContractFiles(
      tx,
      data.files.map((f) => ({
        fileId: f.fileId,
        contractId: data.contractId,
        isSignedCopy: f.signedCopy,
        createdAt: at,
        createdBy: by,
      })),
    );
    for (const f of data.files) {
      await recordAudit(tx, ctx, {
        action: "register.contract.file.add",
        entityType: "contract",
        entityId: data.contractId,
        after: { fileId: f.fileId, signedCopy: f.signedCopy },
      });
    }
    if (replaced) {
      await recordAudit(tx, ctx, {
        action: "register.contract.file.signed",
        entityType: "contract",
        entityId: data.contractId,
        before: { fileId: replaced, signedCopy: true },
        after: { fileId: replaced, signedCopy: false },
      });
    }
  });
}

export async function setContractSignedCopy(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof setSignedCopySchema>,
): Promise<void> {
  authorize(ctx, CONTRACT_FILES_WRITE);
  const data = setSignedCopySchema.parse(input);
  await db.transaction(async (tx) => {
    // Lock order as in attach: the contract, then its file rows.
    if (!(await selectContract(tx, data.contractId, true))) throw new NotFound();
    const row = await selectLiveContractFile(tx, data.contractId, data.fileId);
    if (!row) throw new NotFound();
    if (row.isSignedCopy === data.signed) return;
    const replaced = data.signed
      ? await clearSignedCopy(tx, data.contractId, data.fileId)
      : undefined;
    await updateContractFileRow(tx, data.fileId, { isSignedCopy: data.signed });
    const changes = [
      ...(replaced ? [{ fileId: replaced, from: true, to: false }] : []),
      { fileId: data.fileId, from: row.isSignedCopy, to: data.signed },
    ];
    for (const c of changes) {
      await recordAudit(tx, ctx, {
        action: "register.contract.file.signed",
        entityType: "contract",
        entityId: data.contractId,
        before: { fileId: c.fileId, signedCopy: c.from },
        after: { fileId: c.fileId, signedCopy: c.to },
      });
    }
  });
}

export async function removeContractFile(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof contractFileRefSchema>,
  deps: Deps = {},
): Promise<void> {
  authorize(ctx, CONTRACT_FILES_WRITE);
  const data = contractFileRefSchema.parse(input);
  const by = actingUserId(ctx, CONTRACT_FILES_WRITE);
  await db.transaction(async (tx) => {
    if (!(await selectContract(tx, data.contractId, true))) throw new NotFound();
    const row = await selectLiveContractFile(tx, data.contractId, data.fileId);
    if (!row) throw new NotFound();
    await updateContractFileRow(tx, data.fileId, {
      removedAt: nowOf(deps),
      removedBy: by,
      isSignedCopy: false,
    });
    await recordAudit(tx, ctx, {
      action: "register.contract.file.remove",
      entityType: "contract",
      entityId: data.contractId,
      before: { fileId: data.fileId, signedCopy: row.isSignedCopy },
    });
  });
}

export interface ContractFileView {
  fileId: string;
  contractId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  signedCopy: boolean;
  addedAt: string;
}

async function describeContractFiles(
  db: Db,
  ctx: ActorContext,
  contractIds: readonly string[],
): Promise<ContractFileView[]> {
  const rows = await selectLiveContractFiles(db, contractIds);
  const files = await describeAll(
    db,
    ctx,
    rows.map((r) => r.fileId),
    READ_OWNER,
  );
  const byId = new Map(files.map((f) => [f.id, f]));
  return rows.flatMap((r) => {
    const f = byId.get(r.fileId);
    if (!f) return []; // still being checked, or rejected: never listed
    return [
      {
        fileId: r.fileId,
        contractId: r.contractId,
        name: f.name,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        signedCopy: r.isSignedCopy,
        addedAt: r.createdAt.toISOString(),
      },
    ];
  });
}

/** A contract's live files, signed copy first. */
export async function listContractFiles(
  db: Db,
  ctx: ActorContext,
  contractId: string,
): Promise<ContractFileView[]> {
  authorize(ctx, CONTRACT_FILES_READ);
  const id = z.uuid().parse(contractId);
  if (!(await selectContract(db, id))) throw new NotFound();
  return describeContractFiles(db, ctx, [id]);
}

/** The live files of every contract of a client, for the client page. */
export async function listClientContractFiles(
  db: Db,
  ctx: ActorContext,
  clientId: string,
): Promise<ContractFileView[]> {
  authorize(ctx, CONTRACT_FILES_READ);
  const id = z.uuid().parse(clientId);
  const contracts = await selectClientContracts(db, id);
  return describeContractFiles(
    db,
    ctx,
    contracts.map((c) => c.id),
  );
}

export const previewContractFilesSchema = z.object({
  names: z.array(z.string().min(1).max(255)).max(MAX_PREVIEW_NAMES),
});

export interface ContractFilePreviewRow extends ContractFilePlanRow {
  contractNumber: string | null;
  clientName: string | null;
  contractStatus: string | null;
}

export interface ContractFilePreview {
  rows: ContractFilePreviewRow[];
  contracts: number;
}

/**
 * Bulk tab preview: which dropped file goes to which contract. Reads only;
 * nothing is uploaded or attached before the user confirms.
 */
export async function previewContractFiles(
  db: Db,
  ctx: ActorContext,
  input: z.input<typeof previewContractFilesSchema>,
): Promise<ContractFilePreview> {
  authorize(ctx, CONTRACT_FILES_WRITE);
  const { names } = previewContractFilesSchema.parse(input);
  const targets = await selectContractFileTargets(db);
  const nameOf = new Map<string, string>();
  const described = await describeAll(
    db,
    ctx,
    targets.flatMap((t) => t.fileIds),
    WRITE_OWNER,
  );
  for (const f of described) nameOf.set(f.id, f.name);
  const plan = planContractFileUpload(
    names,
    targets.map((t) => ({
      contractId: t.contractId,
      number: t.number,
      fileNames: t.fileIds.flatMap((id) => nameOf.get(id) ?? []),
      hasSignedCopy: t.hasSignedCopy,
    })),
  );
  const byId = new Map(targets.map((t) => [t.contractId, t]));
  return {
    contracts: plan.contracts,
    rows: plan.rows.map((r) => {
      const t = r.contractId ? byId.get(r.contractId) : undefined;
      return {
        ...r,
        contractNumber: t?.number ?? null,
        clientName: t?.clientName ?? null,
        contractStatus: t?.status ?? null,
      };
    }),
  };
}
