import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import {
  countSuggestions,
  listSuggestions,
  type SuggestionStatus,
  SUGGESTION_KINDS,
  SUGGESTION_URGENCIES,
  taskListText,
} from "@/modules/suggestions";
import { type ManageSide, SuggestionsScreen } from "@/modules/suggestions/ui/suggestions-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { submitSuggestionAction, supportSuggestionAction } from "../../suggestions/actions";
import { suggestionLabels, toView } from "../../suggestions/_lib";

export const dynamic = "force-dynamic";

const SIDES: readonly ManageSide[] = ["new", "review", "planned", "in_progress", "closed"];
const CLOSED: readonly SuggestionStatus[] = ["done", "declined", "duplicate"];
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/**
 * Administration > Improvement requests (ADR-100 part C, suggestions.manage):
 * every request by status with counts; the Planned tab copies them as a task
 * list for the next update.
 */
export default async function ManageSuggestionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "suggestions.manage")) notFound();
  const asked = one((await searchParams).side);
  const side = SIDES.find((s) => s === asked) ?? "new";
  const db = getDb();
  const me = actor.kind === "user" ? actor.userId : null;
  const [rows, counts, labels, t] = await Promise.all([
    side === "closed"
      ? Promise.all(
          CLOSED.map((status) => listSuggestions(db, actor, { status, limit: 500 })),
        ).then((r) => r.flat().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()))
      : listSuggestions(db, actor, { status: side, limit: 500 }),
    countSuggestions(db, actor),
    suggestionLabels(db, actor, locale),
    getTranslations({ locale, namespace: "suggestions" }),
  ]);
  const taskList =
    side === "planned" && rows.length
      ? taskListText(
          rows.map((r) => ({
            number: r.number,
            kind: r.kind as (typeof SUGGESTION_KINDS)[number],
            title: r.title,
            page: r.pageLabel
              ? `${r.pageLabel}${r.pagePath ? ` (${r.pagePath})` : ""}`
              : r.pagePath,
            current: r.currentText,
            proposal: r.proposalText,
            benefit: r.benefitText,
            urgency: r.urgency as (typeof SUGGESTION_URGENCIES)[number],
            author: `${labels.name(r.authorId)}, ${labels.department(r.authorRole)}`,
            votes: r.votes,
            plannedVersion: r.plannedVersion,
          })),
          {
            heading: t("taskList.heading"),
            kind: Object.fromEntries(SUGGESTION_KINDS.map((k) => [k, t(`kinds.${k}`)])) as Record<
              (typeof SUGGESTION_KINDS)[number],
              string
            >,
            urgency: Object.fromEntries(
              SUGGESTION_URGENCIES.map((u) => [u, t(`urgencies.${u}`)]),
            ) as Record<(typeof SUGGESTION_URGENCIES)[number], string>,
            window: t("window"),
            now: t("current"),
            wanted: t("proposal"),
            benefit: t("benefit"),
            bug: { now: t("bugCurrent"), wanted: t("bugProposal"), steps: t("bugSteps") },
            by: t("author"),
            votes: t("support"),
            version: t("plannedVersion"),
          },
        )
      : undefined;
  return (
    <SuggestionsScreen
      mode="manage"
      side={side}
      sides={SIDES}
      rows={rows.map((s) => toView(s, labels, me))}
      counts={{
        new: counts.new,
        review: counts.review,
        planned: counts.planned,
        in_progress: counts.in_progress,
        closed: counts.done + counts.declined + counts.duplicate,
      }}
      newWindow={null}
      taskList={taskList}
      actions={{ submit: submitSuggestionAction, support: supportSuggestionAction }}
    />
  );
}
