import type { FieldSpec } from "@/ui";

import { DUE_KINDS, DUE_STAGES } from "../engine/milestones";
import { MAX_MILESTONES } from "../schemas";

type T = (key: string, values?: Record<string, string | number>) => string;

/**
 * The payment milestone rows of a form (label, amount, due on signing, a
 * project stage or a date), shared by offer approval and the contract made
 * by hand (ADR-082). `t` is `sales.offers`, `tp` is `projects`.
 */
export function milestoneRowsField(t: T, tp: T, options: { manual?: boolean } = {}): FieldSpec {
  // A contract made by hand has no project, so its milestones can't wait for a stage.
  const kinds = options.manual ? DUE_KINDS.filter((k) => k !== "stage") : DUE_KINDS;
  const fields: FieldSpec[] = [
    { name: "label", label: t("milestoneLabel"), required: true },
    { name: "amountBani", label: t("amount"), kind: "money", required: true },
    {
      name: "dueKind",
      label: t("due"),
      kind: "select",
      required: true,
      options: kinds.map((k) => ({ value: k, label: t(`dueKinds.${k}`) })),
    },
    ...(options.manual
      ? []
      : [
          {
            name: "dueStage",
            label: t("dueStage"),
            kind: "select",
            hint: t("dueStageHint"),
            options: [
              { value: "", label: "—" },
              ...DUE_STAGES.map((s) => ({ value: s, label: tp(`stages.${s}`) })),
            ],
          } satisfies FieldSpec,
        ]),
    { name: "dueOn", label: t("dueOnLabel"), kind: "date", hint: t("dueOnHint") },
  ];
  return {
    name: "milestones",
    label: t("milestones"),
    kind: "rows",
    rows: {
      legend: (i) => t("milestone", { index: i + 1 }),
      add: {
        label: t("addMilestone"),
        removeLabel: t("removeMilestone"),
        row: {
          label: "",
          amountBani: null,
          dueKind: options.manual ? "signing" : "stage",
          dueStage: options.manual ? null : "installation",
          dueOn: null,
        },
        max: MAX_MILESTONES,
      },
      fields,
    },
  };
}

/** The sum of the milestone amounts typed so far (rows not yet valid count as nothing). */
export function plannedBani(values: Record<string, unknown>): bigint {
  const rows = Array.isArray(values.milestones) ? values.milestones : [];
  return rows.reduce(
    (sum: bigint, m: Record<string, unknown>) =>
      sum + (typeof m.amountBani === "bigint" ? m.amountBani : 0n),
    0n,
  );
}
