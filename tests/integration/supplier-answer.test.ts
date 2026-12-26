import { sql } from "drizzle-orm";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { createFakeAssistantModel } from "../../src/integrations/anthropic/assistant-fake";
import { ClaudeError } from "../../src/integrations/anthropic/structurer";
import { getAssistantUse, saveAssistantBudget } from "../../src/modules/assistant";
import {
  cancelRequest,
  createRequest,
  getRequest,
  getSupplierAnswer,
  readSupplierAnswer,
  runSupplierAnswer,
  sweepSupplierAnswers,
} from "../../src/modules/procurement";
import { PERMISSION_CODES, type PermissionCode, type UserActor } from "../../src/platform/actor";
import { newId } from "../../src/platform/ids";
import { Forbidden, NotFound } from "../../src/platform/problem";
import { partSearchWorker } from "../../src/worker/handlers/part-search";
import { createUser } from "../factories/identity";
import { createMigratedDatabase, describeWithDb, type TempDatabase } from "./db";

/*
 * Reading a supplier's pasted answer (ADR-109) with a fake model: only what
 * the supplier wrote reaches the draft, nothing private leaves, the text is
 * erased once read, and the search budget holds.
 */
describeWithDb("supplier answers", () => {
  let database: TempDatabase;
  let pool: Pool;
  let db: NodePgDatabase;
  let buyer: UserActor;
  let reader: ReturnType<typeof createFakeAssistantModel>;
  let request: { id: string; lines: { id: string }[] };
  let now: Date;
  const deps = { now: () => now };
  const ANSWER = `Dear friend, GCA26800KX1 is US$ 45.50 per piece, MOQ 5 pcs, original.
Shipping US$ 60, 15-20 days. Tel: +86 138 0013 8000, sales@foo-lift.example
Beneficiary: Foo Lift Co, account 6222 0000 1111 2222 333`;
  const said = {
    seller: null,
    items: [{ item: 1, price: "US$ 45.50", minQuantity: "5 pcs", condition: "new_original" }],
    delivery: "US$ 60",
    deliveryTime: "15-20 days",
    validUntil: "31 January",
  };

  const actor = (userId: string, perms: readonly PermissionCode[]): UserActor => ({
    kind: "user",
    userId,
    role: "global_admin",
    permissions: new Set(perms),
    requestId: newId(),
  });
  const rows = async (query: ReturnType<typeof sql>) => (await db.execute(query)).rows;
  const paste = (answer = ANSWER, who = buyer) =>
    readSupplierAnswer(db, who, { requestId: request.id, answer }, deps);
  const work = (answerId: string, model: typeof reader | null = reader) =>
    runSupplierAnswer(
      db,
      partSearchWorker(newId()),
      { payload: { answerId } },
      { ...deps, reader: model ?? undefined },
    );
  const read = (id: string, who = buyer) => getSupplierAnswer(db, who, { id });

  beforeAll(async () => {
    database = await createMigratedDatabase();
    pool = new Pool({ connectionString: database.url, max: 6 });
    db = drizzle(pool);
    buyer = actor(await createUser(db, { role: "global_admin" }), PERMISSION_CODES);
    await db.execute(sql`INSERT INTO register.client (id, legal_name, legal_address, created_by, updated_by)
      VALUES (${newId()}, 'Casa Înaltă SRL', 'Chisinau', ${buyer.userId}, ${buyer.userId})`);
  });
  beforeEach(async () => {
    now = new Date();
    reader = createFakeAssistantModel();
    for (const table of [
      "assistant.paid_call",
      "assistant.budget_notice",
      "procurement.answer_reading",
    ]) {
      await db.execute(sql.raw(`DELETE FROM ${table}`));
    }
    await db.execute(sql`UPDATE assistant.settings SET monthly_budget_cents = 3000 WHERE id = 2`);
    const { id } = await createRequest(
      db,
      buyer,
      {
        origin: "manual",
        lines: [
          { name: "Door board", code: "GCA26800KX1", quantity: "2", unit: "buc" },
          { name: "Roller for Casa Înaltă", code: null, quantity: "1", unit: "buc" },
        ],
      },
      deps,
    );
    request = { id, lines: (await getRequest(db, buyer, { id })).lines };
  });
  afterAll(async () => {
    await pool?.end();
    await database?.drop();
  });

  it("drafts only what is written, and sends no contacts, bank details or clients", async () => {
    const asked = await paste();
    expect(asked).toMatchObject({ state: "pending", draft: null });
    reader.answer(said);
    expect(await work(asked.id)).toBe("done");
    expect(await work(asked.id)).toBe("skipped");

    const sent = JSON.stringify(reader.asked);
    for (const hidden of ["8000", "sales@", "6222", "Foo Lift Co", "Casa"]) {
      expect(sent).not.toContain(hidden);
    }
    expect(sent).toContain("GCA26800KX1");
    expect(await read(asked.id)).toMatchObject({
      state: "done",
      draft: {
        currency: "USD",
        lines: [
          {
            requestLineId: request.lines[0]!.id,
            unitPrice: "45.50",
            minQuantity: "5 pcs",
            condition: "new_original",
          },
        ],
        delivery: "60.00",
        deliveryDays: 20,
        // Not in the answer: left out, whatever the model says.
        validText: null,
      },
    });
    expect(await rows(sql`SELECT answer FROM procurement.answer_reading`)).toEqual([
      { answer: null },
    ]);
    expect(await rows(sql`SELECT purpose FROM assistant.paid_call`)).toEqual([{ purpose: "read" }]);
    expect(
      await rows(
        sql`SELECT action FROM audit.audit_log WHERE entity_id = ${asked.id} ORDER BY occurred_at, id`,
      ),
    ).toEqual([
      { action: "procurement.supplier_answer.paste" },
      { action: "procurement.supplier_answer.read" },
    ]);
  });

  it("stops a client or an elevator ID before anything is stored", async () => {
    for (const text of ["Price US$ 5 for casa inalta", "US$ 5, for L10001"]) {
      await expect(paste(text)).rejects.toMatchObject({
        errors: [{ path: "answer", code: "supplier_answer_private" }],
      });
    }
    expect(await rows(sql`SELECT id FROM procurement.answer_reading`)).toEqual([]);
  });

  it("needs every right and an open request, and shows a reading only to its author", async () => {
    for (const missing of [
      "procurement.sourcing.use",
      "procurement.manage",
      "procurement.quote.read",
    ] as const) {
      const who = actor(
        buyer.userId,
        PERMISSION_CODES.filter((p) => p !== missing),
      );
      await expect(paste(ANSWER, who)).rejects.toThrow(Forbidden);
      await expect(read(newId(), who)).rejects.toThrow(Forbidden);
    }
    const asked = await paste();
    const other = actor(await createUser(db, { role: "global_admin" }), PERMISSION_CODES);
    await expect(read(asked.id, other)).rejects.toThrow(NotFound);

    const { version } = (await getRequest(db, buyer, { id: request.id })).request;
    await cancelRequest(db, buyer, { id: request.id, version, reason: "not needed" });
    await expect(paste(ANSWER, other)).rejects.toMatchObject({ code: "quotes_closed" });
  });

  it("reads one answer of a person at a time, and 40 in a day", async () => {
    const both = await Promise.allSettled([paste(), paste()]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    await expect(paste()).rejects.toMatchObject({ code: "supplier_answer_running" });
    await db.execute(
      sql`UPDATE procurement.answer_reading SET status = 'done', answer = NULL, finished_at = now()`,
    );
    await db.execute(sql`INSERT INTO procurement.answer_reading
        (id, request_id, status, created_by, created_at, finished_at)
      SELECT gen_random_uuid(), ${request.id}, 'done', ${buyer.userId}, now(), now()
      FROM generate_series(1, 39)`);
    await expect(paste()).rejects.toMatchObject({ code: "supplier_answer_daily_limit" });
  });

  it("stops when the person lost the right, at the budget, or without a key", async () => {
    const gone = actor(await createUser(db, { role: "sales" }), PERMISSION_CODES);
    expect(await work((await paste(ANSWER, gone)).id)).toBe("no_access");
    expect(await work((await paste()).id, null)).toBe("not_configured");
    const { search } = await getAssistantUse(db, buyer, deps);
    await saveAssistantBudget(db, buyer, {
      line: "search",
      monthlyBudgetUsd: 0,
      version: search.version,
    });
    const asked = await paste();
    expect(await work(asked.id)).toBe("budget");
    expect(await read(asked.id)).toMatchObject({ state: "failed", failure: "budget", draft: null });
    expect(reader.asked).toHaveLength(0);
  });

  it("tries once more, then gives up", async () => {
    const asked = await paste();
    reader.fail(new ClaudeError(529, false));
    await expect(work(asked.id)).rejects.toThrow("529");
    expect(await read(asked.id)).toMatchObject({ state: "pending" });
    reader.answer("not the agreed shape");
    expect(await work(asked.id)).toBe("unavailable");
    expect(await rows(sql`SELECT answer FROM procurement.answer_reading`)).toEqual([
      { answer: null },
    ]);
  });

  it("sweeps: gives up lost readings and erases drafts after 30 days", async () => {
    const done = await paste();
    reader.answer(said);
    await work(done.id);
    const lost = await paste();
    const worker = partSearchWorker(newId());
    expect(await sweepSupplierAnswers(db, worker, deps)).toEqual({ failed: 0, erased: 0 });
    now = new Date(now.getTime() + 16 * 60_000);
    expect(await sweepSupplierAnswers(db, worker, deps)).toEqual({ failed: 1, erased: 0 });
    expect(await read(lost.id)).toMatchObject({ failure: "unavailable" });
    now = new Date(now.getTime() + 31 * 86_400_000);
    expect(await sweepSupplierAnswers(db, worker, deps)).toEqual({ failed: 0, erased: 1 });
    expect(await read(done.id)).toMatchObject({ state: "done", draft: null });
  });
});
