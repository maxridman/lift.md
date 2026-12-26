import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createFakeAssistantModel } from "../../src/integrations/anthropic/assistant-fake";
import { ClaudeError } from "../../src/integrations/anthropic/structurer";
import { createFakeWebSearch } from "../../src/integrations/anthropic/web-search-fake";
import { getAssistantUse, saveAssistantBudget } from "../../src/modules/assistant";
import {
  cancelRequest,
  createRequest,
  getPartSearch,
  getRequest,
  listPartSearches,
  runPartSearch,
  startPartSearch,
  sweepPartSearches,
} from "../../src/modules/procurement";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound } from "../../src/platform/problem";
import { partSearchWorker } from "../../src/worker/handlers/part-search";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Searching the web for a part (ADR-108) with fake models: only what the
 * pages say is shown, nothing about a client leaves, the budget is never
 * passed, and a paid search isn't paid twice.
 */
describeWithDb("part search", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let buyer: UserActor;
  let finder: ReturnType<typeof createFakeWebSearch>;
  let sorter: ReturnType<typeof createFakeAssistantModel>;
  let request: { id: string; lines: { id: string }[] };
  let now: Date;
  const deps = { now: () => now };
  const NUMBER = "GCA26800KX1";
  const page = {
    url: "https://www.parts.example.com/1",
    title: `${NUMBER} board original`,
    quotes: ["US$ 45.50 per piece"],
  };
  const offer = {
    source: 1,
    relation: "same",
    seller: null,
    country: null,
    price: "US$ 45.50",
    minQuantity: null,
    condition: "new_original",
  };

  const actor = (userId: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "global_admin",
    permissions: new Set(perms),
    requestId: newId(),
  });
  const rows = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows;
  type Input = Parameters<typeof startPartSearch>[2];
  const start = (over: Partial<Input> = {}, who = buyer) =>
    startPartSearch(
      db,
      who,
      {
        requestId: request.id,
        lineId: request.lines[0]!.id,
        partName: "Door board",
        partNumber: NUMBER,
        ...over,
      },
      deps,
    );
  const work = (
    searchId: string,
    models: { finder: typeof finder; sorter: typeof sorter } | null = { finder, sorter },
  ) =>
    runPartSearch(
      db,
      partSearchWorker(newId()),
      { payload: { searchId } },
      { ...deps, models: models ?? undefined },
    );
  const good = () => {
    finder.find([page]);
    sorter.answer({ candidates: [offer] });
  };
  const newRequest = async (code: string | null = null) => {
    const { id } = await createRequest(
      db,
      buyer,
      {
        origin: "manual",
        lines: ["Door board", "Roller"].map((name) => ({
          name,
          code: name === "Roller" ? null : code,
          quantity: "1",
          unit: "buc",
        })),
      },
      deps,
    );
    return { id, lines: (await getRequest(db, buyer, { id })).lines };
  };

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    buyer = actor(await createUser(db, { role: "global_admin" }), PERMISSION_CODES);
  });
  beforeEach(async () => {
    now = new Date();
    finder = createFakeWebSearch();
    sorter = createFakeAssistantModel();
    for (const table of [
      "assistant.paid_call",
      "assistant.budget_notice",
      "procurement.sourcing_candidate",
      "procurement.sourcing_search",
    ]) {
      await db.execute(sql.raw(`DELETE FROM ${table}`));
    }
    await db.execute(sql`UPDATE assistant.settings SET monthly_budget_cents = 3000 WHERE id = 2`);
    request = await newRequest();
  });
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("finds an offer, shows it as the page writes it, and counts what it cost", async () => {
    const asked = await start({ make: "Otis" });
    expect(asked).toMatchObject({ state: "pending", offers: [] });
    good();
    expect(await work(asked.id)).toBe("done");
    expect(await work(asked.id)).toBe("skipped");
    expect(finder.asked).toEqual([`Part: Door board\nPart number: ${NUMBER}\nMake: Otis`]);
    const shown = await getPartSearch(db, buyer, { id: asked.id });
    expect(shown).toMatchObject({
      state: "done",
      offers: [
        {
          match: "exact",
          url: page.url,
          site: "parts.example.com",
          priceText: "US$ 45.50",
          price: { amount: "45.50", currency: "USD" },
          condition: "new_original",
        },
      ],
    });
    expect(await listPartSearches(db, buyer, { id: request.id }, deps)).toEqual([shown]);
    const use = await getAssistantUse(db, buyer, deps);
    expect(use.search.lines.map((l) => [l.purpose, l.calls])).toEqual([
      ["find", 1],
      ["sort", 1],
    ]);
    // 50,000 tokens in, 1,000 out and 2 searches: $0.10 + $0.01 + $0.02; then $0.002 + $0.001.
    expect(use.search.spentMicroUsd).toBe(133_000);
    expect(use.spentMicroUsd).toBe(0);
    expect(
      await rows(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${asked.id} ORDER BY occurred_at, id`,
      ),
    ).toEqual([
      { action: "procurement.part_search.start" },
      { action: "procurement.part_search.finish" },
    ]);
    expect(await rows(sql`SELECT found FROM procurement.sourcing_search`)).toEqual([
      { found: null },
    ]);
  });

  it("asks nothing more when the web has nothing", async () => {
    const asked = await start();
    finder.find([]);
    expect(await work(asked.id)).toBe("done");
    expect(sorter.asked).toHaveLength(0);
    expect(await getPartSearch(db, buyer, { id: asked.id })).toMatchObject({ offers: [] });
  });

  it("shows the same number's recent result before paying again", async () => {
    const first = await start();
    // Pressed twice, or by two buyers: one search.
    expect((await start({ partNumber: "gca-26800-kx1" })).id).toBe(first.id);
    good();
    await work(first.id);
    // Shown for the item it is asked for now.
    const lineId = request.lines[1]!.id;
    expect(await start({ lineId })).toMatchObject({ id: first.id, lineId, state: "done" });
    expect((await start({ again: true })).id).not.toBe(first.id);
    now = new Date(now.getTime() + 8 * 86_400_000);
    expect((await start({ partNumber: NUMBER, again: false })).id).not.toBe(first.id);
  });

  it("never sends a client, an elevator or a contact", async () => {
    await db.execute(sql`INSERT INTO register.client (id, legal_name, legal_address, created_by, updated_by)
      VALUES (${newId()}, 'Casa Înaltă SRL', 'Chisinau', ${buyer.userId}, ${buyer.userId})`);
    for (const note of ["for L10001", "call 069123456", "for casa inalta", "Alfa SRL"]) {
      await expect(start({ note })).rejects.toMatchObject({
        errors: [{ path: "note", code: "part_search_private" }],
      });
    }
    await expect(start({ partNumber: null })).rejects.toMatchObject({
      errors: [{ path: "partNumber", code: "part_search_vague" }],
    });
    expect(await rows(sql`SELECT id FROM procurement.sourcing_search`)).toEqual([]);
  });

  it("needs every right, an open request and one of its items", async () => {
    for (const missing of [
      "procurement.sourcing.use",
      "procurement.manage",
      "procurement.quote.read",
    ] as const) {
      const who = actor(
        buyer.userId,
        PERMISSION_CODES.filter((p) => p !== missing),
      );
      await expect(start({}, who)).rejects.toThrow(Forbidden);
      await expect(getPartSearch(db, who, { id: newId() })).rejects.toThrow(Forbidden);
      await expect(listPartSearches(db, who, { id: request.id })).rejects.toThrow(Forbidden);
    }
    await expect(start({ lineId: newId() })).rejects.toThrow(NotFound);
    const { version } = (await getRequest(db, buyer, { id: request.id })).request;
    await cancelRequest(db, buyer, { id: request.id, version, reason: "not needed" });
    await expect(start()).rejects.toMatchObject({ code: "quotes_closed" });
  });

  it("stops when the person lost the right meanwhile", async () => {
    const gone = actor(await createUser(db, { role: "sales" }), PERMISSION_CODES);
    const asked = await start({}, gone);
    expect(await work(asked.id)).toBe("no_access");
    expect(finder.asked).toHaveLength(0);
  });

  it("stops at its own budget and tells the Global Admin, without touching the assistant's", async () => {
    const { search } = await getAssistantUse(db, buyer, deps);
    expect(search.budgetUsd).toBe(30);
    await saveAssistantBudget(db, buyer, {
      line: "search",
      monthlyBudgetUsd: 0,
      version: search.version,
    });
    const asked = await start();
    expect(await work(asked.id)).toBe("budget");
    expect(finder.asked).toHaveLength(0);
    expect(await rows(sql`SELECT line, level FROM assistant.budget_notice`)).toEqual([
      { line: "search", level: "reached" },
    ]);
    expect((await getAssistantUse(db, buyer, deps)).budgetUsd).toBe(50);
    expect(
      await rows(
        sql`SELECT DISTINCT template FROM notifications.notification WHERE template LIKE 'assistant.%'`,
      ),
    ).toEqual([{ template: "assistant.search_budget.reached" }]);
  });

  it("tries once more, and doesn't pay for the web search twice", async () => {
    const asked = await start();
    finder.find([page]);
    sorter.fail(new ClaudeError(529, false));
    await expect(work(asked.id)).rejects.toThrow("529");
    expect(await getPartSearch(db, buyer, { id: asked.id })).toMatchObject({ state: "pending" });
    sorter.answer({ candidates: [offer] });
    expect(await work(asked.id)).toBe("done");
    expect(finder.asked).toHaveLength(1);
  });

  it("gives up after the second failure, a refusal, or without a key", async () => {
    const twice = await start();
    finder.fail(new Error("timeout"));
    finder.fail(new Error("timeout"));
    await expect(work(twice.id)).rejects.toThrow("timeout");
    expect(await work(twice.id)).toBe("unavailable");
    // A call without an answer may be billed: both stay reserved.
    expect((await getAssistantUse(db, buyer, deps)).search.spentMicroUsd).toBeGreaterThan(
      1_000_000,
    );

    const refused = await start();
    finder.unusable("refusal");
    expect(await work(refused.id)).toBe("unavailable");
    expect(await work((await start()).id, null)).toBe("not_configured");
  });

  it("comes back for a search whose worker was stopped halfway, and never gives up one in work", async () => {
    const asked = await start();
    let stopped: Promise<unknown> = Promise.resolve();
    const other = {
      ...finder,
      search: async () => {
        stopped = expect(work(asked.id)).rejects.toThrow("still held");
        await stopped;
        const late = { now: () => new Date(now.getTime() + 60_000) };
        expect(await sweepPartSearches(db, partSearchWorker(newId()), late)).toMatchObject({
          failed: 0,
        });
        throw new Error("stopped");
      },
    };
    await expect(work(asked.id, { finder: other, sorter })).rejects.toThrow("stopped");
    good();
    expect(await work(asked.id)).toBe("done");

    // Long waiting, then taken: the sweep leaves it alone while it is held.
    const slow = await start({ partNumber: "SLOW-1" });
    now = new Date(now.getTime() + 40 * 60_000);
    finder.find([]);
    const during = {
      ...finder,
      search: async (input: { prompt: string }) => {
        expect(await sweepPartSearches(db, partSearchWorker(newId()), deps)).toMatchObject({
          failed: 0,
        });
        return finder.search(input);
      },
    };
    expect(await work(slow.id, { finder: during, sorter })).toBe("done");
  });

  it("shows a result found for the same number on every item that has it", async () => {
    const asked = await start();
    good();
    await work(asked.id);
    const other = await newRequest(NUMBER.toLowerCase());
    expect(await listPartSearches(db, buyer, { id: other.id }, deps)).toMatchObject([
      { id: asked.id, requestId: other.id, lineId: other.lines[0]!.id, offers: [{ position: 0 }] },
    ]);
  });

  it("needs no right to see the clients to be stopped from naming one", async () => {
    const without = actor(
      buyer.userId,
      PERMISSION_CODES.filter((p) => p !== "register.read"),
    );
    expect(await start({}, without)).toMatchObject({ state: "pending" });
  });

  it("limits a person's searches in a day, also started at once", async () => {
    for (let i = 0; i < 18; i += 1) await start({ partNumber: `PART-${i}-X` });
    const last = await Promise.allSettled(
      ["A", "B", "C", "D"].map((x) => start({ partNumber: `PART-${x}${x}-X` })),
    );
    expect(last.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    await expect(start({ partNumber: "PART-20-X" })).rejects.toMatchObject({
      code: "part_search_daily_limit",
    });
  });

  it("sweeps: gives up lost searches and forgets offers after 30 days", async () => {
    const found = await start();
    good();
    await work(found.id);
    const lost = await start({ partNumber: "LOST-1" });
    const worker = partSearchWorker(newId());
    expect(await sweepPartSearches(db, worker, deps)).toEqual({ failed: 0, deleted: 0 });
    now = new Date(now.getTime() + 31 * 60_000);
    expect(await sweepPartSearches(db, worker, deps)).toEqual({ failed: 1, deleted: 0 });
    expect(await getPartSearch(db, buyer, { id: lost.id })).toMatchObject({
      failure: "unavailable",
    });
    now = new Date(now.getTime() + 31 * 86_400_000);
    expect(await sweepPartSearches(db, worker, deps)).toEqual({ failed: 0, deleted: 1 });
    expect(await listPartSearches(db, buyer, { id: request.id }, deps)).toEqual([]);
  });
});
