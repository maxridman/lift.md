import { z } from "zod";

import type { IdleReason } from "@/modules/servicing";
import { lineWithinLimit } from "@/platform/money";

import { billingMonthSchema, BUILDING_TYPES, LINE_AMOUNT_SCOPES, reasonSchema } from "./schemas";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();

/**
 * Edits of a draft act that wait for the Head of Servicing (ADR-114). Money is
 * text: the same shape is stored as JSON. `id` names one edit inside its set.
 */
/** Servicing's stop reasons and the register's kinds, kept equal by a test: forms import this file. */
export const ACT_STOP_REASONS = [
  "awaiting_parts",
  "breakdown",
  "client_request",
  "inspection",
  "modernisation",
  "other",
  "power_outage",
] as const satisfies readonly IdleReason[];
export const ACT_ELEVATOR_KINDS = [
  "passenger_elevator",
  "freight_elevator",
  "escalator",
  "lifting_platform",
  "other",
  "travelator",
] as const;
export const ACT_EDIT_LIMIT = 500;
const editId = { id: z.uuid() };
const editMoney = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,14})$/, "errors.amount")
  .refine((v) => lineWithinLimit("1", BigInt(v)), "errors.lineTooLarge");
const contractNumber = z.string().trim().min(1).max(60);

const newBuildingSchema = z.object({
  type: z.enum(BUILDING_TYPES),
  addressLine: z.string().trim().min(1).max(300),
  locality: z.string().trim().min(1).max(120),
});
export type NewBuilding = z.output<typeof newBuildingSchema>;

/** One address in two spellings: case, diacritics, punctuation and spaces don't count; "28/2" is not "28". */
export const sameAddress = (
  a: Pick<NewBuilding, "addressLine" | "locality">,
  b: Pick<NewBuilding, "addressLine" | "locality">,
) => addressKey(a) === addressKey(b);
const addressKey = (b: Pick<NewBuilding, "addressLine" | "locality">) =>
  `${b.addressLine}|${b.locality}`
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}/]+/gu, " ")
    // A space only matters between two numbers: "5 A" is "5A", "1 11" isn't "11 1".
    .replace(/(?<!\p{N}) | (?!\p{N})/gu, "");

export const feeEditSchema = z.object({
  ...editId,
  kind: z.literal("fee"),
  contractUnitId: z.uuid(),
  scope: z.enum(LINE_AMOUNT_SCOPES),
  amountBani: editMoney,
});
export const actEditInputSchema = z.discriminatedUnion("kind", [
  feeEditSchema,
  z.object({ ...editId, kind: z.literal("number"), number: contractNumber }),
  z.object({
    ...editId,
    kind: z.literal("building_type"),
    buildingId: z.uuid(),
    type: z.enum(BUILDING_TYPES),
  }),
  /** Stopped from the first to the last day, both included; always off the fee. */
  z.object({
    ...editId,
    kind: z.literal("stop_add"),
    elevatorId: z.uuid(),
    from: z.iso.date(),
    lastDay: z.iso.date(),
    reason: z.enum(ACT_STOP_REASONS),
  }),
  z.object({ ...editId, kind: z.literal("stop_remove"), idlePeriodId: z.uuid() }),
  /**
   * An elevator of the register (moved off its other contract), or a new one in
   * a building of the client, itself made on approval when it is new too.
   */
  z.object({
    ...editId,
    kind: z.literal("unit_add"),
    elevatorId: z.uuid().nullable(),
    newElevator: z
      .object({
        buildingId: z.uuid().nullable(),
        newBuilding: newBuildingSchema.nullable().default(null),
        kind: z.enum(ACT_ELEVATOR_KINDS),
        registrationNo: z
          .string()
          .trim()
          .max(60)
          .transform((v) => v || null)
          .nullable(),
      })
      .nullable(),
    coverageFrom: z.iso.date(),
    feeBani: editMoney,
  }),
  /** Off the act from the day after; an elevator that only starts later is cancelled. */
  z.object({
    ...editId,
    kind: z.literal("unit_remove"),
    contractUnitId: z.uuid(),
    lastDay: z.iso.date(),
  }),
  /** Deletes the draft. Alone in its set: nothing else could be true of a deleted act. */
  z.object({ ...editId, kind: z.literal("act_delete"), reason: reasonSchema }),
]);
export type ActEditInput = z.output<typeof actEditInputSchema>;
export type ActEditKind = ActEditInput["kind"];

/** What the edit changes, so a set never holds two answers to one question. */
function actEditTarget(edit: ActEditInput): string {
  switch (edit.kind) {
    case "fee":
      return `fee:${edit.contractUnitId}`;
    case "number":
      return "number";
    case "building_type":
      return `building_type:${edit.buildingId}`;
    case "stop_add":
      return `stop_add:${edit.elevatorId}:${edit.from}`;
    case "stop_remove":
      return `stop_remove:${edit.idlePeriodId}`;
    case "unit_add":
      return `unit_add:${edit.elevatorId ?? edit.id}`;
    case "unit_remove":
      return `unit_remove:${edit.contractUnitId}`;
    case "act_delete":
      return "act_delete";
  }
}

const EDIT_ISSUES = {
  duplicate: "errors.actEditTwice",
  order: "errors.until_before_from",
  elevator: "errors.required",
  removed: "errors.actEditRemoved",
  deleted: "errors.actEditDeleted",
} as const;

export const saveActEditsSchema = z.object({
  statementId: z.uuid(),
  /** The open set last read and its version; null and 0 when the act had none. */
  setId: z.uuid().nullable(),
  version: z.number().int().min(0),
  comment: optionalText(500),
  /** The whole list, replacing what was saved; empty takes the edits back. */
  edits: z
    .array(actEditInputSchema)
    .max(ACT_EDIT_LIMIT)
    .superRefine((edits, issue) => {
      const add = (index: number, message: string) =>
        issue.addIssue({ code: "custom", path: [index], message });
      const targets = new Set<string>();
      const ids = new Set<string>();
      const removed = new Set(
        edits.flatMap((e) => (e.kind === "unit_remove" ? [e.contractUnitId] : [])),
      );
      edits.forEach((edit, index) => {
        const target = actEditTarget(edit);
        if (targets.has(target) || ids.has(edit.id)) add(index, EDIT_ISSUES.duplicate);
        targets.add(target);
        ids.add(edit.id);
        if (edit.kind === "act_delete" && edits.length > 1) add(index, EDIT_ISSUES.deleted);
        if (edit.kind === "stop_add" && edit.lastDay < edit.from) add(index, EDIT_ISSUES.order);
        if (
          edit.kind === "unit_add" &&
          ((edit.elevatorId === null) === (edit.newElevator === null) ||
            (edit.newElevator !== null &&
              (edit.newElevator.buildingId === null) === (edit.newElevator.newBuilding === null)))
        ) {
          add(index, EDIT_ISSUES.elevator);
        }
        if (edit.kind === "fee" && removed.has(edit.contractUnitId)) {
          add(index, EDIT_ISSUES.removed);
        }
      });
    }),
});

const statementIds = z.array(z.uuid()).min(1).max(500);
/** Several acts saved in one request, each on its own: a bulk change or a pasted column. */
export const ACT_SAVE_BATCH = 20;
export const saveManyActEditsSchema = z.object({
  /** Each is checked on its own while saving: a wrong one must not hold back the others. */
  items: z
    .array(z.looseObject({ statementId: z.uuid() }))
    .min(1)
    .max(ACT_SAVE_BATCH),
});
export const sendActEditsSchema = z.object({
  month: billingMonthSchema,
  /** The sets as the sender sees them: one a colleague changed meanwhile isn't sent. */
  sets: z
    .array(z.object({ setId: z.uuid(), version: z.number().int().min(1) }))
    .min(1)
    .max(500),
});
export const recallActEditsSchema = z.object({ statementId: z.uuid() });
export const checkActsSchema = z.object({ statementIds, checked: z.boolean() });
export const listActEditsSchema = z.object({ month: billingMonthSchema });

const editIds = z.array(z.uuid()).min(1).max(ACT_EDIT_LIMIT);
export const previewActEditsSchema = z.object({ setId: z.uuid(), accept: editIds.optional() });
export const approveActEditsSchema = z.object({
  items: z
    .array(
      z.object({
        setId: z.uuid(),
        version: z.number().int().min(1),
        /** The act's total the approver saw: a different one is shown again, not applied. */
        expectedTotalBani: editMoney,
        /** Only these edits; the others go back. Left out: all. */
        accept: editIds.optional(),
        /** Needed when some edits go back. */
        note: optionalText(500),
      }),
    )
    .min(1)
    .max(50),
});
export const returnActEditsSchema = z.object({
  setId: z.uuid(),
  version: z.number().int().min(1),
  note: z.string().trim().min(3).max(500),
});
