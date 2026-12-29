"use client";

import { FileCheck } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { formatDate, formatMonth, type UiLocale } from "@/platform/dates";
import { Button, ConfirmDialog, useActionRunner, useIdempotencyKey, useToast } from "@/ui";

import type { ApprovalResult } from "../service/approve";

type Approve = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * Approves a month's ready drafts, or one statement (M2 phase 8). Approval
 * numbers the statements and freezes them, so it asks first and sends an
 * idempotency key: a double click approves once. Statements the service
 * refused (changed inputs, blocking warnings) are reported in a second toast.
 */
export function ApproveButton({
  month,
  statementIds,
  count,
  issueDate,
  approve,
  variant = "primary",
}: {
  month: string;
  statementIds?: string[];
  /** Drafts the confirmation talks about. */
  count: number;
  issueDate: string;
  approve: Approve;
  variant?: "primary" | "secondary";
}) {
  const t = useTranslations("billing.approve");
  const locale = useLocale() as UiLocale;
  const run = useActionRunner();
  const toast = useToast();
  const key = useIdempotencyKey();
  const [open, setOpen] = useState(false);

  const onConfirm = async () => {
    const values = key.withKey({ month, ...(statementIds ? { statementIds } : {}) });
    const result = (await run(() => approve(values), t("done"))) as ApprovalResult;
    key.renew();
    if (result.refused.length > 0) {
      toast.add({
        tone: "warning",
        title: t("refused", { count: result.refused.length }),
        description: t(
          result.refused.some((r) => r.reason === "open_edits")
            ? "refusedOpenEdits"
            : result.refused.some((r) => r.reason === "open_items")
              ? "refusedOpenItems"
              : "refusedHint",
        ),
      });
    }
  };

  return (
    <>
      <Button
        variant={variant}
        iconLeft={<FileCheck />}
        onClick={() => setOpen(true)}
        data-guide="billing.approve"
      >
        {statementIds ? t("one") : t("all", { count })}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={
          statementIds ? t("oneTitle") : t("allTitle", { count, month: formatMonth(month, locale) })
        }
        description={t("description", { date: formatDate(issueDate) })}
        confirmLabel={t("confirm")}
        guideId="billing.approve-yes"
        onConfirm={onConfirm}
      />
    </>
  );
}
