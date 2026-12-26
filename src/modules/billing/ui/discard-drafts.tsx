"use client";

import { Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatMonth, type UiLocale } from "@/platform/dates";
import { Button, ConfirmDialog, useActionRunner } from "@/ui";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** Asks before deleting drafts (ADR-104): a month's, the ticked ones' or one statement's. */
export function DiscardDraftsDialog({
  open,
  onOpenChange,
  month,
  statementIds,
  count,
  discard,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  month: string;
  /** Left out for every draft of the month. */
  statementIds?: string[];
  count: number;
  discard: Action;
}) {
  const t = useTranslations("billing.discard");
  const locale = useLocale() as UiLocale;
  const run = useActionRunner();
  return (
    <ConfirmDialog
      guideId="drafts.delete-yes"
      open={open}
      onOpenChange={onOpenChange}
      tone="danger"
      title={t("title", { count, month: formatMonth(month, locale) })}
      description={t("description")}
      confirmLabel={t("confirm")}
      requireReason
      onConfirm={async (reason) => {
        await run(
          () => discard({ month, ...(statementIds ? { statementIds } : {}), reason }),
          t("done"),
        );
      }}
    />
  );
}

export function DiscardDraftsButton({
  month,
  statementIds,
  count,
  discard,
}: {
  month: string;
  statementIds?: string[];
  count: number;
  discard: Action;
}) {
  const t = useTranslations("billing.discard");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        data-guide="drafts.delete"
        variant="secondary"
        iconLeft={<Trash2 />}
        onClick={() => setOpen(true)}
      >
        {statementIds ? t("one") : t("all")}
      </Button>
      <DiscardDraftsDialog
        open={open}
        onOpenChange={setOpen}
        month={month}
        statementIds={statementIds}
        count={count}
        discard={discard}
      />
    </>
  );
}
