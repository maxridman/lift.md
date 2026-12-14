import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { UserActor } from "@/platform/actor";
import { createLogger } from "@/platform/logger";
import { Forbidden } from "@/platform/problem";

import { createApiRoute } from "./api";
import { createRateLimiter } from "./rate-limit";

const actor: UserActor = {
  kind: "user",
  userId: "0193f1c2-0000-7000-8000-000000000001",
  role: "accounting",
  permissions: new Set(["register.read"]),
  requestId: "r",
};

function setup(signedIn = true) {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  const route = createApiRoute({
    getActor: async () => (signedIn ? actor : null),
    logger: createLogger({ level: "info", destination }),
    newRequestId: () => "0193f1c2-0000-7000-8000-0000000000ff",
  });
  return { route, lines };
}
const request = new Request("http://localhost/api/v1/clients?q=x");

describe("createApiRoute", () => {
  it("answers 401 problem+json without a session", async () => {
    const res = await setup(false).route(request, async () => ({}));
    expect(res.status).toBe(401);
    expect(res.headers.get("Content-Type")).toBe("application/problem+json");
    expect(await res.json()).toMatchObject({
      code: "unauthenticated",
      instance: "/api/v1/clients",
    });
  });

  it("answers 403 for a missing permission and logs the refusal", async () => {
    const { route, lines } = setup();
    const res = await route(request, async () => {
      throw new Forbidden("billing.read");
    });
    expect(res.status).toBe(403);
    expect(lines.join("")).toContain("billing.read");
  });

  it("answers 422 with field errors for invalid input", async () => {
    const res = await setup().route(request, async () => z.object({ limit: z.number() }).parse({}));
    expect(res.status).toBe(422);
    expect((await res.json()).errors).toEqual([{ path: "limit", code: "invalid_type" }]);
  });

  it("hides internal errors and sends money as digit strings", async () => {
    const { route, lines } = setup();
    const failed = await route(request, async () => {
      throw new Error("SELECT secret FROM somewhere");
    });
    expect(failed.status).toBe(500);
    expect(await failed.text()).not.toContain("secret");
    expect(lines.join("")).toContain("api request failed");
    const ok = await route(request, async () => ({ feeBani: 123_456n }));
    expect(ok.headers.get("Cache-Control")).toBe("no-store");
    expect(await ok.json()).toEqual({ feeBani: "123456" });
  });

  it("answers 429 with Retry-After once the user's bucket is empty", async () => {
    const route = createApiRoute({
      getActor: async () => actor,
      logger: createLogger({
        level: "fatal",
        destination: new Writable({ write: (_c, _e, cb) => cb() }),
      }),
      newRequestId: () => "0193f1c2-0000-7000-8000-0000000000ff",
      limiter: createRateLimiter({ perMinute: 1, now: () => 0 }),
    });
    expect((await route(request, async () => ({}))).status).toBe(200);
    const limited = await route(request, async () => ({}));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect(await limited.json()).toMatchObject({ code: "rate_limited" });
  });

  it("passes a file response through, uncached", async () => {
    const res = await setup().route(
      request,
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          headers: { "Content-Type": "application/octet-stream" },
        }),
    );
    expect(res.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("keeps a private cache header the handler set, and only a private one", async () => {
    const { route } = setup();
    const own = await route(
      request,
      async () => new Response("x", { headers: { "Cache-Control": "private, max-age=86400" } }),
    );
    expect(own.headers.get("Cache-Control")).toBe("private, max-age=86400");
    const shared = await route(
      request,
      async () => new Response("x", { headers: { "Cache-Control": "public, max-age=86400" } }),
    );
    expect(shared.headers.get("Cache-Control")).toBe("no-store");
  });
});
