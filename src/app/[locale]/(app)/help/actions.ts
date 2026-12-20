"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";

import { getHelpForPage } from "@/modules/help";
import { runAction } from "@/modules/identity";

/*
 * The Help tab (ADR-100): the article for the page the reader is on. The path
 * comes from the client, which is safe: the service checks help.read and the
 * article's page permission, and answers null for anything else.
 */
export async function loadHelpForPageAction(raw: unknown) {
  return runAction(
    raw,
    z.object({ path: z.string().startsWith("/").max(500) }),
    async (ctx, input) => getHelpForPage(ctx, { path: input.path, locale: await getLocale() }),
    { name: "help.getHelpForPage" },
  );
}
