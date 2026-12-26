"use client";

import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  IconButton,
  PageHeader,
  RosterGrid,
  SchemaFormDrawer,
  useActionRunner,
} from "@/ui";

import type { ShownStatus, Team } from "../engine/roster";
import { assignCrewFormSchema, assignVisitSchema } from "../schemas";
import type { RosterEntry, RosterWeek } from "../service/roster";

/*
 * A roster's week (CRM revision 2 PR C, ADR-081): one row per technician,
 * one column per day. The Head of Servicing plans visits on the maintenance
 * roster, the Head of Installation puts installers on projects; visits the
 * technicians record show up as Visited. A team member sees only their row.
 */

type Action = (values: unknown) => Promise<ActionResult<unknown>>;
type Option = { value: string; label: string; hint?: string };

const TONE: Record<ShownStatus, BadgeTone> = {
  planned: "info",
  visited: "success",
  missed: "danger",
  cancelled: "neutral",
};

export interface RosterScreenProps {
  week: RosterWeek;
  /** Links to the previous and next week (same page, ?week=). */
  prevHref: string;
  nextHref: string;
  /** Lifts (maintenance) or active projects (installation) to assign, for managers. */
  targets: Option[];
  actions: { assign: Action; cancel: Action };
}

const noon = (iso: string) => new Date(`${iso}T12:00:00Z`);

export function RosterScreen({ week, prevHref, nextHref, targets, actions }: RosterScreenProps) {
  const t = useTranslations("roster");
  const tn = useTranslations("nav");
  const format = useFormatter();
  const run = useActionRunner();
  const [assigning, setAssigning] = useState(false);
  const [cancelling, setCancelling] = useState<RosterEntry | null>(null);
  const team: Team = week.team;
  const people = week.people.map((p) => ({ value: p.id, label: p.name }));
  const first = week.days[0]!;
  const last = week.days[week.days.length - 1]!;
  const range = t("weekRange", {
    from: format.dateTime(noon(first), { day: "numeric", month: "long" }),
    to: format.dateTime(noon(last), { day: "numeric", month: "long" }),
  });
  const byCell = new Map<string, RosterEntry[]>();
  for (const e of week.entries) {
    for (const day of week.days) {
      if (e.startOn <= day && day <= e.endOn) {
        const key = `${e.personId}:${day}`;
        byCell.set(key, [...(byCell.get(key) ?? []), e]);
      }
    }
  }
  const href = (e: RosterEntry) =>
    e.target.kind === "elevator"
      ? `/register/elevators/${e.target.id}`
      : `/projects/${e.target.id}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t(`${team}.title`)}
        description={t(`${team}.description`)}
        breadcrumbs={[
          { label: tn(team === "maintenance" ? "groupServicing" : "groupProjects") },
          { label: t(`${team}.title`) },
        ]}
        actions={
          week.canManage && people.length > 0 ? (
            <Button
              data-guide="roster.assign"
              iconLeft={<Plus />}
              onClick={() => setAssigning(true)}
            >
              {t(`${team}.assign`)}
            </Button>
          ) : null
        }
      />
      <Card>
        <div className="mb-3 flex items-center justify-between gap-2">
          <Link href={prevHref} className="inline-flex items-center gap-1 text-label text-primary">
            <ChevronLeft className="size-4" aria-hidden />
            {t("previousWeek")}
          </Link>
          <span className="text-label text-text">{range}</span>
          <Link href={nextHref} className="inline-flex items-center gap-1 text-label text-primary">
            {t("nextWeek")}
            <ChevronRight className="size-4" aria-hidden />
          </Link>
        </div>
        {people.length === 0 ? (
          <EmptyState title={t(`${team}.emptyTitle`)} description={t(`${team}.emptyHint`)} />
        ) : (
          <RosterGrid
            caption={`${t(`${team}.title`)}, ${range}`}
            personHeading={t(`${team}.person`)}
            days={week.days.map((iso) => ({
              iso,
              label: format.dateTime(noon(iso), { weekday: "short", day: "numeric" }),
              today: iso === week.today,
            }))}
            rows={week.people.map((p) => ({ id: p.id, label: p.name }))}
            cell={(personId, day) =>
              (byCell.get(`${personId}:${day}`) ?? []).map((e) => (
                <span
                  key={e.id}
                  data-entry={e.id}
                  data-status={e.status}
                  className="rounded-control flex items-start gap-1 border border-border bg-surface-raised p-1"
                >
                  <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5">
                    <Link
                      href={href(e)}
                      title={e.target.detail}
                      className="max-w-full truncate text-secondary font-medium text-primary"
                    >
                      {e.target.label}
                    </Link>
                    <span className="max-w-full truncate text-secondary text-text-muted">
                      {e.target.detail}
                    </span>
                    <Badge tone={TONE[e.status]}>{t(`statuses.${e.status}`)}</Badge>
                  </span>
                  {week.canManage && e.status === "planned" ? (
                    <IconButton
                      data-guide="roster.cancel"
                      size="sm"
                      variant="ghost"
                      label={t("cancelFor", { name: e.target.label })}
                      onClick={() => setCancelling(e)}
                    >
                      <X />
                    </IconButton>
                  ) : null}
                </span>
              ))
            }
          />
        )}
        {week.ownOnly ? (
          <p className="mt-3 text-secondary text-text-muted">{t("ownOnly")}</p>
        ) : null}
      </Card>
      {assigning && team === "maintenance" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setAssigning(false)}
          formId="roster-assign-visit"
          title={t("maintenance.assign")}
          intro={t("maintenance.assignIntro")}
          schema={assignVisitSchema}
          defaults={{ personId: null, elevatorId: null, day: week.today, note: "" }}
          fields={[
            {
              name: "personId",
              label: t("maintenance.person"),
              kind: "search",
              required: true,
              options: people,
            },
            {
              name: "elevatorId",
              label: t("maintenance.elevator"),
              kind: "search",
              required: true,
              options: targets,
            },
            { name: "day", label: t("day"), kind: "date", required: true },
            { name: "note", label: t("note"), kind: "textarea" },
          ]}
          action={actions.assign}
          success={t("maintenance.assigned")}
        />
      ) : null}
      {assigning && team === "installation" ? (
        <SchemaFormDrawer
          open
          onOpenChange={() => setAssigning(false)}
          formId="roster-assign-crew"
          title={t("installation.assign")}
          intro={t("installation.assignIntro")}
          schema={assignCrewFormSchema}
          defaults={{
            projectId: null,
            crew: [{ personId: null }],
            startOn: week.today,
            endOn: week.today,
            note: "",
          }}
          fields={[
            {
              name: "projectId",
              label: t("installation.project"),
              kind: "search",
              required: true,
              options: targets,
            },
            {
              name: "crew",
              label: t("installation.crew"),
              kind: "rows",
              rows: {
                fields: [
                  {
                    name: "personId",
                    label: t("installation.person"),
                    kind: "search",
                    required: true,
                    options: people,
                  },
                ],
                legend: (i) => t("installation.installerN", { n: i + 1 }),
                add: {
                  label: t("installation.addInstaller"),
                  removeLabel: t("installation.removeInstaller"),
                  row: { personId: null },
                  max: 20,
                },
              },
            },
            { name: "startOn", label: t("startOn"), kind: "date", required: true },
            { name: "endOn", label: t("endOn"), kind: "date", required: true },
            { name: "note", label: t("note"), kind: "textarea" },
          ]}
          action={actions.assign}
          success={t("installation.assigned")}
        />
      ) : null}
      <ConfirmDialog
        guideId="roster.cancel-yes"
        open={cancelling !== null}
        onOpenChange={(o) => !o && setCancelling(null)}
        title={cancelling ? t("cancelFor", { name: cancelling.target.label }) : t("cancel")}
        description={t("cancelDescription")}
        confirmLabel={t("cancelEntry")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          if (!cancelling) return;
          await run(
            () => actions.cancel({ id: cancelling.id, version: cancelling.version, reason }),
            t("cancelled"),
          );
          setCancelling(null);
        }}
      />
    </div>
  );
}
