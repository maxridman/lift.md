"use client";

import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Badge, Card } from "@/ui";

export interface StoppedNow {
  id: string;
  /** Null when the reader can't open the register. */
  elevator: { id: string; code: string; address: string } | null;
  reason: string;
  /** Counting today. */
  days: number;
}

/** A stop this long is shown in red. */
const LONG = 7;

/** The elevators stopped now, longest first (the start page, ADR-117). */
export function StoppedNowCard({ stops, total }: { stops: StoppedNow[]; total: number }) {
  const t = useTranslations("start.stopped");
  const ts = useTranslations("servicing");
  return (
    <Card
      title={t("title")}
      description={total > stops.length ? t("hintMore", { shown: stops.length, total }) : t("hint")}
      actions={
        <Link
          href="/servicing/board"
          className="text-label font-medium text-primary hover:underline"
        >
          {t("board")}
        </Link>
      }
      padding={stops.length ? "none" : "md"}
    >
      {stops.length ? (
        <ul className="mt-3 flex flex-col divide-y divide-border border-t border-border">
          {stops.map((s) => (
            <li key={s.id} className="flex items-center gap-3 px-card py-2.5">
              <span className="flex min-w-0 flex-1 flex-col">
                {s.elevator ? (
                  <Link
                    href={`/register/elevators/${s.elevator.id}`}
                    className="text-body font-medium text-primary hover:underline"
                  >
                    {s.elevator.code}
                  </Link>
                ) : (
                  <span className="text-body font-medium">—</span>
                )}
                <span className="truncate text-secondary text-text-muted">
                  {[
                    s.elevator?.address,
                    ts.has(`idleReasons.${s.reason}`)
                      ? ts(`idleReasons.${s.reason}` as never)
                      : s.reason,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <Badge tone={s.days > LONG ? "danger" : "warning"}>{t("days", { n: s.days })}</Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-secondary text-text-muted">{t("none")}</p>
      )}
    </Card>
  );
}
