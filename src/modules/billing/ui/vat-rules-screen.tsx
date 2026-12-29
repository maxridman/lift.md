"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";

import type { ActionResult } from "@/platform/action";
import {
  Badge,
  Button,
  DataTable,
  type SortableColumn,
  DateText,
  PageHeader,
  SchemaFormDrawer,
  sortByLabel,
  useTableUrlState,
} from "@/ui";

import { BUILDING_TYPES, createVatRuleSchema, LINE_KINDS, VAT_TREATMENTS } from "../schemas";
import type { VatRule } from "../service/vat-rules";
import { plainTableDef } from "./table-defs";

type Action = (values: unknown) => Promise<ActionResult<unknown>>;

/** "20 %" from basis points. */
export function formatRate(bp: number): string {
  return `${(bp / 100).toLocaleString("ro-MD", { maximumFractionDigits: 2 })} %`;
}

/**
 * VAT rules (M2 phase 7, ADR-021): which treatment and rate apply to each
 * building type and line kind from a date. A new rule ends the open one the
 * day before; closed months cannot change. The button shows only with
 * billing.vat_rule.write; the service checks again.
 */
export function VatRulesScreen({
  rules,
  canWrite,
  today,
  create,
}: {
  rules: VatRule[];
  canWrite: boolean;
  /** Default start of a new rule (Chisinau calendar). */
  today: string;
  create: Action;
}) {
  const t = useTranslations("billing");
  const tn = useTranslations("nav");
  const [state, setState] = useTableUrlState(plainTableDef);
  const [open, setOpen] = useState(false);
  const options = <T extends string>(values: readonly T[], ns: string) =>
    sortByLabel(values.map((v) => ({ value: v, label: t(`${ns}.${v}` as never) })));

  const columns: SortableColumn<VatRule>[] = [
    {
      id: "building",
      header: t("vat.buildingType"),
      card: "title",
      hideable: false,
      sortValue: (r) => t(`buildingTypes.${r.buildingType}` as never),
      cell: (r) => (
        <span className="font-medium">{t(`buildingTypes.${r.buildingType}` as never)}</span>
      ),
    },
    {
      id: "line",
      header: t("vat.lineKind"),
      card: "subtitle",
      sortValue: (r) => t(`lineKinds.${r.lineKind}` as never),
      cell: (r) => t(`lineKinds.${r.lineKind}` as never),
    },
    {
      id: "treatment",
      header: t("vat.treatment"),
      card: "badge",
      sortValue: (r) => t(`treatments.${r.treatment}` as never),
      cell: (r) => (
        <Badge tone={r.treatment === "standard" ? "primary" : "neutral"}>
          {t(`treatments.${r.treatment}` as never)}
        </Badge>
      ),
    },
    {
      id: "rate",
      header: t("vat.rate"),
      align: "end",
      sortValue: (r) => r.rateBp,
      cell: (r) => <span className="numeric">{formatRate(r.rateBp)}</span>,
    },
    {
      id: "basis",
      header: t("vat.legalBasis"),
      sortValue: (r) => r.legalBasis,
      cell: (r) => <span className="text-secondary">{r.legalBasis}</span>,
    },
    {
      id: "from",
      header: t("vat.from"),
      nowrap: true,
      sortValue: (r) => r.from,
      cell: (r) => <DateText value={r.from} />,
    },
    {
      id: "until",
      header: t("vat.until"),
      nowrap: true,
      sortValue: (r) => r.until,
      cell: (r) =>
        r.until ? <DateText value={r.until} /> : <Badge tone="success">{t("vat.current")}</Badge>,
    },
  ];

  return (
    <>
      <PageHeader
        title={t("vat.title")}
        description={t("vat.description")}
        breadcrumbs={[{ label: tn("groupBilling") }, { label: t("vat.title") }]}
        actions={
          canWrite ? (
            <Button
              data-guide="vat.new"
              variant="primary"
              iconLeft={<Plus />}
              onClick={() => setOpen(true)}
            >
              {t("vat.new")}
            </Button>
          ) : null
        }
      />
      <DataTable
        tableId="billing-vat-rules"
        label={t("vat.title")}
        columns={columns}
        rows={rules}
        getRowId={(r) => r.id}
        state={state}
        onStateChange={setState}
        status="ready"
        empty={{ title: t("vat.empty") }}
      />
      {open ? (
        <SchemaFormDrawer
          open
          onOpenChange={setOpen}
          formId="vat-rule"
          title={t("vat.new")}
          intro={t("vat.newIntro")}
          schema={createVatRuleSchema}
          defaults={{ effectiveFrom: today, rateBp: 0 }}
          fields={[
            {
              name: "buildingType",
              label: t("vat.buildingType"),
              kind: "select",
              required: true,
              options: options(BUILDING_TYPES, "buildingTypes"),
            },
            {
              name: "lineKind",
              label: t("vat.lineKind"),
              kind: "select",
              required: true,
              options: options(LINE_KINDS, "lineKinds"),
            },
            {
              name: "treatment",
              label: t("vat.treatment"),
              kind: "select",
              required: true,
              options: options(VAT_TREATMENTS, "treatments"),
            },
            {
              name: "rateBp",
              label: t("vat.rateBp"),
              kind: "int",
              required: true,
              hint: t("vat.rateBpHint"),
            },
            { name: "efacturaVatCode", label: t("vat.efacturaCode"), hint: t("vat.efacturaHint") },
            { name: "legalBasis", label: t("vat.legalBasis"), kind: "textarea", required: true },
            { name: "effectiveFrom", label: t("vat.from"), kind: "date", required: true },
          ]}
          action={create}
          success={t("vat.created")}
        />
      ) : null}
    </>
  );
}
