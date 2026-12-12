/**
 * Purchase request receipt rules (M4 phase 5, ADR-058). Pure: no I/O.
 * Quantities are text with up to three decimals (Postgres numeric(12,3));
 * arithmetic runs on whole thousandths so it never touches floats.
 */

export const REQUEST_STATUSES = [
  "new",
  "ordered",
  "partially_received",
  "received",
  "cancelled",
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const ORIGIN_TYPES = ["manual", "project_stage", "spare_part"] as const;
export type OriginType = (typeof ORIGIN_TYPES)[number];

const QUANTITY = /^([0-9]{1,9})(?:\.([0-9]{1,3}))?$/;

/** "1.5" to 1500. Throws on anything that is not a plain non-negative quantity. */
export function toMilli(quantity: string): number {
  const m = QUANTITY.exec(quantity);
  if (!m) throw new RangeError(`not a quantity: ${quantity}`);
  return Number(m[1]) * 1000 + Number((m[2] ?? "").padEnd(3, "0"));
}

/** 1500 to "1.5" (no trailing zeros). */
export function fromMilli(milli: number): string {
  const whole = Math.floor(milli / 1000);
  const frac = String(milli % 1000)
    .padStart(3, "0")
    .replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

export interface LineState {
  id: string;
  quantity: string;
  received: string;
}

/** The status an ordered request has, given what arrived on its lines. */
export function statusOfLines(
  lines: readonly LineState[],
): "ordered" | "partially_received" | "received" {
  const all = lines.every((l) => toMilli(l.received) >= toMilli(l.quantity));
  if (all && lines.length > 0) return "received";
  return lines.some((l) => toMilli(l.received) > 0) ? "partially_received" : "ordered";
}

export type ReceiveResult =
  | {
      ok: true;
      lines: { id: string; received: string; added: string }[];
      status: "partially_received" | "received";
    }
  | { ok: false; code: "not_ordered" | "nothing_received" }
  | { ok: false; code: "over_receipt" | "unknown_line"; lineId: string };

/**
 * Goods arrived: adds each receipt to its line. Receipts of the same line
 * add up; nothing may exceed what was ordered, and something must arrive.
 */
export function receive(
  status: RequestStatus,
  lines: readonly LineState[],
  receipts: readonly { lineId: string; quantity: string }[],
): ReceiveResult {
  if (status !== "ordered" && status !== "partially_received") {
    return { ok: false, code: "not_ordered" };
  }
  const added = new Map<string, number>();
  for (const r of receipts) {
    if (!lines.some((l) => l.id === r.lineId)) {
      return { ok: false, code: "unknown_line", lineId: r.lineId };
    }
    added.set(r.lineId, (added.get(r.lineId) ?? 0) + toMilli(r.quantity));
  }
  if (![...added.values()].some((q) => q > 0)) return { ok: false, code: "nothing_received" };
  const next = [];
  for (const l of lines) {
    const add = added.get(l.id) ?? 0;
    const received = toMilli(l.received) + add;
    if (received > toMilli(l.quantity)) return { ok: false, code: "over_receipt", lineId: l.id };
    next.push({ id: l.id, received: fromMilli(received), added: fromMilli(add) });
  }
  const after = statusOfLines(
    next.map((l, i) => ({ id: l.id, quantity: lines[i]!.quantity, received: l.received })),
  );
  return {
    ok: true,
    lines: next,
    status: after === "received" ? "received" : "partially_received",
  };
}

/** A request can be cancelled until any goods have arrived. */
export function canCancel(status: RequestStatus): boolean {
  return status === "new" || status === "ordered";
}
