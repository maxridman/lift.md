import { getTranslations } from "next-intl/server";

import type { QrLabelSettings } from "@/modules/register";
import { serverEnv } from "@/platform/env";

/*
 * Shared by POST /api/v1/qr-labels.pdf and /api/v1/qr-labels.zpl (docs/API.md):
 * the same-origin check, the form fields and the sticker settings. Stickers
 * print in Romanian, the documents' language.
 */

/** A form post only from the app's own pages: anything else is 403. */
export function sameOrigin(request: Request): boolean {
  const expected = new URL(serverEnv().APP_URL ?? request.url).origin;
  return request.headers.get("origin") === expected;
}

export const forbidden = () =>
  new Response(null, { status: 403, headers: { "Cache-Control": "no-store" } });

/** `elevatorId` (repeatable), `buildingId` or `unprinted=true`; the service validates. */
export async function labelFilter(request: Request) {
  const params = await request.formData().catch(() => new FormData());
  const elevatorIds = params.getAll("elevatorId").filter((v): v is string => typeof v === "string");
  const buildingId = params.get("buildingId");
  return {
    ...(elevatorIds.length ? { elevatorIds } : {}),
    ...(typeof buildingId === "string" && buildingId ? { buildingId } : {}),
    ...(params.get("unprinted") === "true" ? { unprinted: true } : {}),
  };
}

export async function labelSettings(): Promise<QrLabelSettings> {
  const env = serverEnv();
  const t = await getTranslations({ locale: "ro", namespace: "register.qr" });
  return {
    origin: env.QR_BASE_URL,
    phone: env.SERVICE_PHONE ?? null,
    entranceLabel: t("entrance"),
  };
}
