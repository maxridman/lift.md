import { apiRoute } from "@/modules/identity";

import { importTemplateDownload } from "../../handlers";

export const dynamic = "force-dynamic";

/** GET /api/v1/imports/register/template: the empty import workbook (register.import). */
export function GET(request: Request): Promise<Response> {
  return apiRoute(request, importTemplateDownload(), "register.importTemplate");
}
