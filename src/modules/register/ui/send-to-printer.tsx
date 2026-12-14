"use client";

import { Send } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import type { JobStatus } from "@/modules/printing";
import type { LabelDrawing } from "@/ui";
import {
  Button,
  Dialog,
  EmptyState,
  Field,
  Select,
  Spinner,
  LabelPicture,
  StatusBadge,
  useActionRunner,
} from "@/ui";

import {
  printerChoicesAction,
  printJobStatusAction,
  sendQrLabelsToPrinterAction,
} from "../actions";

interface Choice {
  id: string;
  name: string;
  status: "online" | "offline" | "error";
}

type Filter = { elevatorIds: string[] } | { unprinted: true };

const POLL_MS = 2_000;
/** Stop watching after this long; the bell still reports a failure. */
const WATCH_MS = 3 * 60_000;
const ENDED: readonly JobStatus[] = ["done", "failed", "unknown", "cancelled"];

/**
 * "Send to QR Printer" (ADR-072): picks a label printer, sends the stickers as
 * one job and shows where it is until it ends. A failure also rings the bell.
 */
export function SendToPrinterButton({ filter, size }: { filter: Filter; size?: "sm" }) {
  const t = useTranslations("register.qr.printer");
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [printerId, setPrinterId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [job, setJob] = useState<{
    id: string;
    status: JobStatus;
    started: number;
    labels?: number;
    preview?: readonly LabelDrawing[] | null;
  } | null>(null);
  /** Bumped after every status check, so a failed check still schedules the next one. */
  const [polls, setPolls] = useState(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    printerChoicesAction()
      .then((result) => {
        if (!live) return;
        const list = result.ok ? result.data : [];
        setChoices(list);
        setPrinterId((current) =>
          current && list.some((p) => p.id === current)
            ? current
            : ((list.find((p) => p.status === "online") ?? list[0])?.id ?? null),
        );
      })
      .catch(() => live && setChoices([]));
    return () => {
      live = false;
    };
  }, [open]);

  useEffect(() => {
    if (!job || ENDED.includes(job.status) || Date.now() - job.started > WATCH_MS) return;
    const timer = setTimeout(() => {
      printJobStatusAction({ id: job.id })
        .then((result) => {
          if (result.ok)
            setJob((j) =>
              j && j.id === job.id
                ? {
                    ...j,
                    status: result.data.status,
                    labels: result.data.labelCount,
                    preview: result.data.preview,
                  }
                : j,
            );
        })
        .catch(() => undefined)
        .finally(() => setPolls((n) => n + 1));
    }, POLL_MS);
    return () => clearTimeout(timer);
  }, [job, polls]);

  const send = async () => {
    if (!printerId) return;
    setSending(true);
    try {
      // A refused send is reported by `run` and keeps the dialog open.
      const sent = await run(
        () => sendQrLabelsToPrinterAction({ printerId, filter }),
        t("sent"),
      ).catch(() => null);
      if (!sent) return;
      setJob({ id: sent.jobId, status: "queued", started: Date.now() });
      setOpen(false);
    } finally {
      setSending(false);
    }
  };

  const preview = job?.preview ?? [];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button variant="secondary" size={size} iconLeft={<Send />} onClick={() => setOpen(true)}>
          {t("send")}
        </Button>
        {job ? (
          <span aria-live="polite">
            <StatusBadge domain="printJob" status={job.status} size="sm" />
          </span>
        ) : null}
      </div>
      {preview.length > 0 ? (
        // What came out of the printer, right where it was sent (Max, 2026-12-14).
        <div className="flex flex-wrap items-center gap-3">
          {preview.map((label, i) => (
            <LabelPicture key={i} label={label} title={t("labelPicture", { n: i + 1 })} />
          ))}
          {(job?.labels ?? 0) > preview.length ? (
            <span className="text-text-muted">
              {t("more", { count: (job?.labels ?? 0) - preview.length })}
            </span>
          ) : null}
        </div>
      ) : null}
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("title")}
        description={t("description")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("close")}
            </Button>
            <Button
              iconLeft={<Send />}
              loading={sending}
              disabled={!printerId}
              onClick={() => void send()}
            >
              {t("send")}
            </Button>
          </>
        }
      >
        {choices === null ? (
          <Spinner />
        ) : choices.length === 0 ? (
          <EmptyState title={t("none")} description={t("noneHint")} />
        ) : (
          <Field label={t("printer")}>
            <Select
              value={printerId}
              onChange={setPrinterId}
              options={choices.map((p) => ({
                value: p.id,
                label: `${p.name} (${t(`states.${p.status}`)})`,
              }))}
            />
          </Field>
        )}
      </Dialog>
    </div>
  );
}
