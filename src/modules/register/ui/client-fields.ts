import type { FieldValues } from "react-hook-form";

import { sortByLabel, type FieldSpec } from "@/ui";

import { BUILDING_TYPES, EQUIPMENT_KINDS, IDLE_FEE_POLICIES } from "../schemas";

/*
 * Field lists and empty values for the register forms, shared by the screens
 * that create and edit the same record. `t` is the "register" translator.
 */
type T = (key: string) => string;

export function clientFields(t: T): FieldSpec[] {
  return [
    { name: "legalName", label: t("client.legalName"), required: true },
    { name: "shortName", label: t("client.shortName") },
    { name: "legalForm", label: t("client.legalForm"), hint: t("client.legalFormHint") },
    { name: "idno", label: t("client.idno"), hint: t("client.idnoHint") },
    { name: "vatPayerCode", label: t("client.vatPayerCode") },
    { name: "legalAddress", label: t("client.legalAddress"), required: true },
    { name: "email", label: t("client.email"), kind: "email" },
    { name: "phone", label: t("client.phone"), kind: "tel" },
    {
      name: "documentLocale",
      label: t("client.documentLocale"),
      kind: "select",
      required: true,
      options: [
        { value: "ro", label: t("client.locales.ro") },
        { value: "ru", label: t("client.locales.ru") },
      ],
    },
    { name: "externalRef", label: t("client.externalRef"), hint: t("client.externalRefHint") },
    { name: "notes", label: t("client.notes"), kind: "textarea" },
  ];
}

/**
 * The New Client form: the client fields plus its administrator, filled from
 * the state register and saved as a contact ("Administrator").
 */
export function newClientFields(t: T): FieldSpec[] {
  const fields = clientFields(t);
  const at = fields.findIndex((f) => f.name === "legalAddress") + 1;
  return [
    ...fields.slice(0, at),
    {
      name: "administrator",
      label: t("client.administrator"),
      hint: t("client.administratorHint"),
    },
    ...fields.slice(at),
  ];
}

/**
 * The New Client fields a state-register company fills in (ADR-062): name,
 * IDNO, short legal form, legal address and the administrator (saved as a
 * contact). Shared by the form's "Find in the State Register" picker and the
 * Company Search page's "Add as Client", so both prefill the same way.
 */
export function companyPrefill(
  company: {
    name: string;
    idno: string | null;
    legalFormShort: string | null;
    address: string | null;
  },
  administrator: string | null,
): FieldValues {
  return {
    legalName: company.name,
    idno: company.idno ?? "",
    legalForm: company.legalFormShort ?? "",
    legalAddress: company.address ?? "",
    administrator: administrator ?? "",
  };
}

export function clientDefaults(values: FieldValues = {}): FieldValues {
  return {
    legalName: "",
    shortName: "",
    legalForm: "",
    idno: "",
    vatPayerCode: "",
    legalAddress: "",
    email: "",
    phone: "",
    documentLocale: "ro",
    externalRef: "",
    notes: "",
    ...values,
  };
}

export function bankAccountFields(t: T): FieldSpec[] {
  return [
    { name: "iban", label: t("bank.iban"), required: true, hint: t("bank.ibanHint") },
    { name: "bankBic", label: t("bank.bic") },
    { name: "isPrimary", label: t("bank.makePrimary"), kind: "checkbox" },
  ];
}

export function contactFields(t: T): FieldSpec[] {
  return [
    { name: "fullName", label: t("contact.fullName"), required: true },
    { name: "position", label: t("contact.position") },
    { name: "phone", label: t("contact.phone"), kind: "tel" },
    { name: "email", label: t("contact.email"), kind: "email" },
    { name: "receivesDocuments", label: t("contact.receivesDocuments"), kind: "checkbox" },
  ];
}

export interface CodeAreaOption {
  code: string;
  name: string;
}

export function buildingFields(
  t: T,
  withType: boolean,
  codeAreas: readonly CodeAreaOption[] = [],
): FieldSpec[] {
  return [
    ...(withType
      ? [
          {
            name: "type",
            label: t("building.type"),
            kind: "select" as const,
            required: true,
            hint: t("building.typeHint"),
            options: sortByLabel(
              BUILDING_TYPES.map((v) => ({ value: v, label: t(`building.types.${v}`) })),
            ),
          },
        ]
      : []),
    { name: "addressLine", label: t("building.addressLine"), required: true },
    { name: "locality", label: t("building.locality"), required: true },
    { name: "district", label: t("building.district") },
    ...(codeAreas.length > 0
      ? [
          {
            name: "codeArea",
            label: t("building.codeArea"),
            kind: "select" as const,
            hint: t("building.codeAreaHint"),
            options: [
              // Only a new building can leave it to the locality; an edit keeps a real area.
              ...(withType ? [{ value: "", label: t("building.codeAreaAuto") }] : []),
              ...codeAreas.map((a) => ({ value: a.code, label: `${a.code} · ${a.name}` })),
            ],
          },
        ]
      : []),
    { name: "name", label: t("building.name") },
  ];
}

export function elevatorFields(t: T, withStatus: boolean): FieldSpec[] {
  return [
    ...(withStatus
      ? [
          {
            name: "status",
            label: t("elevator.status"),
            kind: "select" as const,
            required: true,
            options: sortByLabel(
              (["active", "decommissioned"] as const).map((v) => ({
                value: v,
                label: t(`elevator.statuses.${v}`),
              })),
            ),
          },
        ]
      : []),
    {
      name: "kind",
      label: t("elevator.kind"),
      kind: "select",
      required: true,
      options: sortByLabel(
        EQUIPMENT_KINDS.map((v) => ({ value: v, label: t(`elevator.kinds.${v}`) })),
      ),
    },
    { name: "entrance", label: t("elevator.entrance") },
    { name: "registrationNo", label: t("elevator.registrationNo") },
    { name: "manufacturer", label: t("elevator.manufacturer") },
    { name: "model", label: t("elevator.model") },
    { name: "serialNo", label: t("elevator.serialNo") },
    { name: "capacityKg", label: t("elevator.capacityKg"), kind: "int" },
    { name: "stops", label: t("elevator.stops"), kind: "int" },
    { name: "commissionedOn", label: t("elevator.commissionedOn"), kind: "date" },
  ];
}

export function elevatorDefaults(values: FieldValues = {}): FieldValues {
  return {
    kind: "passenger_elevator",
    entrance: "",
    registrationNo: "",
    manufacturer: "",
    model: "",
    serialNo: "",
    capacityKg: null,
    stops: null,
    commissionedOn: null,
    ...values,
  };
}

export function contractFields(t: T, withPeriod: boolean): FieldSpec[] {
  return [
    { name: "number", label: t("contract.number"), required: true },
    { name: "signedOn", label: t("contract.signedOn"), kind: "date", required: true },
    ...(withPeriod
      ? [
          {
            name: "kind",
            label: t("contract.kind"),
            kind: "select" as const,
            required: true,
            options: sortByLabel(
              (["servicing", "installation", "supply"] as const).map((v) => ({
                value: v,
                label: t(`contract.kinds.${v}`),
              })),
            ),
          },
          {
            name: "validFrom",
            label: t("contract.validFrom"),
            kind: "date" as const,
            required: true,
          },
          {
            name: "validUntil",
            label: t("contract.validUntil"),
            kind: "date" as const,
            hint: t("contract.validUntilHint"),
          },
        ]
      : []),
    {
      name: "paymentTermsDays",
      label: t("contract.paymentTermsDays"),
      kind: "int",
      required: true,
    },
    {
      name: "idleFeePolicy",
      label: t("contract.idleFeePolicy"),
      kind: "select",
      required: true,
      hint: t("contract.idleFeePolicyHint"),
      options: IDLE_FEE_POLICIES.map((v) => ({ value: v, label: t(`contract.policies.${v}`) })),
    },
    {
      name: "idleFeeParams.perDayBani",
      label: t("contract.perDay"),
      kind: "money",
      required: true,
      when: (v) => v.idleFeePolicy === "fixed_per_idle_day",
    },
    {
      name: "idleFeeParams.thresholdDays",
      label: t("contract.thresholdDays"),
      kind: "int",
      required: true,
      when: (v) => v.idleFeePolicy === "waive_if_idle_at_least",
    },
  ];
}
