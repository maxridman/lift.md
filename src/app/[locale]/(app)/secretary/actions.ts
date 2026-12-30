"use server";

import { getLocale } from "next-intl/server";

import type { Locale } from "@/i18n/routing";
import { runAction } from "@/modules/identity";
import {
  callIdSchema,
  hangUp,
  hangUpSchema,
  joinCall,
  requestCall,
  requestCallSchema,
} from "@/modules/secretary";
import { getDb } from "@/platform/db";
import { logger } from "@/platform/logger";

/* The call window (ADR-123); each service checks secretary.call and serves the caller only. */

export async function requestCallAction(raw: unknown) {
  return runAction(
    raw,
    requestCallSchema,
    async (ctx) => requestCall(getDb(), ctx, { locale: (await getLocale()) as Locale }),
    { name: "secretary.requestCall" },
  );
}

export async function joinCallAction(raw: unknown) {
  return runAction(raw, callIdSchema, (ctx, input) => joinCall(getDb(), ctx, input), {
    name: "secretary.joinCall",
  });
}

export async function hangUpAction(raw: unknown) {
  return runAction(
    raw,
    hangUpSchema,
    async (ctx, { callId, problem }) => {
      await hangUp(getDb(), ctx, { callId });
      // The voice runs between the browser and the provider: only the browser knows why it broke.
      if (problem)
        logger().warn({ module: "secretary", callId, problem }, "secretary call trouble");
      return null;
    },
    { name: "secretary.hangUp" },
  );
}
