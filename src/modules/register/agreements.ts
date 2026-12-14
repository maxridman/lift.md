/*
 * Agreement and equipment types of the register lists (CRM revision 1,
 * remarks 1 and 3). Pure constants, shared by the SQL filters and the
 * screens. A type is derived, never stored: a client or lift is
 * "maintenance" while it has a servicing contract that is not terminated.
 */
/** Agreement types of the register lists (CRM revision 1): contract kind servicing = maintenance. */
export const AGREEMENT_KIND = { maintenance: "servicing", installation: "installation" } as const;
export type AgreementType = keyof typeof AGREEMENT_KIND;

/** Equipment types of the elevator list filter, each a group of `equipment_kind` values. */
export const EQUIPMENT_GROUPS = {
  elevator: ["passenger_elevator", "freight_elevator"],
  travelator: ["travelator"],
  escalator: ["escalator"],
  other: ["lifting_platform", "other"],
} as const;
export type EquipmentType = keyof typeof EQUIPMENT_GROUPS;
