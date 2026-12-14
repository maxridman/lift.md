import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { setRequestLocale } from "next-intl/server";

import { currentActor } from "@/modules/identity";
import { listMyTasks } from "@/modules/projects";
import { findElevatorByCode, matchElevators } from "@/modules/register";
import { listMyElevatorIds, listOpenStops } from "@/modules/servicing";
import { can } from "@/platform/actor";
import { todayInChisinau } from "@/platform/dates";
import { getDb } from "@/platform/db";
import { serverEnv } from "@/platform/env";
import { newId } from "@/platform/ids";

import { type FieldLift, FieldHomeScreen, type FieldTask } from "./_field/field-home-screen";

export const dynamic = "force-dynamic";

const SHOWN = 10;

/**
 * The field home (ADR-066), start page of the home-screen app and of the
 * Telegram Mini App. `?lift=L-000123` (typed, scanned, or a bot link) opens
 * that lift. The page follows the user's own language.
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
  const code = typeof lift === "string" ? lift.trim().slice(0, 20) : "";
  const actor = await currentActor(await headers(), newId());
  if (!actor || actor.kind !== "user") {
    redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/m`)}`);
  }
  if (actor.locale && actor.locale !== locale) {
    redirect(`/${actor.locale}/m${code ? `?lift=${encodeURIComponent(code)}` : ""}`);
  }
  const db = getDb();

  let missingCode: string | null = null;
  if (code && can(actor, "register.read")) {
    const found = await findElevatorByCode(db, actor, { text: code });
    if (found) redirect(`/${locale}/m/elevators/${found.id}`);
    missingCode = code.toUpperCase();
  }

  let lifts: FieldLift[] | null = null;
  let moreLifts = 0;
  if (can(actor, "servicing.read") && can(actor, "register.read")) {
    const ids = await listMyElevatorIds(db, actor);
    const [matches, stops] = await Promise.all([
      ids.length
        ? matchElevators(db, actor, { q: "", preferIds: ids.slice(0, 500), limit: SHOWN })
        : Promise.resolve([]),
      ids.length
        ? listOpenStops(db, actor, { upTo: todayInChisinau(new Date()) })
        : Promise.resolve([]),
    ]);
    const stopped = new Set(stops.map((s) => s.elevatorId));
    lifts = matches.map((m) => ({
      id: m.id,
      code: m.internalCode,
      label: [m.label, m.clientName].filter(Boolean).join(" · "),
      stopped: stopped.has(m.id),
    }));
    moreLifts = Math.max(0, ids.length - lifts.length);
  }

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

  const env = serverEnv();
  const origins = [env.QR_BASE_URL, env.APP_URL]
    .filter((u): u is string => Boolean(u))
    .map((u) => new URL(u).origin);
  return (
    <FieldHomeScreen
      origins={origins}
      missingCode={missingCode}
      lifts={lifts}
      moreLifts={moreLifts}
      tasks={tasks}
      nearby={can(actor, "register.map.read")}
    />
  );
}
