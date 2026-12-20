import { getTranslations } from "next-intl/server";

import { listStaff } from "@/modules/identity";
import type { Suggestion } from "@/modules/suggestions";
import type { SuggestionView } from "@/modules/suggestions/ui/suggestions-screen";
import type { ActorContext } from "@/platform/actor";
import type { Db } from "@/platform/db/transaction";

import { departmentLabeller } from "../projects/_lib";

/** Names of staff and their departments for the request lists (ADR-100 part C). */
export async function suggestionLabels(db: Db, ctx: ActorContext, locale: string) {
  const [staff, department, t] = await Promise.all([
    listStaff(db, ctx, { permission: "suggestions.submit" }),
    departmentLabeller(locale),
    getTranslations({ locale, namespace: "suggestions" }),
  ]);
  const names = new Map(staff.map((s) => [s.id, s.name]));
  return {
    name: (id: string) => names.get(id) ?? t("formerColleague"),
    department,
  };
}

export function toView(
  s: Suggestion,
  labels: { name: (id: string) => string; department: (code: string) => string },
  me: string | null,
): SuggestionView {
  return {
    id: s.id,
    number: s.number,
    kind: s.kind as SuggestionView["kind"],
    title: s.title,
    status: s.status as SuggestionView["status"],
    pageLabel: s.pageLabel,
    author: labels.name(s.authorId),
    department: labels.department(s.authorRole),
    urgency: s.urgency as SuggestionView["urgency"],
    plannedVersion: s.plannedVersion,
    votes: s.votes,
    comments: s.comments,
    voted: s.voted,
    mine: s.authorId === me,
    createdAt: s.createdAt.toISOString(),
  };
}
