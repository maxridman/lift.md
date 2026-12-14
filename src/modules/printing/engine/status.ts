/**
 * Printer states, job states and the Zebra host status reply (`~HQES`), pure
 * (ADR-072). The gateway asks `~HQES` after sending a job; the demo printer
 * answers it with `hostStatusReply`.
 */
export const PRINTER_KINDS = ["zebra", "demo"] as const;
export type PrinterKind = (typeof PRINTER_KINDS)[number];

export const PRINTER_STATUSES = ["offline", "online", "error"] as const;
export type PrinterStatus = (typeof PRINTER_STATUSES)[number];

export const JOB_STATUSES = [
  "queued",
  "sending",
  "done",
  "failed",
  "unknown",
  "cancelled",
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const PRINTER_ERRORS = ["paper_out", "ribbon_out", "head_open", "printer_error"] as const;
export type PrinterError = (typeof PRINTER_ERRORS)[number];

/** Why a job failed: a printer error, or the printer went away or never answered. */
export const JOB_ERRORS = [...PRINTER_ERRORS, "offline", "no_answer"] as const;
export type JobError = (typeof JOB_ERRORS)[number];

/** What the demo printer pretends: ready, out of something, or switched off. */
export const DEMO_STATES = ["ready", "paper_out", "ribbon_out", "head_open", "offline"] as const;
export type DemoState = (typeof DEMO_STATES)[number];

export interface HostStatus {
  ready: boolean;
  errors: PrinterError[];
}

/** Error bits in the last group of the ERRORS line (ZPL manual, ~HQES). */
const NAMED_BITS: readonly [number, PrinterError][] = [
  [0x1, "paper_out"],
  [0x2, "ribbon_out"],
  [0x4, "head_open"],
];

const ERRORS_LINE = /ERRORS:\s+([01])\s+([0-9a-fA-F]{8})\s+([0-9a-fA-F]{8})/;

/** Reads a whole `~HQES` reply (STX ... ETX); null while incomplete or for anything else. */
export function parseHostStatus(text: string): HostStatus | null {
  const start = text.indexOf("\u0002");
  const end = text.indexOf("\u0003", start + 1);
  if (start < 0 || end < 0) return null;
  const match = ERRORS_LINE.exec(text.slice(start, end));
  if (!match) return null;
  const high = Number.parseInt(match[2]!, 16);
  const low = Number.parseInt(match[3]!, 16);
  const errors: PrinterError[] = NAMED_BITS.filter(([bit]) => (low & bit) !== 0).map(
    ([, name]) => name,
  );
  const known = NAMED_BITS.reduce((mask, [bit]) => mask | bit, 0);
  if (high !== 0 || (low & ~known) !== 0) errors.push("printer_error");
  return { ready: match[1] === "0" && errors.length === 0, errors };
}

const DEMO_BITS: Record<Exclude<DemoState, "offline">, number> = {
  ready: 0,
  paper_out: 0x1,
  ribbon_out: 0x2,
  head_open: 0x4,
};

/** The `~HQES` reply a printer in this state sends (the demo printer's answer). */
export function hostStatusReply(state: Exclude<DemoState, "offline">): string {
  const bits = DEMO_BITS[state];
  const errors = `${bits === 0 ? 0 : 1} 00000000 ${bits.toString(16).padStart(8, "0")}`;
  return `\u0002  PRINTER STATUS\r\n   ERRORS:         ${errors}\r\n   WARNINGS:       0 00000000 00000000\r\n\u0003`;
}
