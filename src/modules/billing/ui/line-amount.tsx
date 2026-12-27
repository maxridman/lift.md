"use client";

import { Pencil, Undo2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import { Button, ConfirmDialog, MoneyText, SchemaFormDrawer, useActionRunner } from "@/ui";

import { changeLineAmountSchema } from "../schemas";
import type { StatementLineView } from "../service/statements";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/**
 * Changes one elevator's fee line on a draft (ADR-104): for this month only,
 * or (with `register.fee.write`) the contract's fee from this month on. The
 * drawer says what each choice does before the accountant saves. On a quarter's
 * statement (ADR-113) the amount is the quarter's; the fee is changed on the contract.
 */
export function ChangeAmountButton({
  statementId,
  line,
  canSetFee,
  quarterly = false,
  change,
}: {
  statementId: string;
  line: StatementLineView;
  canSetFee: boolean;
  quarterly?: boolean;
  change: Action;
}) {
  const t = useTranslations("billing.lineAmount");
  const [open, setOpen] = useState(false);
  const label = t("change", { code: line.elevatorCode ?? line.lineNo });
  const scopes = canSetFee ? (["month", "onward"] as const) : (["month"] as const);
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
        data-guide="billing.change-amount"
      >
        <Pencil />
      </Button>
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="line-amount"
          title={t("title")}
          description={line.elevatorCode ?? undefined}
          schema={changeLineAmountSchema}
          defaults={{
            statementId,
            contractUnitId: line.sourceId,
            scope: "month",
            amountBani: null,
            reason: "",
          }}
          fields={[
            ...(quarterly
              ? []
              : [
                  {
                    name: "scope",
                    label: t("scope"),
                    kind: "select" as const,
                    required: true,
                    options: scopes.map((s) => ({ value: s, label: t(`scopes.${s}`) })),
                  },
                ]),
            {
              name: "amountBani",
              label: t("amount"),
              kind: "money",
              required: true,
              hint: t(quarterly ? "amountHintQuarter" : "amountHint"),
            },
            { name: "reason", label: t("reason"), kind: "textarea", required: true },
          ]}
          summary={(values) => (
            <div className="flex flex-col gap-2">
              <p>
                {t("now")} <MoneyText bani={line.netBani} className="font-semibold" />
                {line.monthlyFeeBani !== null ? (
                  <>
                    {" · "}
                    {t("fee")} <MoneyText bani={line.monthlyFeeBani} className="font-semibold" />
                  </>
                ) : null}
              </p>
              <p className="text-text-muted">
                {t(
                  quarterly
                    ? "effect.quarter"
                    : values.scope === "onward"
                      ? "effect.onward"
                      : "effect.month",
                )}
              </p>
            </div>
          )}
          action={change}
          success={t("changed")}
        />
      ) : null}
    </>
  );
}

/** Back to the computed amount, for a line whose amount was set by hand. */
export function ResetAmountButton({
  statementId,
  line,
  reset,
}: {
  statementId: string;
  line: StatementLineView;
  reset: Action;
}) {
  const t = useTranslations("billing.lineAmount");
  const run = useActionRunner();
  const [open, setOpen] = useState(false);
  const label = t("reset", { code: line.elevatorCode ?? line.lineNo });
  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        <Undo2 />
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("resetTitle")}
        description={t("resetDescription")}
        confirmLabel={t("resetConfirm")}
        requireReason
        onConfirm={async (reason) => {
          await run(
            () => reset({ statementId, contractUnitId: line.sourceId, reason }),
            t("resetDone"),
          );
        }}
      />
    </>
  );
}
