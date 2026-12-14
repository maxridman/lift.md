"use client";

import { useTranslations } from "next-intl";

import type { ActionResult } from "@/platform/action";
import { Button, Card, DateText, EmptyState, StatusBadge, useActionRunner } from "@/ui";

import type { PrintJobWithPreview } from "../service/jobs";
import { LabelPicture } from "./label-preview";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** Labels shown per demo job; the rest are counted. */
const SHOWN_LABELS = 6;

/** Recent print jobs; the demo printer's come with pictures of the labels (ADR-072). */
export function PrintJobsCard({
  jobs,
  printerNames,
  cancel,
}: {
  jobs: readonly PrintJobWithPreview[];
  printerNames: ReadonlyMap<string, string>;
  cancel: Action;
}) {
  const t = useTranslations("printers.jobs");
  const run = useActionRunner();
  return (
    <Card title={t("title")} description={t("description")}>
      {jobs.length === 0 ? (
        <EmptyState title={t("empty")} />
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {jobs.map((job) => (
            <li key={job.id} className="flex flex-col gap-2 py-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <StatusBadge domain="printJob" status={job.status} />
                <span className="font-medium text-text">
                  {job.sourceModule === "printing.test"
                    ? t("testPrint")
                    : t("stickers", { count: job.labelCount })}
                </span>
                <span className="text-text-muted">{printerNames.get(job.printerId) ?? "—"}</span>
                <DateText value={job.createdAt} format="datetime" className="text-text-muted" />
                {job.status === "queued" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      void run(() => cancel({ id: job.id }), t("cancelled")).catch(() => undefined)
                    }
                  >
                    {t("cancel")}
                  </Button>
                ) : null}
              </div>
              {job.errorCode ? (
                <p className="text-text-muted">{t(`errors.${job.errorCode}`)}</p>
              ) : null}
              {job.status === "unknown" ? (
                <p className="text-text-muted">{t("unknownHint")}</p>
              ) : null}
              {job.preview && job.preview.length > 0 ? (
                <div className="flex flex-wrap gap-3">
                  {job.preview.slice(0, SHOWN_LABELS).map((label, i) => (
                    <LabelPicture
                      key={`${job.id}-${i}`}
                      label={label}
                      title={t("labelPicture", { n: i + 1 })}
                    />
                  ))}
                  {job.labelCount > SHOWN_LABELS ? (
                    <span className="self-center text-text-muted">
                      {t("more", { count: job.labelCount - SHOWN_LABELS })}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
