"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Badge, Card } from "@/ui";

import type { Team } from "../engine/roster";

export interface RosterPersonToday {
  id: string;
  name: string;
  /** Lifts to visit today (maintenance), or projects they are on (installation). */
  total: number;
  visited: number;
  /** The next lift to visit, or the projects. */
  detail: string | null;
}

const HREF = { maintenance: "/servicing/roster", installation: "/projects/roster" } as const;

/** Who works where today, from the team's roster (the start page, ADR-117). */
export function TodayRosterCard({ team, people }: { team: Team; people: RosterPersonToday[] }) {
  const t = useTranslations("start.roster");
  return (
    <Card
      title={t(`${team}.title`)}
      description={t(`${team}.hint`)}
      actions={
        <Link href={HREF[team]} className="text-label font-medium text-primary hover:underline">
          {t("open")}
        </Link>
      }
      padding={people.length ? "none" : "md"}
    >
      {people.length ? (
        <ul className="mt-3 flex flex-col divide-y divide-border border-t border-border">
          {people.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-card py-2.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-body font-medium">{p.name}</span>
                <span className="truncate text-secondary text-text-muted">
                  {team === "maintenance"
                    ? p.detail
                      ? t("next", { lift: p.detail })
                      : t("allVisited")
                    : p.detail}
                </span>
              </span>
              {team === "maintenance" ? (
                <Badge tone={p.visited > 0 ? "success" : "neutral"}>
                  {t("visited", { done: p.visited, of: p.total })}
                </Badge>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-secondary text-text-muted">{t(`${team}.none`)}</p>
      )}
    </Card>
  );
}
