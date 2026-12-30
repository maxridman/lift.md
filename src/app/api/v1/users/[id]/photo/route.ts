import { apiRoute, readUserPhoto } from "@/modules/identity";
import { getDb } from "@/platform/db";

export const dynamic = "force-dynamic";

/** Each new picture has a new `?v=`, so this browser may keep one for a week. */
const KEEP = "private, max-age=604800, immutable";

/** GET /api/v1/users/{id}/photo: a colleague's profile photo, for signed-in staff (ADR-120). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return apiRoute(
    request,
    async (_req, ctx) => {
      const jpeg = await readUserPhoto(getDb(), ctx, { userId: id });
      return new Response(new Uint8Array(jpeg), {
        headers: {
          "Content-Type": "image/jpeg",
          "Content-Length": String(jpeg.byteLength),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": KEEP,
        },
      });
    },
    "identity.readUserPhoto",
  );
}
