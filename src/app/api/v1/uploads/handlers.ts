import { z } from "zod";

import {
  beginUpload,
  type beginUploadSchema,
  completeUpload,
  type FileAccess,
  fileDownloadUrl,
  getUpload,
  type ObjectStorage,
  type UploadPolicy,
} from "@/modules/documents";
import { BILLING_FILES } from "@/modules/billing";
import { REGISTER_FILES } from "@/modules/companydir";
import { PRIVATE_FILES, SHARED_FILES } from "@/modules/files";
import { MAIL_ATTACHMENTS } from "@/modules/mail";
import { PROJECT_FILES } from "@/modules/projects";
import { CERTIFICATE_FILES } from "@/modules/procurement";
import { CONTRACT_FILES, ELEVATOR_PHOTOS } from "@/modules/register";
import { SALES_FILES } from "@/modules/sales";
import { SERVICING_MEDIA } from "@/modules/servicing";
import { HELP_NOTE_IMAGES } from "@/modules/help";
import { NEWS_IMAGES } from "@/modules/news";
import { SUGGESTION_FILES } from "@/modules/suggestions";
import type { ActorContext } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { Forbidden, ValidationFailed } from "@/platform/problem";

/*
 * Direct uploads and file downloads (docs/API.md section 2 "Files", ADR-022),
 * separate from the route files so the integration tests run them against a
 * real database. The documents services authorize with the purpose's
 * permission and validate; these handlers only pick the purpose and read
 * the JSON body.
 */

/** What can be uploaded, by purpose: each owning module names its own policy. */
export const UPLOAD_PURPOSES: Readonly<Record<string, UploadPolicy>> = {
  "servicing.media": SERVICING_MEDIA,
  "billing.deferral": BILLING_FILES,
  "projects.files": PROJECT_FILES,
  "sales.files": SALES_FILES,
  "companydir.register": REGISTER_FILES,
  "register.elevator_photo": ELEVATOR_PHOTOS,
  "register.contract_files": CONTRACT_FILES,
  "procurement.certificates": CERTIFICATE_FILES,
  "files.private": PRIVATE_FILES,
  "files.shared": SHARED_FILES,
  "mail.attachments": MAIL_ATTACHMENTS,
  "news.images": NEWS_IMAGES,
  "help.notes": HELP_NOTE_IMAGES,
  "suggestions.files": SUGGESTION_FILES,
};

const purposeSchema = z.object({ purpose: z.string().max(40) }).loose();

function policyOf(purpose: unknown): UploadPolicy {
  const key = typeof purpose === "string" ? purpose : "";
  const policy = Object.hasOwn(UPLOAD_PURPOSES, key) ? UPLOAD_PURPOSES[key] : undefined;
  if (!policy) throw new ValidationFailed([{ path: "purpose", code: "invalid" }]);
  return policy;
}

async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  const body: unknown = await request.json().catch(() => null);
  const parsed = purposeSchema.safeParse(body);
  if (!parsed.success) throw new ValidationFailed([{ path: "purpose", code: "invalid" }]);
  return parsed.data;
}

/**
 * A state-changing JSON call must come from the app's own pages: browsers
 * always send Origin on a cross-site POST. The session cookie is SameSite=Lax
 * as well; this is the second lock.
 */
export function assertSameOrigin(request: Request, appUrl: string | undefined): void {
  const expected = new URL(appUrl ?? request.url).origin;
  if (request.headers.get("origin") !== expected) throw new Forbidden();
}

/** POST /api/v1/uploads: `{ purpose, originalName, sizeBytes, sha256 }` to a presigned PUT. */
export function startUpload(db: Db, storage: ObjectStorage, appUrl: string | undefined) {
  return async (request: Request, ctx: ActorContext) => {
    assertSameOrigin(request, appUrl);
    const { purpose, ...input } = await jsonBody(request);
    return beginUpload(
      db,
      ctx,
      storage,
      input as z.input<typeof beginUploadSchema>,
      policyOf(purpose),
    );
  };
}

/** POST /api/v1/uploads/{id}/complete: `{ purpose }`; queues the check. */
export function finishUpload(db: Db, id: string, appUrl: string | undefined) {
  return async (request: Request, ctx: ActorContext) => {
    assertSameOrigin(request, appUrl);
    const { purpose } = await jsonBody(request);
    return completeUpload(db, ctx, { fileId: id }, policyOf(purpose));
  };
}

/** GET /api/v1/uploads/{id}?purpose=: the uploader's own file and its status. */
export function uploadStatus(db: Db, id: string) {
  return (request: Request, ctx: ActorContext) =>
    getUpload(db, ctx, { fileId: id }, policyOf(new URL(request.url).searchParams.get("purpose")));
}

/** GET /api/v1/files/{id}: a redirect to a short-lived URL of a verified file. */
export function downloadFile(db: Db, storage: ObjectStorage, access: FileAccess, id: string) {
  return async (request: Request, ctx: ActorContext) => {
    const preview = new URL(request.url).searchParams.get("view") === "1";
    const { url } = await fileDownloadUrl(db, ctx, storage, { fileId: id }, access, { preview });
    return new Response(null, {
      status: 302,
      headers: { Location: url, "Referrer-Policy": "no-referrer" },
    });
  };
}
