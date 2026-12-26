import { z } from "zod";

import { locales, routing } from "@/i18n/routing";
import { askByVoiceSchema } from "@/modules/assistant";

/** API routes have no language in their address, so the panel names it. */
export const localeSchema = z.enum(locales).catch(routing.defaultLocale);
export const voiceQuerySchema = askByVoiceSchema.extend({
  locale: localeSchema,
  speak: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});
