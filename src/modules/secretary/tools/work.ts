import { z } from "zod";

import { getSavings, listRequests } from "@/modules/procurement";
import { getProject, listProjects } from "@/modules/projects";
import { getRosterWeek, listMyDay } from "@/modules/roster";
import { getBoard, listOffersAwaitingApproval, listSalesContracts } from "@/modules/sales";
import { listOpenStops, listRequestedParts, listUpsDue } from "@/modules/servicing";
import { listCalendar, listTasks } from "@/modules/tasks";
import { listTenders } from "@/modules/tenders";
import { can } from "@/platform/actor";
import { addDays, chisinauTimeOn, todayInChisinau } from "@/platform/dates";

import { ROWS } from "../engine/limits";
import {
  clientNames,
  day,
  elevatorLabels,
  lei,
  listed,
  minute,
  projectLink,
  staffNames,
  sumBani,
  text,
  tool,
  unknownRecord,
} from "./kit";
import { clientRef, elevatorRef } from "./register";

/** The servicing queues hand out at most this many rows. */
const QUEUE_LIMIT = 200;
const LIST_LIMIT = 500;

export const stoppedElevators = tool({
  name: "stopped_elevators",
  description: "Elevators out of service now, the longest first: where, since when, who is on it.",
  input: z.object({}),
  async run(ctx) {
    const today = todayInChisinau(ctx.now);
    const stops = await listOpenStops(ctx.db, ctx.actor, { upTo: today });
    const shown = stops.slice(0, ROWS);
    const [label, who] = await Promise.all([
      elevatorLabels(
        ctx,
        shown.map((s) => s.elevatorId),
      ),
      staffNames(ctx),
    ]);
    return {
      data: {
        today,
        ...listed(
          stops,
          (s) => ({
            ...label(s.elevatorId),
            stopped_since: s.from,
            serviced_by: s.assigneeIds.map(who).filter(Boolean),
          }),
          { cut: stops.length >= QUEUE_LIMIT },
        ),
      },
    };
  },
});

export const serviceQueue = tool({
  name: "service_queue",
  description:
    "Work waiting in servicing: spare parts waiting for approval, or UPS batteries due for their half-yearly check.",
  input: z.object({ what: z.enum(["parts", "ups_checks"]) }),
  async run(ctx, { what }) {
    if (what === "parts") {
      const parts = await listRequestedParts(ctx.db, ctx.actor);
      const label = await elevatorLabels(
        ctx,
        parts.slice(0, ROWS).map((p) => p.elevatorId),
      );
      return {
        data: listed(
          parts,
          (p) => ({
            ...label(p.elevatorId),
            part: text(p.partName),
            quantity: p.quantity,
            unit: p.unit,
            installed_on: p.installedOn,
            price_lei: lei(p.unitPriceBani),
          }),
          { cut: parts.length >= QUEUE_LIMIT },
        ),
      };
    }
    const checks = (await listUpsDue(ctx.db, ctx.actor, { now: () => ctx.now })).filter(
      (u) => u.due,
    );
    const label = await elevatorLabels(
      ctx,
      checks.slice(0, ROWS).map((u) => u.elevatorId),
    );
    return {
      data: listed(checks, (u) => ({
        ...label(u.elevatorId),
        last_check: u.lastOn,
        due_on: u.dueOn,
      })),
    };
  },
});

export const projects = tool({
  name: "projects",
  description:
    "Installation projects: which are open, at what stage, for which client, until when.",
  input: z.object({
    status: z.enum(["active", "on_hold", "completed", "cancelled"]).optional(),
    stage: z.enum(["configuration", "ordering", "procurement", "installation"]).optional(),
    client: clientRef.optional(),
    text: z.string().trim().max(100).optional().describe("Part of the project's title or number"),
  }),
  async run(ctx, input) {
    const known = input.client ? ctx.refs.find("client", input.client) : null;
    if (input.client && !known) return unknownRecord("client");
    const rows = await listProjects(ctx.db, ctx.actor, {
      status: input.status,
      stage: input.stage,
      clientId: known?.id,
      q: input.text || undefined,
      limit: LIST_LIMIT,
    });
    const name = await clientNames(
      ctx,
      rows.slice(0, ROWS).map((p) => p.clientId),
    );
    return {
      data: listed(
        rows,
        (p) => ({
          project: ctx.refs.of("project", p.id, `${p.number}, ${p.title}`),
          number: p.number,
          title: text(p.title),
          client: name(p.clientId),
          status: p.status,
          stage: p.currentStage,
          planned_start: p.plannedStart,
          planned_end: p.plannedEnd,
        }),
        { cut: rows.length >= LIST_LIMIT },
      ),
    };
  },
});

export const projectCard = tool({
  name: "project_card",
  description: "One project: its stages, manager, dates and what was ordered for it.",
  input: z.object({ project: z.string().max(20).describe("Record name from projects") }),
  async run(ctx, input) {
    const known = ctx.refs.find("project", input.project);
    if (!known) return unknownRecord("project");
    const { project: p, stages } = await getProject(ctx.db, ctx.actor, { id: known.id });
    ctx.refs.touch(known.ref);
    const [name, who] = await Promise.all([clientNames(ctx, [p.clientId]), staffNames(ctx)]);
    const orders = can(ctx.actor, "procurement.read")
      ? await listRequests(ctx.db, ctx.actor, { projectId: p.id, limit: 50 })
      : null;
    return {
      data: {
        number: p.number,
        title: text(p.title),
        client: name(p.clientId),
        manager: who(p.managerId),
        status: p.status,
        status_reason: text(p.statusReason),
        description: text(p.description),
        stage: p.currentStage,
        planned_start: p.plannedStart,
        planned_end: p.plannedEnd,
        stages: stages.map((s) => ({
          stage: s.kind,
          started: day(s.startedAt),
          completed: day(s.completedAt),
        })),
        orders: orders
          ? listed(orders, orderOf, { shown: 8, cut: orders.length >= 50 })
          : "no_access",
      },
      links: [projectLink(p.id, `${p.number}, ${p.title}`)],
    };
  },
});

const orderOf = (r: Awaited<ReturnType<typeof listRequests>>[number]) => ({
  number: r.request.number,
  status: r.request.status,
  first_item: text(r.firstItem),
  items: r.lineCount,
  supplier: text(r.supplierName),
  ordered: day(r.request.orderedAt),
  expected: r.request.expectedOn,
  needed_by: r.request.neededBy,
});

export const purchases = tool({
  name: "purchases",
  description:
    "Purchase requests and orders: what is ordered, late or received; or how much purchasing saved in a year.",
  input: z.object({
    what: z.enum(["open", "late", "received", "savings"]).default("open"),
    elevator: elevatorRef.optional(),
    year: z.number().int().min(2025).max(2100).optional(),
  }),
  async run(ctx, input) {
    const today = todayInChisinau(ctx.now);
    if (input.what === "savings") {
      const year = input.year ?? Number(today.slice(0, 4));
      const s = await getSavings(ctx.db, ctx.actor, { year }, { now: () => ctx.now });
      return {
        data: {
          year: s.year,
          complete: !s.truncated,
          saved_lei: lei(s.savedBani),
          bought_for_lei: lei(s.costBani),
          orders_counted: s.counted,
          orders_not_counted: s.notCounted,
        },
      };
    }
    const known = input.elevator ? ctx.refs.find("elevator", input.elevator) : null;
    if (input.elevator && !known) return unknownRecord("elevator");
    const rows = await listRequests(ctx.db, ctx.actor, {
      statuses: {
        open: ["new", "ordered", "partially_received"] as const,
        late: ["ordered", "partially_received"] as const,
        received: ["received"] as const,
      }[input.what].slice(),
      elevatorId: known?.id,
      ...(input.what === "late" ? { expectedBefore: today } : {}),
      limit: LIST_LIMIT,
    });
    return { data: { today, ...listed(rows, orderOf, { cut: rows.length >= LIST_LIMIT }) } };
  },
});

export const sales = tool({
  name: "sales",
  description:
    "Sales: open deals by stage, offers waiting for approval, or signed sales contracts.",
  input: z.object({
    what: z.enum(["deals", "offers_to_approve", "contracts"]),
    text: z.string().trim().max(100).optional().describe("Part of a deal's title"),
  }),
  async run(ctx, input) {
    if (input.what === "offers_to_approve") {
      const rows = await listOffersAwaitingApproval(ctx.db, ctx.actor);
      const name = await clientNames(
        ctx,
        rows.map((r) => r.clientId),
      );
      return {
        data: listed(
          rows,
          (o) => ({
            number: o.number,
            title: text(o.title),
            client: name(o.clientId),
            total_lei: lei(o.grossBani),
            submitted: day(o.submittedAt),
          }),
          { cut: rows.length >= LIST_LIMIT },
        ),
      };
    }
    if (input.what === "contracts") {
      const rows = await listSalesContracts(ctx.db, ctx.actor, {});
      const live = rows.filter((c) => c.status !== "cancelled");
      const name = await clientNames(
        ctx,
        live.slice(0, ROWS).map((c) => c.clientId),
      );
      return {
        data: {
          total_lei: lei(sumBani(live, (c) => c.totalGrossBani)),
          ...listed(
            live,
            (c) => ({
              title: text(c.title),
              client: name(c.clientId),
              status: c.status,
              total_lei: lei(c.totalGrossBani),
              created: day(c.createdAt),
            }),
            { cut: rows.length >= LIST_LIMIT },
          ),
        },
      };
    }
    const rows = await getBoard(
      ctx.db,
      ctx.actor,
      { q: input.text || undefined },
      { now: () => ctx.now },
    );
    const open = rows.filter((o) => !o.closedAt);
    const [name, who] = await Promise.all([
      clientNames(
        ctx,
        open.slice(0, ROWS).map((o) => o.clientId),
      ),
      staffNames(ctx),
    ]);
    const stages = new Map<string, number>();
    for (const o of open) stages.set(o.stage, (stages.get(o.stage) ?? 0) + 1);
    return {
      data: {
        by_stage: Object.fromEntries(stages),
        estimated_total_lei: lei(sumBani(open, (o) => o.estimatedBani ?? 0n)),
        ...listed(open, (o) => ({
          number: o.number,
          title: text(o.title),
          stage: o.stage,
          client: name(o.clientId) ?? text(o.prospectName),
          owner: who(o.ownerId),
          estimated_lei: lei(o.estimatedBani),
        })),
      },
    };
  },
});

export const tenders = tool({
  name: "tenders",
  description:
    "Public tenders from MTender: new suggestions, ones the company takes part in, or past.",
  input: z.object({
    list: z.enum(["suggestions", "participating", "declined", "closed"]).default("participating"),
  }),
  async run(ctx, input) {
    const { rows, counts } = await listTenders(
      ctx.db,
      ctx.actor,
      { tab: input.list, limit: 100 },
      { now: () => ctx.now },
    );
    return {
      data: {
        counts,
        ...listed(
          rows,
          (t) => ({
            title: text(t.title),
            buyer: text(t.buyerName),
            region: text(t.region),
            value: lei(t.valueBani),
            currency: t.currency,
            bid_deadline: t.bidDeadline ? minute(t.bidDeadline) : null,
            our_status: t.participationStatus,
          }),
          { cut: rows.length >= 100 },
        ),
      },
    };
  },
});

export const roster = tool({
  name: "roster",
  description:
    "Who works where: a team's week (maintenance or installation), or the caller's own day.",
  input: z.object({
    team: z.enum(["my_day", "maintenance", "installation"]),
    day: z.iso.date().optional().describe("One day, or the week that holds it"),
    whole_week: z.boolean().default(false),
  }),
  async run(ctx, input) {
    const deps = { now: () => ctx.now };
    if (input.team === "my_day") {
      const other = input.day && input.day !== todayInChisinau(ctx.now);
      if (other || input.whole_week) {
        return {
          data: {
            error: "my_day is today only. For another day ask for the team, then find the caller.",
          },
        };
      }
      const mine = await listMyDay(ctx.db, ctx.actor, deps);
      return { data: listed(mine, (v) => visitOf(v)) };
    }
    const on = input.day ?? todayInChisinau(ctx.now);
    const week = await getRosterWeek(ctx.db, ctx.actor, { team: input.team, week: on }, deps);
    const people = new Map(week.people.map((p) => [p.id, p.name]));
    const entries = week.entries.filter(
      (e) => e.status !== "cancelled" && (input.whole_week || (e.startOn <= on && e.endOn >= on)),
    );
    return {
      data: {
        day: on,
        whole_week: input.whole_week,
        only_own_entries: week.ownOnly,
        team_size: week.people.length,
        ...listed(entries, (e) => ({ person: people.get(e.personId) ?? null, ...visitOf(e) }), {
          shown: 30,
        }),
      },
    };
  },
});

const visitOf = (v: Awaited<ReturnType<typeof listMyDay>>[number]) => ({
  from: v.startOn,
  to: v.endOn,
  status: v.status,
  where: text(v.target.label),
  detail: text(v.target.detail),
  note: text(v.note, 120),
});

export const tasks = tool({
  name: "tasks",
  description:
    "The caller's tasks (assigned to them, or given by them), everyone's for those allowed, or their calendar with meetings.",
  input: z.object({
    what: z.enum(["mine", "given", "all", "calendar"]).default("mine"),
    from: z.iso.date().optional().describe("Calendar only; today when left out"),
    days: z.number().int().min(1).max(31).default(1).describe("Calendar only"),
  }),
  async run(ctx, input) {
    const who = await staffNames(ctx);
    if (input.what === "calendar") {
      const from = input.from ?? todayInChisinau(ctx.now);
      const entries = await listCalendar(ctx.db, ctx.actor, {
        from: chisinauTimeOn(from, 0).toISOString(),
        to: chisinauTimeOn(addDays(from, input.days), 0).toISOString(),
      });
      const known = entries.filter((e) => e.kind !== "busy");
      return {
        data: {
          from,
          days: input.days,
          ...listed(known, (e) => ({
            kind: e.kind,
            title: text(e.title),
            ...(e.kind === "meeting"
              ? {
                  start: minute(e.start),
                  end: minute(e.end),
                  place: text(e.location, 100),
                  with: e.userIds.map(who).filter(Boolean),
                }
              : { due: e.dueOn, status: e.status }),
          })),
        },
      };
    }
    const today = todayInChisinau(ctx.now);
    const rows = await listTasks(ctx.db, ctx.actor, {
      side: input.what,
      status: "open",
      limit: LIST_LIMIT,
    });
    return {
      data: {
        today,
        overdue: rows.filter((t) => t.dueOn !== null && t.dueOn < today).length,
        ...listed(
          rows,
          (t) => ({
            title: text(t.title),
            details: text(t.description, 160),
            due: t.dueOn,
            priority: t.priority,
            for: who(t.assigneeId),
            from: who(t.createdBy),
          }),
          { cut: rows.length >= LIST_LIMIT },
        ),
      },
    };
  },
});
