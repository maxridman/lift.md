import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { BUG_KIND, listSuggestions } from "@/modules/suggestions";
import { type StaffSide, SuggestionsScreen } from "@/modules/suggestions/ui/suggestions-screen";
import { can } from "@/platform/actor";
import { getDb } from "@/platform/db";
import { newId } from "@/platform/ids";

import { submitSuggestionAction, supportSuggestionAction } from "./actions";
import { suggestionLabels, toView } from "./_lib";

export const dynamic = "force-dynamic";

const SIDES: readonly StaffSide[] = ["all", "mine"];
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const PAGE_PATH = /^\/[A-Za-z0-9/_\-[\]]{0,299}$/;

/**
 * Improvement requests for every staff member (ADR-100 part C): everyone's
 * and my own. `?new=1&page=/servicing/board&label=Elevator Board` (the Help
 * tab's link) opens the form for that window.
 */
export default async function SuggestionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const actor = await currentActor(await headers(), newId());
  if (!actor || !can(actor, "suggestions.submit")) notFound();
  const query = await searchParams;
  const side = SIDES.find((s) => s === one(query.side)) ?? "all";
  const db = getDb();
  const me = actor.kind === "user" ? actor.userId : null;
  const [all, labels] = await Promise.all([
    listSuggestions(db, actor, { side: "all", limit: 500 }),
    suggestionLabels(db, actor, locale),
  ]);
  const mine = all.filter((s) => s.authorId === me);
  const page = one(query.page);
  const label = one(query.label).trim().slice(0, 120);
  return (
    <SuggestionsScreen
      mode="staff"
      side={side}
      sides={SIDES}
      rows={(side === "mine" ? mine : all).map((s) => toView(s, labels, me))}
      counts={{ all: all.length, mine: mine.length }}
      newWindow={
        one(query.new) === "1"
          ? {
              pagePath: PAGE_PATH.test(page) ? page : null,
              pageLabel: label || null,
              ...(one(query.kind) === BUG_KIND ? { kind: BUG_KIND } : {}),
            }
          : null
      }
      actions={{ submit: submitSuggestionAction, support: supportSuggestionAction }}
    />
  );
}
