import { z } from "zod";

import { addDays } from "@/platform/dates";

import { actEditInputSchema } from "./act-edits";

/**
 * An act as its editors see it (ADR-114): the parts of the engine's input that
 * an edit can change. Pure and free of bigint, so the grid can hold it.
 */
export interface ActUnit {
  contractUnitId: string;
  elevatorId: string;
  code: string;
  buildingId: string;
  buildingType: "residential" | "commercial";
  address: string;
  coverageFrom: string;
  /** Exclusive; null while it runs on. */
  coverageTo: string | null;
  /** The contract's monthly fee. */
  feeBani: string;
  /** This act's amount, when set by hand (ADR-104). */
  overrideBani: string | null;
  /** What a quarter's act bills for it, all months together (ADR-113); null on a monthly act. */
  quarterBani: string | null;
}

export interface ActStop {
  id: string;
  elevatorId: string;
  from: string;
  /** Exclusive: the first working day; null while still stopped. */
  until: string | null;
}

export interface ActState {
  number: string;
  /** The contract's last day, inclusive; null while it runs on. */
  validUntil: string | null;
  quarterly: boolean;
  units: ActUnit[];
  stops: ActStop[];
}

const money = z.union([z.bigint(), z.string(), z.number()]).transform(String);
const range = z.object({ from: z.string(), to: z.string().nullable() });
/** The engine's input, live (bigint) or from a version's snapshot (text). */
const inputSchema = z.object({
  periodFrom: z.unknown().optional(),
  contract: z.object({ number: z.string(), validity: range }),
  units: z.array(
    z.object({
      contractUnitId: z.string(),
      elevatorId: z.string(),
      elevatorCode: z.string(),
      building: z.object({
        id: z.string(),
        type: z.enum(["residential", "commercial"]),
        address: z.string(),
      }),
      coverage: range,
      monthlyFeeBani: money,
    }),
  ),
  idlePeriods: z.array(z.object({ id: z.string(), elevatorId: z.string(), range })),
  feeOverrides: z
    .array(z.object({ contractUnitId: z.string(), amountBani: money }))
    .optional()
    .default([]),
});

/** `amounts`: what the act's lines bill, by contract unit. */
export function actState(engineInput: unknown, amounts: ReadonlyMap<string, string>): ActState {
  const input = inputSchema.parse(engineInput);
  const overrides = new Map(input.feeOverrides.map((o) => [o.contractUnitId, o.amountBani]));
  const quarterly = input.periodFrom !== undefined;
  return {
    number: input.contract.number,
    validUntil: input.contract.validity.to && addDays(input.contract.validity.to, -1),
    quarterly,
    units: input.units.map((u) => ({
      contractUnitId: u.contractUnitId,
      elevatorId: u.elevatorId,
      code: u.elevatorCode,
      buildingId: u.building.id,
      buildingType: u.building.type,
      address: u.building.address,
      coverageFrom: u.coverage.from,
      coverageTo: u.coverage.to,
      feeBani: u.monthlyFeeBani,
      overrideBani: overrides.get(u.contractUnitId) ?? null,
      quarterBani: quarterly ? (amounts.get(u.contractUnitId) ?? "0") : null,
    })),
    stops: input.idlePeriods.map((p) => ({
      id: p.id,
      elevatorId: p.elevatorId,
      from: p.range.from,
      until: p.range.to,
    })),
  };
}

/** An edit as stored: what was there when it was saved, and what it is about, in words. */
export const storedEditSchema = z.object({
  edit: actEditInputSchema,
  old: z.record(z.string(), z.string().nullable()),
  /** The elevator's ID or the building's address. */
  label: z.string(),
  address: z.string().nullable(),
});
export type StoredEdit = z.output<typeof storedEditSchema>;
export const storedEditsSchema = z.array(storedEditSchema);
