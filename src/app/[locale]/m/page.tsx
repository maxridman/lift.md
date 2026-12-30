import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { pushPublicKey } from "@/composition";
import { currentActor, getOwnImage } from "@/modules/identity";
import { listMyTasks } from "@/modules/projects";
import { describeElevators, findElevatorByCode, matchElevators } from "@/modules/register";
import {
  listOngoingIdlePeriods,
  listReportedIdlePeriods,
  listRequestedParts,
  listUpsDue,
} from "@/modules/servicing";
import { type ActorContext, can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";
import type { Db } from "@/platform/db/transaction";
import { serverEnv } from "@/platform/env";
import { newId } from "@/platform/ids";

import { NewsCard } from "@/modules/news/ui/news-list";

import { newsCard } from "../(app)/news/_lib";
import { type FieldLift, FieldHomeScreen, type FieldTask } from "./_field/field-home-screen";

export const dynamic = "force-dynamic";

const SHOWN = 10;
/** Lifts needing attention shown on the home page. */
const ATTENTION_SHOWN = 50;

/**
 * The field home (ADR-066), start page of the home-screen app and of the
 * Telegram Mini App. `?lift=` (typed, scanned, or a bot link) opens that lift
 * by its code, or else searches address, client and code (Max 2026-12-14):
 * one match opens, several are listed. The page follows the user's own language.
 */
export default async function FieldHomePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ lift?: string | string[] }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const lift = (await searchParams).lift;
  const code = typeof lift === "string" ? lift.trim().slice(0, 100) : "";
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user") {
    redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/m`)}`);
  }
  // Office roles get the full CRM (Max 2026-12-19), also from an icon added when
  // it still opened /m. Inside the Telegram Mini App the field home stays.
  if (!actor.field && !actor.viaTelegram && !code) redirect(`/${actor.locale ?? locale}`);
  if (actor.locale && actor.locale !== locale) {
    redirect(`/${actor.locale}/m${code ? `?lift=${encodeURIComponent(code)}` : ""}`);
  }
  const db = getDb();

  const attention =
    can(actor, "servicing.read") && can(actor, "register.read")
      ? await liftsNeedingAttention(db, actor)
      : null;

  let missingCode: string | null = null;
  let found: FieldLift[] | null = null;
  if (code && can(actor, "register.read")) {
    const byCode = await findElevatorByCode(db, actor, { text: code });
    if (byCode) redirect(`/${locale}/m/elevators/${byCode.id}`);
    const matches = await matchElevators(db, actor, { q: code, limit: SHOWN });
    if (matches.length === 1) redirect(`/${locale}/m/elevators/${matches[0]!.id}`);
    if (matches.length === 0) missingCode = code;
    else {
      found = matches.map((m) => ({
        id: m.id,
        code: m.internalCode,
        label: [m.label, m.clientName].filter(Boolean).join(" · "),
        stopped: attention?.stopped.has(m.id) ?? false,
        parts: attention?.partCount.get(m.id) ?? 0,
        upsDue: attention?.upsDue.has(m.id) ?? false,
      }));
    }
  }

  const lifts = attention?.lifts ?? null;
  const moreLifts = attention?.moreLifts ?? 0;

  let tasks: FieldTask[] | null = null;
  if (can(actor, "projects.task.work")) {
    const mine = await listMyTasks(db, actor, { limit: SHOWN });
    tasks = mine.map(({ task, projectNumber }) => ({
      id: task.id,
      projectId: task.projectId,
      projectNumber,
      title: task.title,
      dueOn: task.dueOn,
    }));
  }

  const [news, image] = await Promise.all([
    newsCard(db, actor, locale),
    can(actor, "identity.self.manage") ? getOwnImage(db, actor) : null,
  ]);
  const env = serverEnv();
  const origins = [env.QR_BASE_URL, env.APP_URL]
    .filter((u): u is string => Boolean(u))
    .map((u) => new URL(u).origin);
  return (
    <FieldHomeScreen
      origins={origins}
      pushKey={pushPublicKey()}
      missingCode={missingCode}
      query={code}
      found={found}
      lifts={lifts}
      moreLifts={moreLifts}
      tasks={tasks}
      nearby={can(actor, "register.map.read")}
      account={{
        name: actor.name ?? actor.email ?? "",
        image: image ?? undefined,
        fullCrm: !actor.field,
        help: can(actor, "help.read"),
        suggest: can(actor, "suggestions.submit"),
      }}
      news={news ? <NewsCard items={news.items} unread={news.unread} /> : null}
    />
  );
}

/**
 * Every lift standing still today (reported or confirmed), with a part request
 * waiting (Max 2026-12-14: in place of "My lifts") or with its UPS due for a
 * full discharge (ADR-118), in that order.
 */
async function liftsNeedingAttention(
  db: Db,
  actor: ActorContext,
): Promise<{
  lifts: FieldLift[];
  moreLifts: number;
  stopped: ReadonlySet<string>;
  partCount: ReadonlyMap<string, number>;
  upsDue: ReadonlySet<string>;
}> {
  const today = todayInChisinau(new Date());
  const [confirmed, reported, parts, ups] = await Promise.all([
    listOngoingIdlePeriods(db, actor, { today }),
    listReportedIdlePeriods(db, actor),
    listRequestedParts(db, actor),
    listUpsDue(db, actor),
  ]);
  const upsDue = new Set(ups.map((u) => u.elevatorId));
  const stopped = new Set(
    [...confirmed, ...reported]
      .filter((s) => s.from <= today && (s.until === null || s.until > today))
      .map((s) => s.elevatorId),
  );
  const partCount = new Map<string, number>();
  for (const p of parts) partCount.set(p.elevatorId, (partCount.get(p.elevatorId) ?? 0) + 1);
  // Stopped lifts first, so the cut keeps them; a UPS can wait longest.
  const ids = [...new Set([...stopped, ...partCount.keys(), ...upsDue])];
  if (ids.length === 0) return { lifts: [], moreLifts: 0, stopped, partCount, upsDue };
  const labels = await describeElevators(db, actor, { ids: ids.slice(0, ATTENTION_SHOWN) });
  const lifts = labels
    .map((l) => ({
      id: l.id,
      code: l.internalCode,
      label: [l.address, l.clientName].filter(Boolean).join(" · "),
      stopped: stopped.has(l.id),
      parts: partCount.get(l.id) ?? 0,
      upsDue: upsDue.has(l.id),
    }))
    .sort((a, b) => urgency(b) - urgency(a) || a.code.localeCompare(b.code));
  const moreLifts = Math.max(0, ids.length - ATTENTION_SHOWN);
  return { lifts, moreLifts, stopped, partCount, upsDue };
}

const urgency = (lift: FieldLift) => (lift.stopped ? 2 : lift.parts > 0 ? 1 : 0);
