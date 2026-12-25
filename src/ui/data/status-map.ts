import {
  Ban,
  CalendarClock,
  CircleCheck,
  CircleDashed,
  CircleDot,
  CircleX,
  Clock,
  FileCheck,
  FileClock,
  FileX,
  PauseCircle,
  Send,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { BadgeTone } from "../primitives/badge";

/**
 * One map for every status shown in the UI: tone, icon and the message key
 * `status.<domain>.<status>`. Values mirror docs/DATABASE.md CHECKs/enums;
 * `elevator.idle` is a display status derived from an open idle period.
 */
export const STATUS_MAP = {
  /** A company in the state register (companydir, ADR-062), derived from the register. */
  company: {
    active: { tone: "success", icon: CircleCheck },
    in_liquidation: { tone: "warning", icon: Clock },
    insolvent: { tone: "danger", icon: CircleX },
    liquidated: { tone: "neutral", icon: Ban },
    removed: { tone: "neutral", icon: CircleDashed },
  },
  /** A conversation of a shared inbox (mail.thread.status, ADR-065). */
  mailThread: {
    open: { tone: "warning", icon: CircleDot },
    assigned: { tone: "info", icon: Clock },
    done: { tone: "success", icon: CircleCheck },
  },
  /** A label printer as the print gateway last saw it (printing.printer.status, ADR-072). */
  printer: {
    online: { tone: "success", icon: CircleCheck },
    error: { tone: "danger", icon: CircleX },
    offline: { tone: "neutral", icon: CircleDashed },
  },
  /** A print job (printing.print_job.status). */
  printJob: {
    queued: { tone: "info", icon: Clock },
    sending: { tone: "info", icon: Send },
    done: { tone: "success", icon: CircleCheck },
    failed: { tone: "danger", icon: CircleX },
    unknown: { tone: "warning", icon: CircleDot },
    cancelled: { tone: "neutral", icon: Ban },
  },
  /** One run of the state-register import (companydir.snapshot.outcome). */
  registerImport: {
    running: { tone: "info", icon: Clock },
    applied: { tone: "success", icon: CircleCheck },
    unchanged: { tone: "neutral", icon: CircleDashed },
    rejected: { tone: "warning", icon: FileX },
    failed: { tone: "danger", icon: CircleX },
  },
  /** One import run of the state register (companydir.sync_run.phase, ADR-062). */
  registerSync: {
    queued: { tone: "neutral", icon: Clock },
    checking: { tone: "info", icon: CircleDot },
    downloading: { tone: "info", icon: CircleDot },
    reading: { tone: "info", icon: CircleDot },
    applying: { tone: "info", icon: CircleDot },
    done: { tone: "success", icon: CircleCheck },
    unchanged: { tone: "neutral", icon: CircleDashed },
    rejected: { tone: "warning", icon: FileX },
    failed: { tone: "danger", icon: CircleX },
  },
  statementVersion: {
    draft: { tone: "neutral", icon: FileClock },
    approved: { tone: "primary", icon: FileCheck },
    uploaded: { tone: "info", icon: Send },
    exported: { tone: "info", icon: Send },
    signed: { tone: "success", icon: CircleCheck },
    delivered: { tone: "success", icon: CircleCheck },
    rejected: { tone: "danger", icon: FileX },
    superseded: { tone: "neutral", icon: CircleDashed },
    cancelled: { tone: "neutral", icon: Ban },
  },
  payment: {
    unpaid: { tone: "warning", icon: Clock },
    partial: { tone: "info", icon: CircleDot },
    paid: { tone: "success", icon: CircleCheck },
    overdue: { tone: "danger", icon: Clock },
  },
  receivable: {
    overdue: { tone: "danger", icon: Clock },
    open: { tone: "warning", icon: CircleDot },
    credit: { tone: "info", icon: CircleCheck },
  },
  paymentRecord: {
    recorded: { tone: "success", icon: CircleCheck },
    voided: { tone: "neutral", icon: Ban },
  },
  idlePeriod: {
    reported: { tone: "warning", icon: PauseCircle },
    confirmed: { tone: "idle", icon: CircleCheck },
    rejected: { tone: "neutral", icon: CircleX },
  },
  sparePart: {
    requested: { tone: "warning", icon: Clock },
    approved: { tone: "success", icon: CircleCheck },
    rejected: { tone: "danger", icon: CircleX },
  },
  efactura: {
    queued: { tone: "neutral", icon: Clock },
    in_flight: { tone: "info", icon: Send },
    unknown: { tone: "warning", icon: CircleDashed },
    draft_created: { tone: "info", icon: FileClock },
    signed: { tone: "success", icon: CircleCheck },
    rejected: { tone: "danger", icon: FileX },
    failed: { tone: "danger", icon: CircleX },
  },
  /**
   * An elevator under maintenance on the Elevator Board (ADR-077), derived
   * from its open stop: none, a broken one, or one for no power or another problem.
   */
  elevatorService: {
    in_service: { tone: "success", icon: CircleCheck },
    out_broken: { tone: "danger", icon: CircleX },
    out_other: { tone: "stationary", icon: PauseCircle },
  },
  elevator: {
    active: { tone: "success", icon: CircleCheck },
    idle: { tone: "idle", icon: PauseCircle },
    decommissioned: { tone: "neutral", icon: Ban },
  },
  contract: {
    draft: { tone: "neutral", icon: FileClock },
    active: { tone: "success", icon: CircleCheck },
    terminated: { tone: "neutral", icon: Ban },
  },
  user: {
    active: { tone: "success", icon: CircleCheck },
    invited: { tone: "warning", icon: Clock },
    deactivated: { tone: "neutral", icon: Ban },
  },
  importBatch: {
    queued: { tone: "neutral", icon: Clock },
    parsing: { tone: "info", icon: CircleDot },
    validated: { tone: "primary", icon: FileCheck },
    committing: { tone: "info", icon: Send },
    committed: { tone: "success", icon: CircleCheck },
    failed: { tone: "danger", icon: CircleX },
  },
  project: {
    active: { tone: "primary", icon: CircleDot },
    on_hold: { tone: "warning", icon: PauseCircle },
    completed: { tone: "success", icon: CircleCheck },
    cancelled: { tone: "neutral", icon: Ban },
  },
  purchaseRequest: {
    new: { tone: "info", icon: CircleDashed },
    ordered: { tone: "primary", icon: Send },
    partially_received: { tone: "warning", icon: Clock },
    received: { tone: "success", icon: CircleCheck },
    cancelled: { tone: "neutral", icon: Ban },
  },
  /** A public tender's decision (ADR-095). */
  tender: {
    suggested: { tone: "info", icon: CircleDashed },
    participate: { tone: "primary", icon: CircleDot },
    declined: { tone: "neutral", icon: Ban },
  },
  /** Our bid in a public tender (ADR-095). */
  tenderBid: {
    preparing: { tone: "warning", icon: Clock },
    submitted: { tone: "primary", icon: Send },
    won: { tone: "success", icon: CircleCheck },
    lost: { tone: "neutral", icon: CircleX },
    withdrawn: { tone: "neutral", icon: Undo2 },
  },
  opportunity: {
    lead: { tone: "neutral", icon: CircleDashed },
    qualified: { tone: "info", icon: CircleDot },
    specification: { tone: "info", icon: FileClock },
    offer: { tone: "primary", icon: Send },
    won: { tone: "success", icon: CircleCheck },
    lost: { tone: "neutral", icon: CircleX },
  },
  offer: {
    draft: { tone: "neutral", icon: CircleDashed },
    submitted: { tone: "info", icon: Send },
    approved: { tone: "success", icon: CircleCheck },
    returned: { tone: "warning", icon: Undo2 },
    superseded: { tone: "neutral", icon: Ban },
  },
  salesContract: {
    awaiting_registration: { tone: "warning", icon: Clock },
    registered: { tone: "success", icon: FileCheck },
    cancelled: { tone: "neutral", icon: Ban },
  },
  // Document emails (M8 phase 4).
  delivery: {
    queued: { tone: "info", icon: Clock },
    sent: { tone: "success", icon: Send },
    failed: { tone: "danger", icon: CircleX },
  },
  milestone: {
    due: { tone: "warning", icon: Clock },
    upcoming: { tone: "neutral", icon: CalendarClock },
  },
  specRequest: {
    requested: { tone: "info", icon: Clock },
    received: { tone: "success", icon: CircleCheck },
    cancelled: { tone: "neutral", icon: Ban },
  },
  task: {
    open: { tone: "info", icon: CircleDashed },
    // An open task its assignee took on (bot v2, ADR-093).
    in_progress: { tone: "info", icon: CircleDot },
    done: { tone: "success", icon: CircleCheck },
    cancelled: { tone: "neutral", icon: Ban },
  },
  bankLine: {
    unmatched: { tone: "warning", icon: CircleDashed },
    suggested: { tone: "info", icon: CircleDot },
    matched: { tone: "success", icon: CircleCheck },
    categorized: { tone: "success", icon: FileCheck },
  },
  bankImport: {
    queued: { tone: "neutral", icon: Clock },
    parsing: { tone: "info", icon: CircleDot },
    parsed: { tone: "primary", icon: FileCheck },
    committing: { tone: "info", icon: Send },
    committed: { tone: "success", icon: CircleCheck },
    failed: { tone: "danger", icon: CircleX },
  },
  period: {
    /** A month no statement was ever generated for (CRM revision 2 PR F). */
    not_generated: { tone: "neutral", icon: CircleDashed },
    open: { tone: "info", icon: CircleDot },
    review: { tone: "warning", icon: Clock },
    closed: { tone: "neutral", icon: CircleCheck },
  },
  /** A connected Gmail mailbox (mail, ADR-065). */
  mailbox: {
    connecting: { tone: "info", icon: CircleDot },
    active: { tone: "success", icon: CircleCheck },
    paused: { tone: "neutral", icon: PauseCircle },
    error: { tone: "danger", icon: CircleX },
    disconnected: { tone: "neutral", icon: Ban },
  },
  /** An improvement request (suggestions, ADR-100). */
  suggestion: {
    new: { tone: "info", icon: CircleDashed },
    review: { tone: "warning", icon: Clock },
    planned: { tone: "primary", icon: CalendarClock },
    in_progress: { tone: "info", icon: CircleDot },
    done: { tone: "success", icon: CircleCheck },
    declined: { tone: "neutral", icon: CircleX },
    duplicate: { tone: "neutral", icon: Ban },
  },
  newsPost: {
    draft: { tone: "neutral", icon: FileClock },
    proposed: { tone: "warning", icon: Clock },
    published: { tone: "success", icon: CircleCheck },
    declined: { tone: "neutral", icon: CircleX },
    archived: { tone: "neutral", icon: Ban },
  },
  payrollMonth: {
    draft: { tone: "neutral", icon: FileClock },
    approved: { tone: "primary", icon: FileCheck },
    paid: { tone: "success", icon: CircleCheck },
  },
} as const satisfies Record<string, Record<string, { tone: BadgeTone; icon: LucideIcon }>>;

export type StatusDomain = keyof typeof STATUS_MAP;
export type StatusOf<D extends StatusDomain> = keyof (typeof STATUS_MAP)[D] & string;
