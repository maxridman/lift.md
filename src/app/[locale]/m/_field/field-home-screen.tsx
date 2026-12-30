"use client";

import type { ReactNode } from "react";

import { ChevronRight, LayoutDashboard, MapPinned } from "lucide-react";
import { useTranslations } from "next-intl";

import { Link } from "@/i18n/navigation";
import { PushOffer } from "@/modules/notifications/ui/push-offer";
import { Alert, Badge, Button, buttonVariants, Card, EmptyState, FieldLayout, Input } from "@/ui";
import { brand } from "@/ui/brand";

import { FieldAccountMenu } from "./field-account-menu";
import { InstallHint } from "./install-hint";
import { ScanButton } from "./scan-button";

export interface FieldLift {
  id: string;
  code: string;
  label: string;
  stopped: boolean;
  /** Part requests waiting for the office. */
  parts: number;
  /** Its UPS is due for a full discharge (ADR-118). */
  upsDue?: boolean;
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
 * App open. Scan a sticker, or search by code, address or client; the lifts
 * needing attention (stopped, a part request waiting, a UPS discharge due);
 * my open project tasks. Sections the user has no permission for are left out.
 */
export function FieldHomeScreen({
  origins,
  missingCode,
  query = "",
  found = null,
  lifts,
  moreLifts,
  tasks,
  nearby = false,
  account = null,
  news = null,
  pushKey = null,
}: {
  /** Offers push notifications (ADR-119); null when the server has no keys. */
  pushKey?: string | null;
  /** The "What's new" card (News, ADR-100), built by the page. */
  news?: ReactNode;
  /** The signed-in user's menu; `fullCrm` for office roles (not technicians); Help and Suggest by permission. */
  account?: {
    name: string;
    image?: string;
    fullCrm: boolean;
    help?: boolean;
    suggest?: boolean;
  } | null;
  origins: readonly string[];
  /** The search text that found nothing. */
  missingCode: string | null;
  /** The last search text, kept in the box. */
  query?: string;
  /** Several lifts matched the search. */
  found?: FieldLift[] | null;
  lifts: FieldLift[] | null;
  moreLifts: number;
  tasks: FieldTask[] | null;
  /** Shows "Lifts near me" (register.map.read, ADR-071). */
  nearby?: boolean;
}) {
  const t = useTranslations("field");
  return (
    <FieldLayout
      title={brand.appName}
      subtitle={t("homeSubtitle")}
      headerActions={account ? <FieldAccountMenu {...account} /> : null}
    >
      <PushOffer publicKey={pushKey} />
      <InstallHint iosSteps={pushKey === null} />
      <Card>
        <div className="flex flex-col gap-3">
          <ScanButton origins={origins} />
          <form action="" method="get" className="flex items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-secondary text-text-muted">
              {t("liftSearch")}
              <Input
                name="lift"
                type="search"
                defaultValue={query}
                placeholder={t("liftSearchHint")}
                autoComplete="off"
                inputMode="search"
                maxLength={100}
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
          {found ? (
            <section aria-label={t("searchResults")} className="flex flex-col gap-1">
              <h2 className="text-label font-medium text-text">{t("searchResults")}</h2>
              <LiftList lifts={found} />
            </section>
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
        <Card title={t("attention")}>
          {lifts.length === 0 ? (
            <EmptyState title={t("attentionEmpty")} />
          ) : (
            <LiftList lifts={lifts} />
          )}
          {moreLifts > 0 ? (
            <p className="mt-2 text-secondary text-text-muted">
              {t("moreLifts", { count: moreLifts })}
            </p>
          ) : null}
        </Card>
      ) : null}

      {news}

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
      {/* Max 2026-12-19: office roles reach the whole CRM in one tap; technicians stay here. */}
      {account?.fullCrm ? (
        <Link href="/" className={buttonVariants({ variant: "ghost", size: "lg" })}>
          <LayoutDashboard aria-hidden />
          {t("fullCrm")}
        </Link>
      ) : null}
    </FieldLayout>
  );
}

function LiftList({ lifts }: { lifts: readonly FieldLift[] }) {
  const t = useTranslations("field");
  return (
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
            {lift.parts > 0 ? (
              <Badge tone="warning">{t("partRequests", { count: lift.parts })}</Badge>
            ) : null}
            {lift.upsDue ? <Badge tone="warning">{t("upsDue")}</Badge> : null}
            <ChevronRight aria-hidden className="size-4 shrink-0 text-text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}
