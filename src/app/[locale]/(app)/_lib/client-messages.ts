import { listClientTemplates } from "@/modules/notifications";
import type { SendTemplate } from "@/modules/notifications/ui/client-message-parts";
import { type ActorContext, can } from "@/platform/actor";
import { getDb } from "@/platform/db";

/**
 * The active templates a sender may pick for one purpose (ADR-086); a stage
 * notice takes those for the stage and those for any stage. Empty for those
 * who may not message clients, so the pages show no send controls.
 */
export async function sendTemplates(
  actor: ActorContext,
  purpose: "debtor_reminder" | "payment_notice" | "stage_notice",
  stage?: string,
): Promise<SendTemplate[]> {
  if (!can(actor, "notifications.client.send")) return [];
  const all = await listClientTemplates(getDb(), actor);
  return all
    .filter(
      (t) =>
        t.archivedAt === null &&
        t.purpose === purpose &&
        (purpose !== "stage_notice" || t.stage === null || t.stage === stage),
    )
    .map((t) => ({
      id: t.id,
      name: t.name,
      channel: t.channel,
      bodyRo: t.bodyRo,
      bodyRu: t.bodyRu,
    }));
}
