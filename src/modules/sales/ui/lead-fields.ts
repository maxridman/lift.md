import type { useTranslations } from "next-intl";

import type { FieldSpec } from "@/ui";

import { BUILDING_STAGES, CLIENT_PROJECT_STAGES } from "../engine/lead";
import { OPPORTUNITY_SOURCES } from "../engine/pipeline";

/*
 * The lead form's fields, shared by New Lead and Edit (CRM revision 2): a name
 * (or a client from the register), a phone or an email, and a source are
 * required; the title is filled from the name when left empty.
 */

type T = ReturnType<typeof useTranslations<"sales">>;
type Option = { value: string; label: string; hint?: string };
/** An optional pick can be cleared again. */
const NONE = { value: "", label: "—" };

export function leadFields(
  t: T,
  options: {
    sites: Option[];
    owners: Option[];
    /** From Qualified on, the client and building can't be removed. */
    siteRequired: boolean;
    /** Edit: an owner is always set; New Lead: empty means me. */
    ownerRequired: boolean;
  },
): FieldSpec[] {
  return [
    {
      name: "prospectName",
      label: t("prospectName"),
      hint: t("prospectHint"),
      conditional: true,
    },
    {
      name: "prospectPhone",
      label: t("prospectPhone"),
      kind: "tel",
      conditional: true,
      hint: t("contactHint"),
    },
    { name: "prospectEmail", label: t("prospectEmail"), kind: "email", conditional: true },
    {
      name: "site",
      label: t("site"),
      kind: "search",
      options: options.sites,
      required: options.siteRequired,
      hint: t("siteHint"),
    },
    {
      name: "source",
      label: t("source"),
      kind: "select",
      required: true,
      options: OPPORTUNITY_SOURCES.map((s) => ({ value: s, label: t(`sources.${s}`) })),
    },
    { name: "title", label: t("opportunityTitle"), hint: t("titleHint") },
    {
      name: "projectStage",
      label: t("projectStage"),
      kind: "select",
      options: [
        NONE,
        ...CLIENT_PROJECT_STAGES.map((v) => ({ value: v, label: t(`projectStages.${v}`) })),
      ],
    },
    {
      name: "buildingStage",
      label: t("buildingStage"),
      kind: "select",
      options: [
        NONE,
        ...BUILDING_STAGES.map((v) => ({ value: v, label: t(`buildingStages.${v}`) })),
      ],
    },
    {
      name: "ownerId",
      label: t("owner"),
      kind: "select",
      options: options.owners,
      ...(options.ownerRequired ? { required: true } : { hint: t("ownerHint") }),
    },
    { name: "estimatedBani", label: t("estimated"), kind: "money" },
    { name: "notes", label: t("notes"), kind: "textarea" },
  ];
}
