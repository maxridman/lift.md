import { z } from "zod";

import {
  getClientAccount,
  getPeriodChecklist,
  listMonthStatements,
  listOpenItems,
  listPayments,
  listPeriods,
  listReceivables,
} from "@/modules/billing";
import { type IncomingLine, listBankTransactions, listIncomingLines } from "@/modules/bank";
import { normalizeCompanyName } from "@/modules/companydir";
import { getStartFigures } from "@/modules/reporting";
import { can } from "@/platform/actor";
import { lastDayOfMonth, todayInChisinau } from "@/platform/dates";

import { findByEar } from "../engine/by-ear";
import { ROWS } from "../engine/limits";
import {
  clientLink,
  clientNames,
  lei,
  listed,
  sumBani,
  text,
  tool,
  type ToolContext,
  unknownRecord,
} from "./kit";
import { clientRef } from "./register";

const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .describe("YYYY-MM");
const PAYMENTS_LIMIT = 500;
/** The most payments billing gives for one client's account. */
const ACCOUNT_PAYMENTS = 200;
/** The most lines the bank queue gives for a month. */
const BANK_LINES = 200;
const READ = "billing.read";

const paymentOf = (p: Awaited<ReturnType<typeof listPayments>>[number]) => ({
  on: p.receivedOn,
  amount_lei: lei(p.amountBani),
  method: p.method,
  not_yet_matched_lei: lei(p.creditBani),
});

export const clientMoney = tool({
  name: "client_money",
  description:
    "One client's money: whether they paid, what they owe, what is overdue, their latest payments. Use it for “has X paid?”.",
  input: z.object({ client: clientRef }),
  async run(ctx, { client }) {
    const known = ctx.refs.find("client", client);
    if (!known) return unknownRecord("client");
    const deps = { now: () => ctx.now };
    const [account, open] = await Promise.all([
      getClientAccount(ctx.db, ctx.actor, { clientId: known.id }, deps),
      listOpenItems(ctx.db, ctx.actor, { clientId: known.id }, deps),
    ]);
    ctx.refs.touch(known.ref);
    const payments = account.payments.filter((p) => !p.voidedAt);
    const cut = account.payments.length >= ACCOUNT_PAYMENTS;
    const overdue = open.items.filter((i) => i.overdue);
    return {
      data: {
        name: text(known.label),
        today: account.today,
        owes_lei: lei(sumBani(open.items, (i) => i.outstandingBani)),
        overdue_lei: lei(sumBani(overdue, (i) => i.outstandingBani)),
        paid_in_advance_lei: lei(sumBani(payments, (p) => p.creditBani)),
        ...(cut && { paid_in_advance_covers: `the last ${ACCOUNT_PAYMENTS} payments only` }),
        unpaid: listed(
          open.items,
          (i) => ({
            what: i.kind === "statement" ? "monthly act" : (text(i.label) ?? "other"),
            month: i.periodMonth,
            issued: i.issueDate,
            due: i.dueDate,
            total_lei: lei(i.totalBani),
            left_to_pay_lei: lei(i.outstandingBani),
            overdue: i.overdue,
          }),
          { cut: open.truncated },
        ),
        latest_payments: listed(payments, paymentOf, {
          cut,
          shown: 6,
        }),
        latest_acts: account.statements.slice(0, 4).map((s) => ({
          number: s.number,
          month: s.periodMonth,
          quarterly: s.quarterly,
          total_lei: lei(s.totalBani),
          paid_lei: lei(s.paidBani),
          payment: s.paymentStatus,
          due: s.dueDate,
          overdue: s.overdue,
        })),
      },
      links: [clientLink(known.id, known.label)],
    };
  },
});

export const debtors = tool({
  name: "debtors",
  description: "Who owes the company money, the largest debt first, with totals for all clients.",
  input: z.object({ only_overdue: z.boolean().default(true) }),
  async run(ctx, { only_overdue }) {
    const { today, rows } = await listReceivables(ctx.db, ctx.actor, { now: () => ctx.now });
    const size = (r: (typeof rows)[number]) => (only_overdue ? r.overdueBani : r.outstandingBani);
    const owing = rows
      .filter((r) => size(r) > 0n)
      .toSorted((a, b) => (size(a) === size(b) ? 0 : size(a) > size(b) ? -1 : 1));
    return {
      data: {
        today,
        total_owed_lei: lei(sumBani(rows, (r) => r.outstandingBani)),
        total_overdue_lei: lei(sumBani(rows, (r) => r.overdueBani)),
        clients: listed(owing, (r) => ({
          client: ctx.refs.of("client", r.clientId, r.clientName ?? "?"),
          name: text(r.clientName),
          owes_lei: lei(r.outstandingBani),
          overdue_lei: lei(r.overdueBani),
          oldest_overdue: r.oldestOverdue,
        })),
      },
      links: owing.slice(0, 5).map((r) => clientLink(r.clientId, r.clientName ?? "?")),
    };
  },
});

export const payments = tool({
  name: "payments",
  description:
    "Payments received between two days, from everyone or from one client, newest first, with their sum.",
  input: z.object({
    from: z.iso.date(),
    to: z.iso.date(),
    client: clientRef.optional(),
  }),
  async run(ctx, { from, to, client }) {
    const known = client ? ctx.refs.find("client", client) : null;
    if (client && !known) return unknownRecord("client");
    const all = await listPayments(ctx.db, ctx.actor, {
      from,
      to,
      clientId: known?.id,
      limit: PAYMENTS_LIMIT,
    });
    const valid = all.filter((p) => !p.voidedAt);
    const name = await clientNames(
      ctx,
      valid.slice(0, ROWS).map((p) => p.clientId),
    );
    return {
      data: {
        from,
        to,
        sum_lei: lei(sumBani(valid, (p) => p.amountBani)),
        ...listed(valid, (p) => ({ ...paymentOf(p), from: name(p.clientId) }), {
          cut: all.length >= PAYMENTS_LIMIT,
        }),
      },
    };
  },
});

export const billingMonth = tool({
  name: "billing_month",
  description:
    "The monthly acts (statements of work): how far a month is, its total, what blocks it; or one client's acts for that month.",
  input: z.object({ month: month.optional(), client: clientRef.optional() }),
  async run(ctx, input) {
    const deps = { now: () => ctx.now };
    const which = input.month ?? todayInChisinau(ctx.now).slice(0, 7);
    if (input.client) {
      const known = ctx.refs.find("client", input.client);
      if (!known) return unknownRecord("client");
      const rows = await listMonthStatements(ctx.db, ctx.actor, { month: which });
      const own = rows.filter((r) => r.clientId === known.id);
      ctx.refs.touch(known.ref);
      return {
        data: {
          month: which,
          total_lei: lei(sumBani(own, (r) => r.totalBani)),
          acts: listed(own, (r) => ({
            number: r.number,
            address: text(r.address),
            status: r.status,
            total_lei: lei(r.totalBani),
            vat_lei: lei(r.vatBani),
            elevators: r.elevators,
            stopped_days: r.idleDays,
            taken_off_for_stops_lei: lei(r.idleDeductionBani),
          })),
        },
        links: [clientLink(known.id, known.label)],
      };
    }
    const periods = await listPeriods(ctx.db, ctx.actor, deps);
    const period = periods.find((p) => p.month.startsWith(which));
    if (!period) return { data: { month: which, found: false } };
    const check =
      period.status === "not_generated"
        ? null
        : await getPeriodChecklist(ctx.db, ctx.actor, { month: which });
    return {
      data: {
        month: which,
        status: period.status,
        acts: period.statements,
        drafts: period.drafts,
        approved: period.live,
        sent: period.sent,
        flagged: period.flagged,
        total_lei: lei(period.totalBani),
        ...(check && {
          stops_to_confirm: check.servicing.reportedIdle,
          parts_waiting: check.servicing.requestedParts,
          ready_to_close: check.ready,
        }),
      },
    };
  },
});

/** Payments shown for one payer. */
const PAYER_LINES = 5;

/** One payer, however the bank wrote it: "(R)" and "(N)" only tell where it is resident. */
const payerKey = (l: IncomingLine) =>
  normalizeCompanyName(l.counterpartyName.replaceAll(/\([RN]\)/gi, " "));

/** The payers whose name sounds like this, with what they paid; else those whose payment names it. */
async function incomingFrom(ctx: ToolContext, payer: string, inMonth: string | undefined) {
  const { rows, truncated } = await listIncomingLines(ctx.db, ctx.actor, { month: inMonth });
  const byPayer = new Map<string, IncomingLine[]>();
  for (const row of rows) {
    const key = payerKey(row);
    const lines = byPayer.get(key);
    if (lines) lines.push(row);
    else byPayer.set(key, [row]);
  }
  const payers = [...byPayer];
  const byName = findByEar(
    payer,
    payers.map(([name, lines]) => ({ item: lines, names: [name] })),
  );
  const byPurpose = byName.verdict === "none";
  const { verdict, count, found } = byPurpose
    ? findByEar(
        payer,
        payers.map(([, lines]) => ({
          item: lines,
          names: [...new Set(lines.flatMap((l) => l.purpose ?? []))],
        })),
      )
    : byName;
  const client = await clientNames(
    ctx,
    found.flatMap((f) => f.item.map((l) => l.clientId)),
  );
  return {
    verdict,
    count,
    complete: !truncated,
    month: inMonth ?? "all",
    ...(byPurpose && count > 0 && { found_in: "the purpose of the payment, not the payer's name" }),
    payers: found.map(({ item: lines }) => {
      const linked = [...new Set(lines.flatMap((l) => l.clientId ?? []))];
      return {
        name: text(lines[0]!.counterpartyName),
        linked_to_clients: can(ctx.actor, "register.read")
          ? linked.slice(0, PAYER_LINES).map(client)
          : "no_access",
        payments_not_linked_to_a_client: lines.filter((l) => !l.clientId).length,
        sum_lei: lei(sumBani(lines, (l) => l.amountBani)),
        payments: listed(
          lines,
          (l) => ({
            on: l.bookingDate,
            amount_lei: lei(l.amountBani),
            purpose: text(l.purpose, 120),
          }),
          { shown: PAYER_LINES },
        ),
      };
    }),
  };
}

/** Only money that came in: outgoing lines name people and their pay, which she never tells. */
export const bankIncoming = tool({
  name: "bank_incoming",
  description:
    "Money that came to the company's bank account in a month, as in the bank statement: matched to a client, waiting for review, or unmatched. With a payer: everything that payer sent, also one who is not among our clients.",
  input: z.object({
    month: month.optional(),
    kind: z.enum(["matched", "review", "unmatched"]).default("matched"),
    payer: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .optional()
      .describe("Payer's name as heard; searches all months unless one is given, and any kind"),
  }),
  async run(ctx, input) {
    if (input.payer) return { data: await incomingFrom(ctx, input.payer, input.month) };
    const which = input.month ?? todayInChisinau(ctx.now).slice(0, 7);
    const { rows, counts } = await listBankTransactions(ctx.db, ctx.actor, {
      tab: input.kind,
      month: which,
    });
    const incoming = rows.filter((r) => r.direction === "credit");
    return {
      data: {
        month: which,
        waiting_for_review_all_months: counts.review,
        unmatched_all_months: counts.unmatched,
        ...listed(
          incoming,
          (r) => ({
            on: r.bookingDate,
            amount_lei: lei(r.amountBani),
            from: text(r.counterpartyName),
            purpose: text(r.purpose, 120),
          }),
          { cut: rows.length >= BANK_LINES },
        ),
      },
    };
  },
});

/** Never the spending of the month: its categories hold pay. */
export const companyFigures = tool({
  name: "company_figures",
  description:
    "What needs attention in the company now: counts of overdue work, stops, orders, offers; the debt total by age.",
  input: z.object({}),
  async run(ctx: ToolContext) {
    const f = await getStartFigures(ctx.db, ctx.actor, { now: () => ctx.now });
    const d = f.debtors;
    return {
      data: {
        today: f.today,
        counts: f.counts,
        debt: d
          ? {
              overdue_lei: lei(d.overdueBani),
              overdue_clients: d.overdueClients,
              not_due_yet_lei: lei(d.buckets.current),
              days_1_30_lei: lei(d.buckets.d1_30),
              days_31_60_lei: lei(d.buckets.d31_60),
              days_61_90_lei: lei(d.buckets.d61_90),
              over_90_days_lei: lei(d.buckets.d90_plus),
            }
          : "no_access",
        month_ends: lastDayOfMonth(f.today.slice(0, 7)),
        can_see_money: can(ctx.actor, READ),
      },
    };
  },
});
