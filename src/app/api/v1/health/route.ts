import { pingDatabase } from "@/platform/db";
import { checkHealth } from "@/platform/health/health";

export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const { httpStatus, body } = await checkHealth({ database: () => pingDatabase() });
  return Response.json(body, {
    status: httpStatus,
    headers: { "Cache-Control": "no-store" },
  });
}
