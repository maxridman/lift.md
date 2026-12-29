import { type ActorContext, can, type PermissionCode } from "@/platform/actor";

import type { HomeAudience } from "../engine/home-layout";

/**
 * Whose start page a person begins with (ADR-117), from what they may do and
 * never from their role's code, so custom roles get a fitting page too. The
 * first match wins. Someone who both sells and runs projects (the Admin) gets
 * the general page.
 */
const SIGNS: readonly (readonly [HomeAudience, PermissionCode])[] = [
  ["management", "reporting.overview.read"],
  ["accounting", "billing.statement.approve"],
  ["servicing", "servicing.idle.confirm"],
  ["installation", "roster.installation.manage"],
];

export function homeAudience(ctx: ActorContext): HomeAudience {
  const found = SIGNS.find(([, permission]) => can(ctx, permission));
  if (found) return found[0];
  const sells = can(ctx, "sales.write");
  const runsProjects = can(ctx, "projects.manage");
  if (sells === runsProjects) return "general";
  return sells ? "sales" : "projects";
}
