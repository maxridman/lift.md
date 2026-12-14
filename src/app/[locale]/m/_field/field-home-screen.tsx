"use client";

import { ChevronRight, MapPinned } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { Alert, Badge, Button, buttonVariants, Card, EmptyState, FieldLayout, Input } from "@/ui";
import { brand } from "@/ui/brand";

import { InstallHint } from "./install-hint";
import { ScanButton } from "./scan-button";

export interface FieldLift {
  id: string;
  code: string;
  label: string;
  stopped: boolean;
}

export interface FieldTask {
  id: string;
  projectId: string;
  projectNumber: string;
  title: string;
  dueOn: string | null;
}

/**
 * The field home (ADR-066): where the home-screen app and the Telegram Mini
 * App open. Scan a sticker or type a lift code; my assigned lifts (a stopped
 * one is marked); my open project tasks. Sections the user has no
 * permission for are left out.
 */
export function FieldHomeScreen({
  origins,
  missingCode,
  lifts,
  moreLifts,
  tasks,
  nearby = false,
}: {
  origins: readonly string[];
  missingCode: string | null;
  lifts: FieldLift[] | null;
  moreLifts: number;
  tasks: FieldTask[] | null;
  /** Shows "Lifts near me" (register.map.read, ADR-071). */
  nearby?: boolean;
}) {
  const t = useTranslations("field");
  return (
    <FieldLayout title={brand.appName} subtitle={t("homeSubtitle")}>
      <InstallHint />
      <Card>
        <div className="flex flex-col gap-3">
          <ScanButton origins={origins} />
          <form action="" method="get" className="flex items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-secondary text-text-muted">
              {t("liftCode")}
              <Input
                name="lift"
                placeholder={t("liftCodeHint")}
                autoComplete="off"
                autoCapitalize="characters"
                inputMode="text"
                maxLength={20}
                required
              />
            </label>
            <Button type="submit" variant="secondary">
              {t("openLift")}
            </Button>
          </form>
          {missingCode ? (
            <Alert tone="warning">{t("liftNotFound", { code: missingCode })}</Alert>
          ) : null}
          {nearby ? (
            <Link href="/m/map" className={buttonVariants({ variant: "secondary", size: "lg" })}>
              <MapPinned aria-hidden />
              {t("nearMe")}
            </Link>
          ) : null}
        </div>
      </Card>

      {lifts ? (
        <Card title={t("myLifts")}>
          {lifts.length === 0 ? (
            <EmptyState title={t("myLiftsEmpty")} />
          ) : (
            <ul className="-mx-2 flex flex-col">
              {lifts.map((lift) => (
                <li key={lift.id}>
                  <Link
                    href={`/m/elevators/${lift.id}`}
                    className="focus-visible:outline-focus flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-surface-hover focus-visible:outline-2"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="font-medium text-text">{lift.code}</span>
                      <span className="truncate text-secondary text-text-muted">{lift.label}</span>
                    </span>
                    {lift.stopped ? <Badge tone="danger">{t("stopped")}</Badge> : null}
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {moreLifts > 0 ? (
            <p className="mt-2 text-secondary text-text-muted">
              {t("moreLifts", { count: moreLifts })}
            </p>
          ) : null}
        </Card>
      ) : null}

      {tasks ? (
        <Card title={t("myTasks")}>
          {tasks.length === 0 ? (
            <EmptyState title={t("myTasksEmpty")} />
          ) : (
            <ul className="-mx-2 flex flex-col">
              {tasks.map((task) => (
                <li key={task.id}>
                  <Link
                    href={`/projects/${task.projectId}?task=${task.id}`}
                    className="focus-visible:outline-focus flex min-h-12 items-center gap-3 rounded-md px-2 py-2 hover:bg-surface-hover focus-visible:outline-2"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate font-medium text-text">{task.title}</span>
                      <span className="text-secondary text-text-muted">
                        {task.projectNumber}
                        {task.dueOn ? ` · ${t("due", { date: task.dueOn })}` : ""}
                      </span>
                    </span>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      ) : null}
    </FieldLayout>
  );
}
