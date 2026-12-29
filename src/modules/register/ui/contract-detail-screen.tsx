"use client";

import { Ban, CalendarX, Pencil, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { Link } from "@/i18n/navigation";
import type { ActionResult } from "@/platform/action";
import {
  Button,
  buttonVariants,
  Card,
  ConfirmDialog,
  DateText,
  DescriptionList,
  EmptyState,
  MoneyText,
  PageHeader,
  StatusBadge,
  usePermissions,
  SchemaFormDrawer,
  useActionRunner,
  SortTh,
  useRowSort,
} from "@/ui";

import {
  attachElevatorSchema,
  endCoverageSchema,
  setMonthlyFeeSchema,
  terminateContractSchema,
  updateContractSchema,
} from "../schemas";
import type { ContractDetail } from "../service/queries";
import { contractFields } from "./client-fields";
import { StatementCycleItem } from "./statement-cycle-item";

type Unit = ContractDetail["units"][number];
type Open =
  | { kind: "edit" }
  | { kind: "terminate" }
  | { kind: "attach" }
  | { kind: "fee"; unit: Unit }
  | { kind: "end"; unit: Unit }
  | { kind: "cancel"; unit: Unit }
  | null;

const linkClass = "font-medium text-text numeric underline underline-offset-4 hover:text-primary";

/** The stored idle-fee parameters, read defensively (jsonb from the database). */
function idleParams(params: Record<string, unknown>) {
  const perDay = String(params.perDayBani ?? "");
  const threshold = Number(params.thresholdDays);
  return {
    perDayBani: /^[0-9]{1,15}$/.test(perDay) ? BigInt(perDay) : null,
    thresholdDays: Number.isInteger(threshold) ? threshold : null,
  };
}

/** Contract fields an act shows or bills by. */
const ON_ACTS = new Set([
  "number",
  "idleFeePolicy",
  "idleFeeParams.perDayBani",
  "idleFeeParams.thresholdDays",
]);

type Action<T> = (values: unknown) => Promise<ActionResult<T>>;
export interface ContractActions {
  setMonthlyFee: Action<void>;
  attachElevator: Action<{ id: string }>;
  endCoverage: Action<void>;
  cancelUnit: Action<void>;
  terminateContract: Action<void>;
  setStatementCycle: Action<void>;
  updateContract: Action<void>;
}

/** A contract with its covered elevators and their monthly fee periods. */
export function ContractDetailScreen({
  contract: k,
  candidates,
  today,
  actions,
  viaActs = false,
}: {
  contract: ContractDetail;
  /** The client's elevators, for "add an elevator". */
  candidates: { id: string; value: string; label: string; hint: string }[];
  today: string;
  /** App-level actions: fee and coverage changes need billing's period lock (ADR-025). */
  actions: ContractActions;
  /** An act bills it: number, fees and elevators change on the act, with approval (ADR-114). */
  viaActs?: boolean;
}) {
  const t = useTranslations("register");
  const tn = useTranslations("nav");
  const permissions = usePermissions();
  const run = useActionRunner();
  const [open, setOpen] = useState<Open>(null);
  const close = (next: boolean) => (next ? undefined : setOpen(null));
  const live = k.status !== "terminated";
  const canWrite = live && permissions.has("register.contract.write");
  const canCover = canWrite && !viaActs;
  const canFee = live && !viaActs && permissions.has("register.fee.write");
  const covered = new Set(k.units.map((u) => u.elevatorId));
  const params = idleParams(k.idleFeeParams);

  return (
    <>
      <PageHeader
        title={t("contract.titleNumber", { number: k.number })}
        status={<StatusBadge domain="contract" status={k.status} size="md" />}
        breadcrumbs={[
          { label: tn("groupRegister") },
          { label: t("clients.title"), href: "/register/clients" },
          { label: k.clientName, href: `/register/clients/${k.clientId}` },
          { label: k.number },
        ]}
        meta={
          <>
            <span>{t(`contract.kinds.${k.kind}`)}</span>
            <span>
              <Range from={k.validFrom} until={k.validUntil} />
            </span>
          </>
        }
        actions={
          canWrite ? (
            <>
              <Button
                variant="secondary"
                iconLeft={<Ban />}
                onClick={() => setOpen({ kind: "terminate" })}
              >
                {t("contract.terminate")}
              </Button>
              <Button
                variant="secondary"
                iconLeft={<Pencil />}
                onClick={() => setOpen({ kind: "edit" })}
              >
                {t("form.edit")}
              </Button>
            </>
          ) : undefined
        }
      />
      <Card title={t("contract.details")}>
        <DescriptionList
          columns={2}
          items={[
            {
              label: t("elevator.client"),
              value: (
                <Link href={`/register/clients/${k.clientId}`} className={linkClass}>
                  {k.clientName}
                </Link>
              ),
            },
            { label: t("contract.signedOn"), value: <DateText value={k.signedOn} /> },
            {
              label: t("contract.paymentTermsDays"),
              value: t("contract.days", { count: k.paymentTermsDays }),
            },
            ...(k.kind === "servicing"
              ? [
                  {
                    label: t("contract.cycle.title"),
                    value: (
                      <StatementCycleItem
                        contractId={k.id}
                        periods={k.quarterlyPeriods}
                        today={today}
                        change={canWrite ? actions.setStatementCycle : undefined}
                      />
                    ),
                  },
                ]
              : []),
            {
              label: t("contract.idleFeePolicy"),
              value: (
                <>
                  {t(`contract.policies.${k.idleFeePolicy}`)}
                  {params.perDayBani !== null ? (
                    <>
                      {" · "}
                      <MoneyText bani={params.perDayBani} />
                    </>
                  ) : null}
                  {params.thresholdDays !== null
                    ? ` · ${t("contract.days", { count: params.thresholdDays })}`
                    : null}
                </>
              ),
            },
          ]}
        />
      </Card>
      <Card
        padding="none"
        title={t("contract.units")}
        description={
          !k.feesVisible
            ? t("fee.hidden")
            : viaActs && live
              ? t("contract.changedOnActs")
              : undefined
        }
        actions={
          viaActs && live && permissions.has("billing.act_edit.write") ? (
            <Link
              href="/billing/acts"
              className={buttonVariants({ variant: "secondary", size: "sm" })}
            >
              {t("contract.editOnActs")}
            </Link>
          ) : canCover ? (
            <Button
              data-guide="contracts.attach"
              size="sm"
              iconLeft={<Plus />}
              onClick={() => setOpen({ kind: "attach" })}
            >
              {t("contract.attach")}
            </Button>
          ) : undefined
        }
      >
        {k.units.length === 0 ? (
          <EmptyState title={t("contract.noUnits")} description={t("contract.noUnitsHint")} />
        ) : (
          <ul className="mt-3 divide-y divide-border border-t border-border">
            {k.units.map((u) => (
              <li key={u.id} className="flex flex-col gap-2 px-card py-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <Link href={`/register/elevators/${u.elevatorId}`} className={linkClass}>
                      {u.internalCode}
                    </Link>
                    <span className="text-secondary text-text-muted">
                      {t("contract.coverage")}:{" "}
                      <Range from={u.coverageFrom} until={u.coverageUntil} />
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canFee ? (
                      <Button
                        data-guide="contracts.fee"
                        size="sm"
                        variant="secondary"
                        onClick={() => setOpen({ kind: "fee", unit: u })}
                      >
                        {t("fee.set")}
                      </Button>
                    ) : null}
                    {canCover ? (
                      <>
                        <Button
                          data-guide="contracts.end"
                          size="sm"
                          variant="ghost"
                          iconLeft={<CalendarX />}
                          onClick={() => setOpen({ kind: "end", unit: u })}
                        >
                          {t("contract.endCoverage")}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setOpen({ kind: "cancel", unit: u })}
                        >
                          {t("contract.cancelUnit")}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                {k.feesVisible ? (
                  u.fees.length === 0 ? (
                    <span className="text-secondary text-warning">{t("fee.none")}</span>
                  ) : (
                    <FeePeriods code={u.internalCode} fees={u.fees} />
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      {open?.kind === "edit" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="edit-contract"
          title={t("contract.edit")}
          schema={updateContractSchema}
          defaults={{
            contractId: k.id,
            number: k.number,
            signedOn: k.signedOn,
            paymentTermsDays: k.paymentTermsDays,
            idleFeePolicy: k.idleFeePolicy,
            idleFeeParams: idleParams(k.idleFeeParams),
          }}
          intro={viaActs ? t("contract.changedOnActs") : undefined}
          fields={contractFields(t, false).filter((f) => !viaActs || !ON_ACTS.has(f.name))}
          action={actions.updateContract}
          success={t("contract.saved")}
        />
      ) : null}
      {open?.kind === "terminate" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="terminate-contract"
          title={t("contract.terminate")}
          intro={t("contract.terminateIntro")}
          submitLabel={t("contract.terminate")}
          schema={terminateContractSchema}
          defaults={{ contractId: k.id, lastDay: today, reason: "" }}
          fields={[
            { name: "lastDay", label: t("contract.lastDay"), kind: "date", required: true },
            { name: "reason", label: t("form.reason"), kind: "textarea", required: true },
          ]}
          action={actions.terminateContract}
          success={t("contract.terminated")}
        />
      ) : null}
      {open?.kind === "attach" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="attach-elevator"
          title={t("contract.attach")}
          schema={attachElevatorSchema}
          defaults={{
            contractId: k.id,
            elevatorId: null,
            coverageFrom: k.validFrom > today ? k.validFrom : today,
            coverageUntil: k.validUntil,
          }}
          fields={[
            {
              name: "elevatorId",
              label: t("contract.elevator"),
              kind: "search",
              required: true,
              hint: candidates.length === 0 ? t("contract.noCandidates") : undefined,
              options: candidates.filter((c) => !covered.has(c.id)),
            },
            {
              name: "coverageFrom",
              label: t("contract.coverageFrom"),
              kind: "date",
              required: true,
            },
            {
              name: "coverageUntil",
              label: t("contract.coverageUntil"),
              kind: "date",
              hint: t("contract.validUntilHint"),
            },
          ]}
          action={actions.attachElevator}
          success={t("contract.attached")}
        />
      ) : null}
      {open?.kind === "fee" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="set-fee"
          title={t("fee.set")}
          description={open.unit.internalCode}
          intro={t("fee.intro")}
          schema={setMonthlyFeeSchema}
          defaults={{
            contractUnitId: open.unit.id,
            fromMonth: (open.unit.coverageFrom > today ? open.unit.coverageFrom : today).slice(
              0,
              7,
            ),
            monthlyFeeBani: null,
          }}
          fields={[
            { name: "fromMonth", label: t("fee.fromMonth"), kind: "month", required: true },
            { name: "monthlyFeeBani", label: t("fee.monthly"), kind: "money", required: true },
          ]}
          action={actions.setMonthlyFee}
          idempotent
          success={t("fee.saved")}
        />
      ) : null}
      {open?.kind === "end" ? (
        <SchemaFormDrawer
          open
          onOpenChange={close}
          formId="end-coverage"
          title={t("contract.endCoverage")}
          description={open.unit.internalCode}
          schema={endCoverageSchema}
          defaults={{ contractUnitId: open.unit.id, lastDay: today }}
          fields={[{ name: "lastDay", label: t("contract.lastDay"), kind: "date", required: true }]}
          action={actions.endCoverage}
          success={t("contract.coverageEnded")}
        />
      ) : null}
      <ConfirmDialog
        open={open?.kind === "cancel"}
        onOpenChange={close}
        title={t("contract.cancelUnitTitle")}
        description={t("contract.cancelUnitBody")}
        confirmLabel={t("contract.cancelUnit")}
        tone="danger"
        requireReason
        onConfirm={async (reason) => {
          if (open?.kind !== "cancel") return;
          await run(
            () => actions.cancelUnit({ contractUnitId: open.unit.id, reason }),
            t("contract.unitCancelled"),
          );
        }}
      />
    </>
  );
}

function Range({ from, until }: { from: string; until: string | null }) {
  const t = useTranslations("register");
  return (
    <>
      <DateText value={from} /> – {until ? <DateText value={until} /> : t("contract.openEnded")}
    </>
  );
}

/** One elevator's fees by period. */
function FeePeriods({ code, fees }: { code: string; fees: Unit["fees"] }) {
  const t = useTranslations("register");
  const { rows, by } = useRowSort(fees, {
    period: (f) => f.from,
    monthly: (f) => BigInt(f.monthlyFeeBani),
  });
  return (
    <table className="w-full max-w-xl text-table">
      <caption className="sr-only">{t("fee.periods", { code: code })}</caption>
      <thead className="text-table-head text-text-muted">
        <tr>
          <SortTh {...by("period")} className="py-1">
            {t("fee.period")}
          </SortTh>
          <SortTh {...by("monthly")} align="end" className="py-1">
            {t("fee.monthly")}
          </SortTh>
        </tr>
      </thead>
      <tbody>
        {rows.map((f) => (
          <tr key={f.from} className="border-t border-border">
            <td className="py-1">
              <Range from={f.from} until={f.until} />
            </td>
            <td className="py-1 text-end">
              <MoneyText bani={BigInt(f.monthlyFeeBani)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
