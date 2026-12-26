/**
 * Demo projects and procurement (M4 phase 8): after the register is loaded,
 * `db:seed` adds three installation projects at different stages with about
 * fifteen tasks, two suppliers and five purchase requests (new, ordered,
 * partly received, received), so the projects and procurement screens have
 * something to show. Runs once: when a "Demo:" project exists it changes
 * nothing. Everything goes through the real services (authorized, validated,
 * audited); all names are made up.
 */
import type { NodePgDatabase } from "drizzle-orm/node-postgres";

import { createFakeAssistantModel } from "../../src/integrations/anthropic/assistant-fake";
import { createFakeWebSearch } from "../../src/integrations/anthropic/web-search-fake";
import {
  chooseQuote,
  createQuote,
  createRequest,
  createSupplier,
  getRequest,
  markOrdered,
  receiveLines,
  runPartSearch,
  setSafetyKind,
  startPartSearch,
} from "../../src/modules/procurement";
import {
  advanceStage,
  createFakeCrew,
  createFakePrepayment,
  createProject,
  createTask,
  listProjects,
  setTaskStatus,
} from "../../src/modules/projects";
import { listElevators } from "../../src/modules/register";
import { actingUser, type ActorContext } from "../../src/platform/actor";
import { addDays, todayInChisinau } from "../../src/platform/dates";

export const DEMO_PROJECT_PREFIX = "Demo:";

type Stage = "configuration" | "ordering" | "procurement" | "installation";

interface DemoTask {
  stage: Stage;
  title: string;
  department?: string;
  done?: boolean;
  dueInDays?: number;
}

const PROJECTS: { title: string; description: string; stage: Stage; tasks: DemoTask[] }[] = [
  {
    title: `${DEMO_PROJECT_PREFIX} passenger lift, 9 stops`,
    description: "New 630 kg passenger lift in a new residential block.",
    stage: "configuration",
    tasks: [
      { stage: "configuration", title: "Measure the shaft", done: true },
      { stage: "configuration", title: "Agree the cabin finish with the client", dueInDays: 5 },
      { stage: "configuration", title: "Prepare the offer drawing", department: "projects" },
      { stage: "ordering", title: "Send the order to the factory", dueInDays: 14 },
      { stage: "installation", title: "Book the installation crew", department: "installation" },
    ],
  },
  {
    title: `${DEMO_PROJECT_PREFIX} cargo lift replacement`,
    description: "Replace a 1000 kg cargo lift in a warehouse; the old one is dismantled first.",
    stage: "procurement",
    tasks: [
      { stage: "configuration", title: "Survey the old lift", done: true },
      { stage: "ordering", title: "Confirm the factory order", done: true },
      { stage: "procurement", title: "Track the rails delivery", department: "procurement" },
      { stage: "procurement", title: "Clear customs for the drive", dueInDays: 7 },
      { stage: "installation", title: "Plan the dismantling", department: "installation" },
    ],
  },
  {
    title: `${DEMO_PROJECT_PREFIX} modernization of two lifts`,
    description: "New controllers and doors for two lifts in an office building.",
    stage: "ordering",
    tasks: [
      { stage: "configuration", title: "Check the machine rooms", done: true },
      { stage: "ordering", title: "Choose the controller model", dueInDays: 3 },
      { stage: "ordering", title: "Order the landing doors", department: "procurement" },
      { stage: "installation", title: "Agree the stop dates with the tenants", dueInDays: 21 },
      { stage: "installation", title: "Prepare the safety plan", department: "installation" },
    ],
  },
];

const STAGES: Stage[] = ["configuration", "ordering", "procurement", "installation"];

export interface DemoProjectsResult {
  skipped: boolean;
  projects: number;
  tasks: number;
  suppliers: number;
  requests: number;
}

export async function seedDemoProjects(
  db: NodePgDatabase,
  actor: ActorContext,
  now: Date = new Date(),
): Promise<DemoProjectsResult> {
  const existing = await listProjects(db, actor, { q: DEMO_PROJECT_PREFIX, limit: 1 });
  if (existing.length > 0) {
    return { skipped: true, projects: 0, tasks: 0, suppliers: 0, requests: 0 };
  }
  const today = todayInChisinau(now);
  const me = actingUser(actor, "projects.manage");
  // Three different sites from the demo register.
  const { items } = await listElevators(db, actor, { limit: 200, status: "active" });
  const distinct = [...new Map(items.map((e) => [e.buildingId, e])).values()];
  const sites = distinct.length >= 6 ? distinct.slice(3, 6) : distinct.slice(0, 3);
  if (sites.length < PROJECTS.length) throw new Error("load the demo register first");

  const suppliers = [];
  for (const name of ["Demo Lift Components SRL", "Demo Hidraulica SRL"]) {
    suppliers.push(await createSupplier(db, actor, { name, phone: "+37322000000" }));
  }

  let tasks = 0;
  const projectIds: string[] = [];
  for (const [p, spec] of PROJECTS.entries()) {
    const site = sites[p]!;
    const { id } = await createProject(db, actor, {
      title: spec.title,
      clientId: site.clientId,
      buildingId: site.buildingId,
      managerId: me,
      plannedStart: addDays(today, -20 + p * 10),
      plannedEnd: addDays(today, 60 + p * 15),
      description: spec.description,
    });
    projectIds.push(id);
    for (const task of spec.tasks) {
      const created = await createTask(db, actor, {
        projectId: id,
        stage: task.stage,
        title: task.title,
        assigneeId: task.department ? null : me,
        departmentRole: task.department ?? null,
        dueOn: task.dueInDays === undefined ? null : addDays(today, task.dueInDays),
      });
      if (task.done) await setTaskStatus(db, actor, { id: created.id, status: "done" });
      tasks++;
    }
    for (const from of STAGES.slice(0, STAGES.indexOf(spec.stage))) {
      // Demo projects have no sales contract, so there is no prepayment to wait for.
      await advanceStage(
        db,
        actor,
        { id, from },
        { prepayment: createFakePrepayment(), crew: createFakeCrew() },
      );
    }
  }

  // Five requests: two new, ordered, partly received, received.
  const cargo = projectIds[1]!;
  const modern = projectIds[2]!;
  // Stays new: a safety part without its declaration and one nobody has named yet (ADR-106).
  const safety = await createRequest(db, actor, {
    origin: "manual",
    note: "Spare parts for servicing",
    lines: [
      { name: "Overspeed governor 1.0 m/s", code: "OG-240", quantity: "1", unit: "buc" },
      { name: "Landing door lock", code: "DL-01", quantity: "4", unit: "buc" },
    ],
  });
  const [governor] = (await getRequest(db, actor, { id: safety.id })).lines;
  await setSafetyKind(db, actor, {
    id: safety.id,
    version: 1,
    lineId: governor!.id,
    kind: "overspeed_governor",
  });
  const rails = await createRequest(db, actor, {
    origin: "project_stage",
    projectId: cargo,
    stage: "procurement",
    neededBy: addDays(today, 10),
    lines: [
      { name: "Guide rail T89", quantity: "24", unit: "buc" },
      { name: "Rail bracket", quantity: "48", unit: "buc" },
    ],
  });
  const doors = await createRequest(db, actor, {
    origin: "project_stage",
    projectId: modern,
    stage: "ordering",
    neededBy: addDays(today, 30),
    lines: [{ name: "Landing door 800 mm", code: "LD-800", quantity: "18", unit: "buc" }],
  });
  const oil = await createRequest(db, actor, {
    origin: "manual",
    note: "Stock for servicing",
    lines: [{ name: "Hydraulic oil", quantity: "60", unit: "l" }],
  });
  const ropes = await createRequest(db, actor, {
    origin: "manual",
    lines: [{ name: "Steel rope 10 mm", quantity: "200", unit: "m" }],
  });
  // Stays new, with two made-up quotes to compare (ADR-106).
  const [door] = (await getRequest(db, actor, { id: doors.id })).lines;
  const doorLine = { requestLineId: door!.id, quantity: "18", condition: "new_original" as const };
  await createQuote(db, actor, {
    requestId: doors.id,
    sellerName: "Demo Lift Factory",
    supply: "import",
    currency: "USD",
    fxRate: "17",
    fxDate: today,
    toBorder: "900",
    insurance: "0",
    inlandBani: 150_000n,
    deliveryDays: 45,
    lines: [{ ...doorLine, unitPrice: "210", tariffCode: "84313100", origin: "china" }],
  });
  await createQuote(db, actor, {
    requestId: doors.id,
    supplierId: suppliers[1]!.id,
    supply: "domestic",
    vatMode: "included",
    currency: "MDL",
    fxDate: today,
    inlandBani: 0n,
    deliveryDays: 14,
    lines: [{ ...doorLine, unitPrice: "6900" }],
  });

  await seedPartSearch(db, actor, { requestId: doors.id, lineId: door!.id });

  await markOrdered(db, actor, {
    id: rails.id,
    version: 1,
    supplierId: suppliers[0]!.id,
    orderReference: "DEMO-PO-1",
    expectedOn: addDays(today, 7),
  });
  const railLines = (await getRequest(db, actor, { id: rails.id })).lines;
  await receiveLines(db, actor, {
    id: rails.id,
    version: 2,
    lines: [{ lineId: railLines[0]!.id, quantity: "12" }],
  });
  await markOrdered(db, actor, { id: oil.id, version: 1, supplierId: suppliers[1]!.id });
  await markOrdered(db, actor, { id: ropes.id, version: 1, supplierId: suppliers[0]!.id });
  const ropeLines = (await getRequest(db, actor, { id: ropes.id })).lines;
  await receiveLines(db, actor, {
    id: ropes.id,
    version: 2,
    lines: [{ lineId: ropeLines[0]!.id, quantity: "200" }],
  });

  await seedSavings(db, actor, suppliers[0]!.id, today);

  return {
    skipped: false,
    projects: PROJECTS.length,
    tasks,
    suppliers: suppliers.length,
    requests: 7,
  };
}

/** The same made-up part ordered twice, the second time cheaper: what Savings shows (ADR-109). */
async function seedSavings(
  db: NodePgDatabase,
  actor: ActorContext,
  supplierId: string,
  today: string,
): Promise<void> {
  for (const [quantity, unitPrice] of [
    ["1", "3200"],
    ["2", "2650"],
  ] as const) {
    const { id } = await createRequest(db, actor, {
      origin: "manual",
      lines: [{ name: "Encoder 1024 ppr", code: "ENC-1024", quantity, unit: "buc" }],
    });
    const [line] = (await getRequest(db, actor, { id })).lines;
    const quoted = await createQuote(db, actor, {
      requestId: id,
      supplierId,
      supply: "domestic",
      vatMode: "included",
      currency: "MDL",
      fxDate: today,
      inlandBani: 0n,
      lines: [{ requestLineId: line!.id, quantity, unitPrice }],
    });
    await chooseQuote(db, actor, { id: quoted.id, version: 1, chosen: true });
    const { version } = (await getRequest(db, actor, { id })).request;
    await markOrdered(db, actor, { id, version, supplierId });
  }
}

/** What "Find Prices" shows (ADR-108): made-up shops found by the fakes, so nothing is sent or paid. */
async function seedPartSearch(
  db: NodePgDatabase,
  actor: ActorContext,
  part: { requestId: string; lineId: string },
): Promise<void> {
  const finder = createFakeWebSearch();
  const sorter = createFakeAssistantModel();
  finder.find([
    {
      url: "https://doors.example.com/ld-800",
      title: "LD-800 landing door, center opening",
      quotes: ["LD-800 landing door 800 mm, US$ 198.00, min. 5 pieces, original"],
    },
    {
      url: "https://parts.example.net/landing-door",
      title: "Landing door 800 mm for LD-800",
      quotes: ["Replacement for LD-800, US$ 145.00 per piece"],
    },
  ]);
  const offer = { seller: null, country: "China", minQuantity: null };
  sorter.answer({
    candidates: [
      {
        ...offer,
        source: 1,
        relation: "same",
        price: "US$ 198.00",
        minQuantity: "5 pieces",
        condition: "new_original",
      },
      {
        ...offer,
        source: 2,
        relation: "compatible",
        price: "US$ 145.00",
        condition: "new_compatible",
      },
    ],
  });
  const { id } = await startPartSearch(db, actor, {
    ...part,
    partName: "Landing door 800 mm",
    partNumber: "LD-800",
    make: null,
    model: null,
    note: null,
    again: false,
  });
  await runPartSearch(db, actor, { payload: { searchId: id } }, { models: { finder, sorter } });
}
