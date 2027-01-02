"use client";

import { FilePen, Lock, LockOpen, Split } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatMonth, type UiLocale } from "@/platform/dates";
import { Button, ConfirmDialog, useActionRunner } from "@/ui";

import { type CloseBlockers, closeBlocked } from "../close-blockers";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * Closing and reopening a month and starting a correction (M2 phase 9,
 * ADR-025). Each asks first; reopening and correcting need a reason, which
 * the audit log keeps.
 */
export function CloseMonthButton({
  month,
  blockers,
  close,
}: {
  month: string;
  blockers: CloseBlockers;
  close: Action;
}) {
  const t = useTranslations("billing.close");
  const locale = useLocale() as UiLocale;
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  const blocked = closeBlocked(blockers);
  return (
    <>
      <Button
        data-guide="period.close"
        variant="secondary"
        iconLeft={<Lock />}
        disabled={blocked}
        title={blocked ? t("blocked") : undefined}
        onClick={() => setOpen(true)}
      >
        {t("action")}
      </Button>
      <ConfirmDialog
        guideId="period.close-yes"
        open={open}
        onOpenChange={setOpen}
        title={t("title", { month: formatMonth(month, locale) })}
        description={t("description")}
        confirmLabel={t("confirm")}
        onConfirm={async () => {
          await run(() => close({ month }), t("done"));
        }}
      />
    </>
  );
}

export function ReopenMonthButton({ month, reopen }: { month: string; reopen: Action }) {
  const t = useTranslations("billing.reopen");
  const locale = useLocale() as UiLocale;
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" iconLeft={<LockOpen />} onClick={() => setOpen(true)}>
        {t("action")}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title={t("title", { month: formatMonth(month, locale) })}
        description={t("description")}
        confirmLabel={t("confirm")}
        requireReason
        onConfirm={async (reason) => {
          await run(() => reopen({ month, reason }), t("done"));
        }}
      />
    </>
  );
}

export function CorrectButton({ statementId, correct }: { statementId: string; correct: Action }) {
  const t = useTranslations("billing.correct");
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-guide="statement.correct"
        variant="secondary"
        iconLeft={<FilePen />}
        onClick={() => setOpen(true)}
      >
        {t("action")}
      </Button>
      <ConfirmDialog
        guideId="statement.correct-yes"
        open={open}
        onOpenChange={setOpen}
        title={t("title")}
        description={t("description")}
        confirmLabel={t("confirm")}
        requireReason
        onConfirm={async (reason) => {
          await run(() => correct({ statementId, reason }), t("done"));
        }}
      />
    </>
  );
}

/** Splits an approved act over several addresses into one per address (ADR-115). */
export function SplitButton({ statementId, split }: { statementId: string; split: Action }) {
  const t = useTranslations("billing.split");
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" iconLeft={<Split />} onClick={() => setOpen(true)}>
        {t("action")}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        tone="danger"
        title={t("title")}
        description={t("description")}
        confirmLabel={t("confirm")}
        requireReason
        onConfirm={async (reason) => {
          await run(() => split({ statementId, reason }), t("done"));
        }}
      />
    </>
  );
}
