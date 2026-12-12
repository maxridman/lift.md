import type { ObjectStorage } from "@/modules/documents";
import {
  downloadImportFile,
  getImportBatch,
  importTemplate,
  listImportRows,
} from "@/modules/register";
import type { ActorContext } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";
import { searchParamsObject } from "@/platform/http/api";

/*
 * The register import endpoints (docs/API.md section 2 "Imports"), separate
 * from the route files so the integration tests run them against a real
 * database. Upload and commit are server actions; these only read. The
 * services authorize (register.import) and validate.
 */
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** RFC 6266 filename: ASCII fallback plus the UTF-8 original. */
function attachment(name: string): string {
  const ascii =
    name
      .normalize("NFD")
      .replace(/[^\x20-\x7e]/g, "")
      .replace(/["\\]/g, "") || "file";
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function fileResponse(bytes: Uint8Array, name: string, type: string): Response {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": type,
      "Content-Disposition": attachment(name),
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export function importTemplateDownload() {
  return async (_request: Request, ctx: ActorContext) =>
    fileResponse(await importTemplate(ctx), "lift-registru-import.xlsx", XLSX);
}

export function importBatchStatus(db: Db, id: string) {
  return (_request: Request, ctx: ActorContext) => getImportBatch(db, ctx, id);
}

export function importBatchRows(db: Db, id: string) {
  return (request: Request, ctx: ActorContext) => {
    const p = searchParamsObject(request);
    return listImportRows(db, ctx, {
      batchId: id,
      onlyErrors: p.only !== "all",
      cursor: p.cursor ?? null,
      limit: p.limit ? Number(p.limit) : undefined,
    });
  };
}

export function importBatchFile(db: Db, storage: ObjectStorage, id: string) {
  return async (_request: Request, ctx: ActorContext) => {
    const file = await downloadImportFile(db, ctx, storage, id);
    return fileResponse(file.bytes, file.originalName, file.mimeType);
  };
}
