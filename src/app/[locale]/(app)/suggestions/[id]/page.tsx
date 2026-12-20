import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { getSuggestion } from "@/modules/suggestions";
import { SuggestionScreen } from "@/modules/suggestions/ui/suggestion-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";
import { NotFound } from "@/platform/problem";

import {
  commentSuggestionAction,
  setSuggestionStatusAction,
  supportSuggestionAction,
} from "../actions";
import { suggestionLabels, toView } from "../_lib";

export const dynamic = "force-dynamic";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One improvement request (ADR-100 part C); the Global Admin also moves its status here. */
export default async function SuggestionPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "suggestions.submit") || !ID.test(id)) notFound();
  const db = getDb();
  const detail = await getSuggestion(db, actor, { id }).catch((e: unknown) => {
    if (e instanceof NotFound) notFound();
    throw e;
  });
  const r = detail.request;
  const me = actor.kind === "user" ? actor.userId : null;
  const canManage = can(actor, "suggestions.manage");
  const [labels, duplicate] = await Promise.all([
    suggestionLabels(db, actor, locale),
    r.duplicateOf
      ? getSuggestion(db, actor, { id: r.duplicateOf }).then((d) => d.request)
      : Promise.resolve(null),
  ]);
  // Only the author and the Global Admin may comment, so anyone else in the thread is a manager.
  const managers = new Set(
    detail.comments.filter((c) => c.authorId !== r.authorId).map((c) => c.authorId),
  );
  return (
    <SuggestionScreen
      request={{
        ...toView(r, labels, me),
        version: r.version,
        pagePath: r.pagePath,
        currentText: r.currentText,
        proposalText: r.proposalText,
        benefitText: r.benefitText,
        declineReason: r.declineReason,
        duplicateOf: duplicate ? { id: duplicate.id, number: duplicate.number } : null,
        files: detail.files,
        thread: detail.comments.map((c) => ({
          id: c.id,
          author: labels.name(c.authorId),
          fromManager: managers.has(c.authorId),
          body: c.body,
          createdAt: c.createdAt.toISOString(),
        })),
      }}
      backHref={canManage ? "/admin/suggestions" : "/suggestions"}
      canComment={canManage || r.authorId === me}
      canManage={canManage}
      actions={{
        support: supportSuggestionAction,
        comment: commentSuggestionAction,
        setStatus: setSuggestionStatusAction,
      }}
    />
  );
}
