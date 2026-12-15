"use client";

import { Check, OctagonAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import { Badge, Button, Card, ConfirmDialog, DateText, Icon, useActionRunner } from "@/ui";

/** One open launch blocker as the project page shows it (ADR-090). */
export interface LaunchBlockerView {
  id: string;
  kind: string;
  summary: string | null;
  reportedAt: string;
  senderName: string | null;
  confirmed: boolean;
}

/**
 * Problems installers reported from Telegram that stop the elevator's launch
 * (CRM revision 2 T3, ADR-090). Shown above the project's tabs while any is
 * open; Solved takes one off (with the installation review right).
 */
export function LaunchBlockersCard({
  blockers,
  solve,
}: {
  blockers: readonly LaunchBlockerView[];
  solve?: (values: unknown) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("telegram.blockers");
  const run = useActionRunner();
  const [solving, setSolving] = useState<LaunchBlockerView | null>(null);
  if (blockers.length === 0) return null;
  return (
    <Card
      title={
        <span className="inline-flex items-center gap-2 text-danger">
          <Icon icon={OctagonAlert} />
          {t("title")}
        </span>
      }
      description={t("description")}
      aria-label={t("title")}
      data-testid="launch-blockers"
    >
      <ul className="flex flex-col divide-y divide-border">
        {blockers.map((b) => (
          <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
            <Badge tone="danger">{t(b.kind === "part" ? "part" : "other")}</Badge>
            <Link
              href="/projects/queries"
              className="min-w-0 flex-1 truncate text-text hover:text-primary hover:underline"
            >
              {b.summary ?? "—"}
            </Link>
            {b.senderName ? (
              <span className="text-secondary text-text-muted">
                {t("reportedBy", { name: b.senderName })}
              </span>
            ) : null}
            <span className="text-secondary text-text-muted">
              <DateText value={b.reportedAt} format="datetime" />
            </span>
            {b.confirmed ? <Badge tone="info">{t("confirmed")}</Badge> : null}
            {solve ? (
              <Button
                size="sm"
                variant="secondary"
                iconLeft={<Check />}
                onClick={() => setSolving(b)}
              >
                {t("solve")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={solving !== null}
        onOpenChange={(o) => {
          if (!o) setSolving(null);
        }}
        title={t("solveTitle")}
        description={t("solveDescription")}
        confirmLabel={t("solve")}
        onConfirm={async () => {
          if (!solving || !solve) return;
          const { id } = solving;
          await run(() => solve({ id }), t("solved"));
        }}
      />
    </Card>
  );
}
