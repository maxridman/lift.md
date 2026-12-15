"use client";

import { useTranslations } from "next-intl";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  DateText,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  MoneyText,
  useActionRunner,
} from "@/ui";

import { STEP_STATUSES, type StepKind, type StepStatus } from "../engine/configuration";

/*
 * Configuration steps and the prepayment (CRM revision 2 PR B, ADR-080):
 * Shaft Construction and Installation Design with their status, and how much
 * of the prepayment is paid. Project managers change a step's status.
 */

export interface StepView {
  kind: StepKind;
  status: StepStatus;
  version: number;
  updatedBy: string | null;
  updatedAt: string | null;
}

export interface PrepaymentView {
  requiredBani: bigint;
  paidBani: bigint;
}

const TONE: Record<StepStatus, BadgeTone> = {
  not_started: "neutral",
  in_progress: "info",
  done: "success",
};

export function ConfigurationCard({
  projectId,
  steps,
  prepayment,
  canManage,
  showAmounts = false,
  open,
  setStep,
}: {
  projectId: string;
  steps: StepView[];
  /** Undefined: the project has no sales contract. Null: nothing is due on signing. */
  prepayment?: PrepaymentView | null;
  canManage: boolean;
  /** Amounts show only to readers of billing or sales contracts; others see paid or not. */
  showAmounts?: boolean;
  open: boolean;
  setStep: (values: unknown) => Promise<ActionResult<unknown>>;
}) {
  const t = useTranslations("projects.configuration");
  const run = useActionRunner();
  const paid = prepayment ? prepayment.paidBani >= prepayment.requiredBani : true;

  return (
    <Card title={t("title")} className="mb-6">
      <ul className="flex flex-col gap-3">
        {steps.map((s) => (
          <li key={s.kind} className="flex flex-wrap items-center gap-3">
            <span className="min-w-48 text-body font-medium text-text">{t(`steps.${s.kind}`)}</span>
            <Badge tone={TONE[s.status]}>{t(`statuses.${s.status}`)}</Badge>
            {s.updatedAt ? (
              <span className="text-secondary text-text-muted">
                {s.updatedBy ?? "—"} · <DateText value={s.updatedAt} />
              </span>
            ) : null}
            {canManage && open ? (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button size="sm" variant="secondary">
                      {t("change")}
                    </Button>
                  }
                />
                <DropdownMenuContent>
                  {STEP_STATUSES.filter((x) => x !== s.status).map((status) => (
                    <DropdownMenuItem
                      key={status}
                      onClick={() =>
                        void run(
                          () => setStep({ projectId, kind: s.kind, status, version: s.version }),
                          t("saved"),
                        ).catch(() => undefined)
                      }
                    >
                      {t(`statuses.${status}`)}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </li>
        ))}
        {prepayment === undefined ? null : (
          <li className="flex flex-wrap items-center gap-3">
            <span className="min-w-48 text-body font-medium text-text">{t("prepayment")}</span>
            {prepayment ? (
              <>
                <Badge tone={paid ? "success" : "warning"}>
                  {paid ? t("prepaymentPaid") : t("prepaymentUnpaid")}
                </Badge>
                {showAmounts ? (
                  <span className="text-secondary text-text-muted">
                    <MoneyText bani={prepayment.paidBani} /> {t("of")}{" "}
                    <MoneyText bani={prepayment.requiredBani} />
                  </span>
                ) : null}
              </>
            ) : (
              <span className="text-secondary text-text-muted">{t("noPrepayment")}</span>
            )}
          </li>
        )}
      </ul>
      <p className="mt-3 text-secondary text-text-muted">{t("designRule")}</p>
    </Card>
  );
}
