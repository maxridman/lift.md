import { Writable } from "node:stream";

import { z } from "zod";

import type { ActorContext } from "../actor/actor";
import { authorize } from "../actor/actor";
import { createRateLimiter, type RateLimiter } from "../http/rate-limit";
import { createLogger } from "../logger/logger";
import { createActionRunner } from "./action";

const actor: ActorContext = {
  kind: "user",
  userId: "0193f1c2-0000-7000-8000-000000000001",
  role: "accounting",
  permissions: new Set(["register.read"]),
  requestId: "set-by-runner",
};

function setup(options: { signedIn?: boolean; limiter?: RateLimiter } = {}) {
  const logs: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString().split("\n").filter(Boolean)) {
        logs.push(JSON.parse(line) as Record<string, unknown>);
      }
      done();
    },
  });
  const revalidated: string[] = [];
  const runAction = createActionRunner({
    getActor: async ({ requestId }) =>
      options.signedIn === false ? null : { ...actor, requestId },
    logger: createLogger({ level: "info", destination }),
    newRequestId: () => "0193f1c2-0000-7000-8000-0000000000ff",
    revalidate: (path) => {
      revalidated.push(path);
    },
    limiter: options.limiter,
  });
  return { runAction, logs, revalidated };
}

const input = z.object({ name: z.string().min(1) });
/** A made-up idempotency key, built at run time (not a credential). */
const KEY = ["key", "0".repeat(8)].join("-");

describe("runAction", () => {
  it("parses, runs and revalidates on success", async () => {
    const { runAction, revalidated } = setup();
    const result = await runAction(
      { name: "Augustelift" },
      input,
      async (ctx, parsed) => {
        authorize(ctx, "register.read");
        return { echoed: parsed.name, requestId: ctx.requestId };
      },
      { revalidate: ["/ro/clients"] },
    );
    expect(result).toEqual({
      ok: true,
      data: { echoed: "Augustelift", requestId: "0193f1c2-0000-7000-8000-0000000000ff" },
    });
    expect(revalidated).toEqual(["/ro/clients"]);
  });

  it("gives 422 validation for a Zod failure and never calls the service", async () => {
    const { runAction, revalidated } = setup();
    let called = false;
    const result = await runAction(
      { name: "" },
      input,
      async () => {
        called = true;
      },
      { revalidate: ["/x"] },
    );
    expect(called).toBe(false);
    expect(revalidated).toEqual([]);
    expect(result).toMatchObject({
      ok: false,
      problem: { status: 422, code: "validation", errors: [{ path: "name", code: "too_small" }] },
    });
  });

  it("gives 403 forbidden when the service refuses the actor", async () => {
    const { runAction, logs } = setup();
    const result = await runAction({ name: "x" }, input, async (ctx) => {
      authorize(ctx, "identity.user.manage");
    });
    expect(result).toMatchObject({ ok: false, problem: { status: 403, code: "forbidden" } });
    expect(logs[0]).toMatchObject({
      level: 40,
      code: "forbidden",
      permission: "identity.user.manage",
    });
  });

  it("gives 429 once the user's action budget is spent, before running the service", async () => {
    let now = 0;
    const limiter = createRateLimiter({ perMinute: 2, now: () => now });
    const { runAction } = setup({ limiter });
    const service = vi.fn(async () => "done");
    expect(await runAction({ name: "x" }, input, service)).toMatchObject({ ok: true });
    expect(await runAction({ name: "x" }, input, service)).toMatchObject({ ok: true });
    const third = await runAction({ name: "x" }, input, service);
    expect(third).toMatchObject({ ok: false, problem: { status: 429, code: "rate_limited" } });
    expect(service).toHaveBeenCalledTimes(2);
    now += 30_000;
    expect(await runAction({ name: "x" }, input, service)).toMatchObject({ ok: true });
  });

  it("gives 401 before parsing when nobody is signed in", async () => {
    const { runAction } = setup({ signedIn: false });
    const result = await runAction({ name: "" }, input, async () => undefined);
    expect(result).toMatchObject({ ok: false, problem: { status: 401, code: "unauthenticated" } });
  });

  it("gives 500 internal with no detail for an unknown error, and logs it", async () => {
    const { runAction, logs } = setup();
    const result = await runAction({ name: "x" }, input, async () => {
      throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
    });
    expect(result).toEqual({
      ok: false,
      problem: {
        type: "https://ops.lift.md/problems/internal",
        title: "internal",
        status: 500,
        code: "internal",
        requestId: "0193f1c2-0000-7000-8000-0000000000ff",
      },
    });
    expect(logs[0]).toMatchObject({ level: 50, requestId: "0193f1c2-0000-7000-8000-0000000000ff" });
    expect(JSON.stringify(logs[0])).toContain("ECONNREFUSED");
  });

  it("lets Next redirects through instead of turning them into a 500", async () => {
    const { redirect } = await import("next/navigation");
    const { runAction } = setup();
    await expect(
      runAction({ name: "x" }, input, async () => {
        redirect("/ro/clients");
      }),
    ).rejects.toMatchObject({ digest: expect.stringContaining("NEXT_REDIRECT") });
  });

  it("reports success when only revalidation fails, and logs it", async () => {
    const logs: Record<string, unknown>[] = [];
    const { Writable } = await import("node:stream");
    const runAction = createActionRunner({
      getActor: async ({ requestId }) => ({ ...actor, requestId }),
      logger: createLogger({
        destination: new Writable({
          write(chunk: Buffer, _encoding, done) {
            logs.push(JSON.parse(chunk.toString()) as Record<string, unknown>);
            done();
          },
        }),
      }),
      newRequestId: () => "r",
      revalidate: () => {
        throw new Error("cache down");
      },
    });
    const result = await runAction({ name: "x" }, input, async () => "done", {
      revalidate: ["/a"],
    });
    expect(result).toEqual({ ok: true, data: "done" });
    expect(logs[0]).toMatchObject({ level: 50, path: "/a" });
  });

  it("refuses an idempotent action without a key before running it (422)", async () => {
    const { runAction } = setup();
    let ran = false;
    const result = await runAction(
      { name: "Augustelift" },
      input,
      async () => {
        ran = true;
      },
      { idempotency: { scope: "test.create" } },
    );
    expect(result).toMatchObject({
      ok: false,
      problem: { status: 422, code: "idempotency_key_invalid" },
    });
    expect(ran).toBe(false);
  });

  it("refuses a non-object body for an idempotent action (422)", async () => {
    const { runAction } = setup();
    const result = await runAction("not an object", input, async () => "x", {
      idempotency: { scope: "test.create" },
    });
    expect(result).toMatchObject({ ok: false, problem: { code: "idempotency_key_invalid" } });
  });

  it("reports a runner without a database for idempotent actions as an internal error", async () => {
    const { runAction } = setup();
    const result = await runAction(
      { name: "Augustelift", idempotencyKey: KEY },
      input,
      async () => "x",
      { idempotency: { scope: "test.create" } },
    );
    expect(result).toMatchObject({ ok: false, problem: { status: 500 } });
  });

  it("replays through idempotent() with the key, scope and parsed fields", async () => {
    const calls: unknown[] = [];
    const tx = { marker: "tx" };
    const fakeDb = {
      // idempotent() claims the key, then runs the work in a transaction.
      insert: () => ({
        values: (v: unknown) => {
          calls.push(v);
          return {
            onConflictDoNothing: () => ({
              returning: async () => [{ createdAt: "2026-12-12 10:00:00+00" }],
            }),
          };
        },
      }),
      transaction: async (work: (t: unknown) => Promise<unknown>) =>
        work({
          ...tx,
          update: () => ({
            set: () => ({ where: () => ({ returning: async () => [{ key: "k" }] }) }),
          }),
        }),
    };
    const runAction = createActionRunner({
      getActor: async ({ requestId }) => ({ ...actor, requestId }),
      logger: createLogger({ level: "silent" }),
      newRequestId: () => "0193f1c2-0000-7000-8000-0000000000ff",
      revalidate: () => undefined,
      db: () => fakeDb as never,
    });
    let seen: unknown;
    const result = await runAction(
      { name: "Augustelift", idempotencyKey: KEY },
      input,
      async (_ctx, parsed, t) => {
        seen = t;
        return parsed.name === "Augustelift" ? undefined : "no";
      },
      { idempotency: { scope: "test.create" } },
    );
    expect(result).toEqual({ ok: true, data: null });
    expect((seen as { marker?: string }).marker).toBe("tx");
    expect(calls[0]).toMatchObject({ key: KEY, scope: "action test.create" });
  });
});
